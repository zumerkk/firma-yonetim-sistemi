// 📮 ARA KONTROL SERVİSİ — Belge geneli firma maili (Makine Listesi + Fatura Talebi)
// Tedarikçi akışından (makine süreci bazlı) farkı: alıcı FİRMA, kapsam belgenin TAMAMI.
// Public yükleme linki teşvik dokümanının üzerinde yaşar (araKontrol.uploadToken);
// tesvikEvrakUploadController token'ı önce makine süreçlerinde, sonra burada arar.

const ExcelJS = require('exceljs');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const MailLog = require('../../models/MailLog');
const UploadedDocument = require('../../models/UploadedDocument');
const {
  MAIL_TEMPLATE_CODE, MAIL_STATUS, DEFAULT_SIGNATURE, DOCUMENT_TYPES
} = require('../../constants/tesvikMakineMail');
const tokenService = require('./uploadTokenService');
const resolver = require('./certificateResolver');
const { resolveTemplate } = require('./mailTemplateProvider');
const engine = require('./mailTemplateEngine');
const mailService = require('./mailService');
const { belgeSuresiDurumu, mailGonderilebilirMi } = require('../../utils/belgeGecerlilik');

function getModel(tesvikModel) {
  if (tesvikModel === 'YeniTesvik') return YeniTesvik;
  if (tesvikModel === 'Tesvik') return Tesvik;
  const e = new Error(`Geçersiz tesvikModel: ${tesvikModel}`); e.code = 'BAD_MODEL'; throw e;
}

// machineProcessService.getSignature ile aynı kural (env override → varsayılan imza)
function getSignature() {
  const s = process.env.MAIL_SIGNATURE;
  if (s && s.trim()) return s.replace(/\\n/g, '\n');
  return DEFAULT_SIGNATURE;
}

async function loadCert(tesvikModel, tesvikId) {
  const cert = await resolver.loadCertificate(tesvikModel, tesvikId, { populateFirma: true });
  if (!cert) { const e = new Error('Teşvik belgesi bulunamadı.'); e.code = 'CERT_NOT_FOUND'; throw e; }
  return cert;
}

// 🔗 Belge geneli public yükleme linki — makine linkleriyle aynı biçim/yükseltme kuralları
// ("<belgeNo>-<kısa kod>"). updateOne kullanılır: kısmi select edilmiş dokümanı save etmek
// diğer alanların validasyonunu tetikleyebilir, $set bundan kaçınır.
async function ensureBelgeUploadLink(tesvikModel, tesvikId, { days } = {}) {
  const Model = getModel(tesvikModel);
  const doc = await Model.findById(tesvikId).select('araKontrol belgeYonetimi.belgeNo').lean();
  if (!doc) { const e = new Error('Teşvik belgesi bulunamadı.'); e.code = 'CERT_NOT_FOUND'; throw e; }
  const belgeNo = doc.belgeYonetimi?.belgeNo || '';
  const mevcut = doc.araKontrol?.uploadToken || '';
  if (tokenService.korunmaliMi(mevcut, doc.araKontrol?.uploadTokenExpiresAt)) {
    return tokenService.buildUploadLink(mevcut);
  }
  const token = tokenService.generateToken(belgeNo);
  const expiresAt = tokenService.computeExpiry(days);
  await Model.updateOne(
    { _id: tesvikId },
    { $set: { 'araKontrol.uploadToken': token, 'araKontrol.uploadTokenExpiresAt': expiresAt } }
  );
  return tokenService.buildUploadLink(token);
}

// 🔎 Public yükleme: token → belge (Tesvik → YeniTesvik sırasıyla aranır)
async function resolveBelgeByToken(token) {
  if (!token) return null;
  for (const [name, Model] of [['Tesvik', Tesvik], ['YeniTesvik', YeniTesvik]]) {
    const doc = await Model.findOne({ 'araKontrol.uploadToken': token });
    if (doc) {
      if (tokenService.isExpired(doc.araKontrol?.uploadTokenExpiresAt)) return { expired: true };
      return { tesvikModel: name, doc };
    }
  }
  return null;
}

// ✉️ Şablonu belge verisiyle doldur (gönderim ÖNCESİ serbestçe düzenlenebilir taslak döner)
async function composeAraKontrol({ tesvikModel, tesvikId, ekVar = false }) {
  const cert = await loadCert(tesvikModel, tesvikId);
  const identity = resolver.extractCertIdentity(cert);
  const uploadLink = await ensureBelgeUploadLink(tesvikModel, tesvikId);
  const tpl = await resolveTemplate(MAIL_TEMPLATE_CODE.ARA_KONTROL_FATURA_TALEBI);
  const data = {
    firmaAdi: identity.firmaName || '',
    belgeNo: identity.documentNo || '',
    // {listeBilgisi}: ek seçildiyse "ektedir", seçilmediyse ayrıca iletileceği bilgisi —
    // müşteri isteği: "henüz bütün firmaların makinelerini sisteme giremedim"
    listeBilgisi: ekVar ? 'ektedir' : 'tarafımızca ayrıca iletilecektir',
    uploadLink,
    imza: getSignature()
  };
  const rendered = engine.renderTemplate(tpl, data);
  const firma = cert.firma && typeof cert.firma === 'object' ? cert.firma : null;
  const firmaEmail = (firma && (firma.firmaEmail || firma.email)) || '';
  return {
    templateCode: MAIL_TEMPLATE_CODE.ARA_KONTROL_FATURA_TALEBI,
    subject: rendered.subject,
    body: rendered.body,
    missing: rendered.missing,
    to: firmaEmail ? [firmaEmail] : [],
    cc: [],
    uploadLink,
    firmaAdi: data.firmaAdi,
    belgeNo: data.belgeNo,
    yerliSayisi: resolver.activeRowsFor(cert, 'local').length,
    ithalSayisi: resolver.activeRowsFor(cert, 'import').length,
    belgeSuresi: belgeSuresiDurumu(cert),
    smtpConfigured: mailService.isConfigured()
  };
}

// 📊 Belgenin YERLİ makine listesini Excel eki olarak üret
// (müşteri talebi tur-2: "ithal makine listesini çekmesin, sadece yerli listeyi çeksin")
async function buildMakineListesiXlsx(tesvikModel, tesvikId) {
  const cert = await loadCert(tesvikModel, tesvikId);
  const identity = resolver.extractCertIdentity(cert);
  const yerli = resolver.activeRowsFor(cert, 'local').map((r) => resolver.extractMachineFields(r, 'local'));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'GM Planlama';
  const ws = wb.addWorksheet('Yerli Makine Listesi');
  ws.columns = [
    { header: 'Sıra No', key: 'siraNo', width: 8 },
    { header: 'GTIP No', key: 'gtipNo', width: 16 },
    { header: 'Adı ve Özelliği', key: 'machineName', width: 55 },
    { header: 'Miktar', key: 'quantity', width: 9 },
    { header: 'Birim', key: 'unit', width: 14 },
    { header: 'Birim Fiyat', key: 'unitPrice', width: 14 },
    { header: 'Toplam (TL)', key: 'totalPrice', width: 16 }
  ];
  ws.getRow(1).font = { bold: true };
  yerli.forEach((m) => ws.addRow({
    siraNo: m.siraNo || '', gtipNo: m.gtipNo || '', machineName: m.machineName || '',
    quantity: m.quantity || 0, unit: m.unit || '', unitPrice: m.unitPrice || 0, totalPrice: m.totalPrice || 0
  }));
  ws.getColumn('unitPrice').numFmt = '#,##0.00';
  ws.getColumn('totalPrice').numFmt = '#,##0.00';

  const raw = await wb.xlsx.writeBuffer();
  const stem = String(identity.documentNo || cert.tesvikId || 'belge').replace(/[^\w.-]+/g, '_');
  return { buffer: Buffer.from(raw), fileName: `Yerli_Makine_Listesi_${stem}.xlsx` };
}

// 📤 Gönderim — düzenlenmiş konu/içerik + ekler ile; MailLog belge bağıyla yazılır
async function sendAraKontrol({ tesvikModel, tesvikId, to = [], cc = [], subject = '', body = '', attachments = [], user = null }) {
  if (!Array.isArray(to) || to.length === 0) {
    const e = new Error('Gönderim için alıcı (to) e-posta adresi yok.'); e.code = 'NO_RECIPIENT'; throw e;
  }
  if (!String(subject).trim() || !String(body).trim()) {
    const e = new Error('Konu ve içerik boş olamaz.'); e.code = 'EMPTY_CONTENT'; throw e;
  }
  mailGonderilebilirMi(await loadCert(tesvikModel, tesvikId)); // süresi dolmuş belgeye mail gitmez

  const log = await MailLog.create({
    tesvikModel, tesvikId, machineProcessId: null,
    templateCode: MAIL_TEMPLATE_CODE.ARA_KONTROL_FATURA_TALEBI,
    toEmails: to, ccEmails: cc, subject, body,
    status: MAIL_STATUS.DRAFT, createdByUserId: user ? user._id : null
  });

  try {
    const res = await mailService.sendMail({ to, cc, subject, text: body, attachments });
    log.status = MAIL_STATUS.SENT;
    log.smtpMessageId = res.messageId || ''; log.smtpYaniti = String(res.response || '').slice(0, 300); log.reddedilenler = (res.rejected || []).map(String);
    log.sentAt = new Date();
    await log.save();
    return { mailLog: log, sent: true, ekSayisi: attachments.length };
  } catch (error) {
    log.status = MAIL_STATUS.FAILED;
    log.errorMessage = error.message || 'Gönderim hatası';
    await log.save();
    const e = new Error(error.message || 'Mail gönderilemedi');
    e.code = error.code || 'SMTP_SEND_FAILED'; e.mailLogId = log._id; throw e;
  }
}

// 🗂️ Public belge-geneli yüklemenin evrak kaydı (makine süreci YOK → machineProcessId null)
async function recordBelgeUpload({ tesvikModel, tesvikId, documentType = 'diger', saved, fileSize = 0, mimeType = '', uploadedByType = 'customer', uploaderName = '', note = '', originalName = '' }) {
  return UploadedDocument.create({
    tesvikModel, tesvikId, machineProcessId: null, rowId: null, folderId: null,
    documentType,
    fileName: saved.fileName, originalName: originalName || saved.fileName,
    fileUrl: saved.fileUrl, filePath: saved.relPath, providerFileId: saved.providerFileId || '',
    fileSize: fileSize || 0, mimeType: mimeType || '',
    uploadedBy: null, uploadedByType, uploaderName, note, seenByAdmin: false
  });
}

// 🔔 Belge-geneli yükleme bildirimi (makine akışındaki notifyUploadReceived'ın belge sürümü)
async function notifyBelgeUploadReceived({ identity, count = 1, documentType = '', uploaderName = '', note = '' } = {}) {
  if (!mailService.isConfigured()) return false;
  const to = process.env.UPLOAD_NOTIFY_EMAIL || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
  if (!to) return false;
  const turLabel = (DOCUMENT_TYPES.find((d) => d.key === documentType) || {}).label || documentType || 'Diğer';
  const subject = `Yeni evrak yüklendi - ${identity.firmaName || 'Firma'} (Ara Kontrol)`;
  const lines = [
    'Ara Kontrol (belge geneli) yükleme bağlantısı üzerinden yeni evrak yüklendi:',
    '',
    `Firma: ${identity.firmaName || '-'}`,
    `Belge No: ${identity.documentNo || '-'}`,
    `Evrak Türü: ${turLabel}`,
    `Dosya Adedi: ${count}`,
    `Yükleyen: Firma${uploaderName ? ` - ${uploaderName}` : ''}`
  ];
  if (note) lines.push(`Not: ${note}`);
  lines.push('', 'Detay için Teşvik Makine Yönetimi ekranından ilgili belgeyi kontrol edebilirsiniz.');
  await mailService.sendMail({ to, subject, text: lines.join('\n') });
  return true;
}

// ═══════════════════════════════════════════════════════════════════════
// 📑 ARA KONTROL ÖZEL ŞABLONLARI (müşteri: "mailleri şablon olarak kaydetme yeri")
// Kullanıcının kaydettiği şablonlar MailTemplate'te `ara_kontrol_ozel_` önekiyle
// yaşar — sistem şablonlarıyla (seed edilenler) karışmaz, seed onları ezmez.
// ═══════════════════════════════════════════════════════════════════════
const OZEL_SABLON_ONEKI = 'ara_kontrol_ozel_';

function sablonKodUret(ad) {
  const slug = String(ad || '')
    .toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
    .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'sablon';
  return `${OZEL_SABLON_ONEKI}${slug}_${Date.now().toString(36)}`;
}

async function listOzelSablonlar() {
  const MailTemplate = require('../../models/MailTemplate');
  return MailTemplate.find({ code: new RegExp(`^${OZEL_SABLON_ONEKI}`), isActive: true })
    .select('code name subjectTemplate bodyTemplate ekler sistemListesi updatedAt')
    .sort({ updatedAt: -1 })
    .lean();
}

// Şablona iliştirilen sabit ekler kalıcı bir klasörde saklanır (belge klasörlerinden ayrı)
const SABLON_EK_KLASORU = 'Mail_Sablonlari/Ara_Kontrol';

async function saveOzelSablon({ ad, subject, body, code, user, files = [], sistemListesi = false, mevcutEkler = [] }) {
  const MailTemplate = require('../../models/MailTemplate');
  const storageService = require('./storageService');
  const isim = String(ad || '').trim();
  if (!isim) { const e = new Error('Şablon adı boş olamaz.'); e.code = 'BAD_NAME'; throw e; }
  if (!String(subject || '').trim() || !String(body || '').trim()) {
    const e = new Error('Konu ve içerik boş olamaz.'); e.code = 'EMPTY_CONTENT'; throw e;
  }

  // Yeni yüklenen dosyaları kalıcı depoya al; korunacak eski ekler aynen taşınır
  const yeniEkler = [];
  for (const f of files) {
    const saved = await storageService.saveBuffer({
      folderRel: SABLON_EK_KLASORU,
      documentTypeFolder: 'Ekler',
      originalName: f.originalname,
      buffer: f.buffer
    });
    yeniEkler.push({
      dosyaAdi: f.originalname || saved.fileName,
      fileUrl: saved.fileUrl || '',
      filePath: saved.relPath || '',
      mimeType: f.mimetype || '',
      fileSize: f.size || 0
    });
  }
  const ekler = [...(Array.isArray(mevcutEkler) ? mevcutEkler : []), ...yeniEkler];

  // code verilmişse üzerine yaz (mevcut şablonu güncelle), yoksa yeni kod üret
  const hedefKod = (code && String(code).startsWith(OZEL_SABLON_ONEKI)) ? code : sablonKodUret(isim);
  const doc = await MailTemplate.findOneAndUpdate(
    { code: hedefKod },
    {
      $set: {
        code: hedefKod,
        name: isim,
        subjectTemplate: subject,
        bodyTemplate: body,
        description: 'Ara Kontrol — kullanıcı şablonu',
        isActive: true,
        ekler,
        sistemListesi: !!sistemListesi,
        updatedByUserId: user ? user._id : undefined
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return doc;
}

// 📎 Şablona kayıtlı ekleri nodemailer attachment biçimine çevir.
// Cloudinary'de URL, local'de disk yolu kullanılır (nodemailer ikisini de `path` ile çeker).
function sablonEkleriniAttachmentaCevir(ekler = []) {
  const path = require('path');
  const storageService = require('./storageService');
  return (ekler || []).map((e) => {
    const kaynak = storageService.isCloudinaryUrl(e.fileUrl)
      ? e.fileUrl
      : (e.filePath
        ? (path.isAbsolute(e.filePath) ? e.filePath : path.join(storageService.BASE_DIR, e.filePath))
        : e.fileUrl);
    if (!kaynak) return null;
    return { filename: e.dosyaAdi || 'ek', path: kaynak };
  }).filter(Boolean);
}

async function getOzelSablon(code) {
  const MailTemplate = require('../../models/MailTemplate');
  if (!code || !String(code).startsWith(OZEL_SABLON_ONEKI)) return null;
  return MailTemplate.findOne({ code }).lean();
}

async function deleteOzelSablon(code) {
  const MailTemplate = require('../../models/MailTemplate');
  if (!code || !String(code).startsWith(OZEL_SABLON_ONEKI)) {
    const e = new Error('Yalnızca kendi kaydettiğiniz şablonlar silinebilir.'); e.code = 'BAD_CODE'; throw e;
  }
  const res = await MailTemplate.deleteOne({ code });
  if (!res.deletedCount) { const e = new Error('Şablon bulunamadı.'); e.code = 'NOT_FOUND'; throw e; }
  return true;
}

module.exports = {
  listOzelSablonlar,
  saveOzelSablon,
  deleteOzelSablon,
  getOzelSablon,
  sablonEkleriniAttachmentaCevir,
  ensureBelgeUploadLink,
  resolveBelgeByToken,
  composeAraKontrol,
  buildMakineListesiXlsx,
  sendAraKontrol,
  recordBelgeUpload,
  notifyBelgeUploadReceived
};
