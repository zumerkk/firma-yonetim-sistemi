// 🎛️ TEŞVİK MAKİNE CONTROLLER - Admin/Consultant API
// Liste, dashboard, süreç CRUD, barkod akışı, mail önizle/gönder, klasör/upload-link, toplu işlem, raporlar.
// Yetki route katmanında uygulanır (read: herkes, write: admin+kullanici, ayar: admin).

const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs-extra');
const Tesvik = require('../models/Tesvik');
const YeniTesvik = require('../models/YeniTesvik');
const MachineProcess = require('../models/MachineProcess');
const MailLog = require('../models/MailLog');
const MailTemplate = require('../models/MailTemplate');
const UploadedDocument = require('../models/UploadedDocument');
const DocumentFolder = require('../models/DocumentFolder');
const ReminderJob = require('../models/ReminderJob');
const MachineProcessLog = require('../models/MachineProcessLog');

const status = require('../constants/tesvikMakineStatus');
const { DOCUMENT_TYPES, getDocumentTypeFolder } = require('../constants/tesvikMakineMail');
const resolver = require('../services/tesvikMakine/certificateResolver');
const storageService = require('../services/tesvikMakine/storageService');
const mailService = require('../services/tesvikMakine/mailService');
const mps = require('../services/tesvikMakine/machineProcessService');
const gerceklesmeService = require('../services/tesvikMakine/gerceklesmeService');
const reminderService = require('../services/tesvikMakine/reminderService');
const { resolveTemplate } = require('../services/tesvikMakine/mailTemplateProvider');
const { extractPlaceholders } = require('../services/tesvikMakine/mailTemplateEngine');
const ministryParser = require('../services/tesvikMakine/ministryMailParser');
const ParsedMinistryMail = require('../models/ParsedMinistryMail');
const araKontrolService = require('../services/tesvikMakine/araKontrolService');
const kdvMuafiyetService = require('../services/tesvikMakine/kdvMuafiyetService');
const faturaEvrakDeposu = require('../services/tesvikMakine/faturaEvrakDeposu');
const faturaEvrakService = require('../services/tesvikMakine/faturaEvrakService');
const { EVRAK_ALANLARI } = require('../constants/faturaEvrak');
const { evraklariGrupla, ayniYuklemeninKopyalari } = require('../services/tesvikMakine/ortakYukleme');
const { dosyaAdiDuzelt } = require('../utils/dosyaAdiKodlama');
const { createTurkishInsensitiveRegex } = require('../utils/turkishUtils');

// fetchBuffer artık sebep döndürüyor; mesajı ona göre seç.
// Kullanıcıya "tekrar deneyin" demek DISKTE_YOK durumunda yanıltıcı: dosya
// gerçekten yok, tekrar denemek hiçbir şeyi değiştirmez.
const KDV_INDIRME_MESAJI = {
  KAYIT_YOK: 'KDV muafiyet yazısı yüklenmemiş.',
  DISKTE_YOK: 'Dosya sunucuda bulunamadı. Yazının yeniden yüklenmesi gerekiyor — lütfen yetkiliyle iletişime geçin.',
  ERISILEMEDI: 'Dosya kaynaktan alınamadı. Lütfen birazdan tekrar deneyin.'
};

const { CLOSED_STATUSES, DOCUMENT_WAITING_STATUSES, MACHINE_STATUS } = status;

// ───────── küçük yardımcılar ─────────
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => fail(res, err));

function fail(res, err) {
  const codeMap = {
    CERT_NOT_FOUND: 404, ROW_NOT_FOUND: 404, PROC_NOT_FOUND: 404, MAILLOG_NOT_FOUND: 404,
    TEMPLATE_NOT_FOUND: 404, BAD_MODEL: 400, BAD_STATUS: 400, EMPTY_BARCODE: 400,
    NO_RECIPIENT: 400, TEMPLATE_INCOMPLETE: 422, SMTP_NOT_CONFIGURED: 503,
    UNSUPPORTED_FILE_TYPE: 415, NO_FILE: 400, BAD_RANGE: 400,
    // Toplu mail kullanıcı hataları ("makine seçilmedi", "konu boş") 500 dönüp sunucu hatası gibi görünüyordu
    BAD_INPUT: 400, EMPTY_CONTENT: 400,
    FATURA_GECERSIZ: 400, FATURA_YOK: 404, FATURA_CAKISMA: 409, BELGE_SURESI_DOLDU: 409
  };
  const httpStatus = codeMap[err && err.code] || err?.status || 500;
  if (httpStatus >= 500) console.error('🚨 [tesvikMakine] hata:', err && (err.stack || err.message));
  return res.status(httpStatus).json({
    success: false,
    message: err && err.message ? err.message : 'Beklenmeyen bir hata oluştu',
    code: err && err.code, missing: err && err.missing, ...(err?.eksikEvraklar && { eksikEvraklar: err.eksikEvraklar })
  });
}

function getModel(tesvikModel) {
  if (tesvikModel === 'Tesvik') return Tesvik;
  if (tesvikModel === 'YeniTesvik') return YeniTesvik;
  const e = new Error('Geçersiz belge modeli (Tesvik|YeniTesvik).'); e.code = 'BAD_MODEL'; throw e;
}

async function loadProc(id) {
  const proc = await MachineProcess.findById(id);
  if (!proc) { const e = new Error('Makine süreci bulunamadı.'); e.code = 'PROC_NOT_FOUND'; throw e; }
  return proc;
}

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }

// ───────── META ─────────
exports.getMeta = wrap(async (req, res) => {
  let templates = await MailTemplate.find({ isActive: true }).select('code name subjectTemplate placeholders').lean();
  if (!templates.length) {
    const { DEFAULT_TEMPLATES } = require('../constants/tesvikMakineMail');
    templates = DEFAULT_TEMPLATES.map((t) => ({ code: t.code, name: t.name }));
  }
  res.json({
    success: true,
    data: {
      statuses: status.statusOptions(),
      categories: status.STATUS_CATEGORY,
      documentTypes: DOCUMENT_TYPES,
      templates,
      smtpConfigured: mailService.isConfigured(),
      reminderDays: mps.reminderDays(),
      autoSendDefault: mps.autoSendDefault(),
      provider: storageService.getProvider()
    }
  });
});

// ───────── DASHBOARD ─────────
exports.getDashboard = wrap(async (req, res) => {
  const now = new Date();
  const [tesvikCount, yeniCount] = await Promise.all([
    Tesvik.countDocuments({}), YeniTesvik.countDocuments({})
  ]);
  const [openCount, docWaitingCount, kdvWaiting, invoiceDraftWaiting, overdue, sentToday, completed] = await Promise.all([
    MachineProcess.countDocuments({ status: { $nin: CLOSED_STATUSES } }),
    MachineProcess.countDocuments({ status: { $in: DOCUMENT_WAITING_STATUSES } }),
    MachineProcess.countDocuments({ status: MACHINE_STATUS.WAITING_KDV_EXEMPTION }),
    MachineProcess.countDocuments({ status: MACHINE_STATUS.WAITING_INVOICE_DRAFT }),
    MachineProcess.countDocuments({ reminderStopped: false, nextReminderAt: { $lt: now }, status: { $nin: status.REMINDER_SUPPRESSED_STATUSES } }),
    MailLog.countDocuments({ status: 'sent', sentAt: { $gte: startOfToday() } }),
    MachineProcess.countDocuments({ status: MACHINE_STATUS.COMPLETED })
  ]);
  res.json({
    success: true,
    data: {
      totalCertificates: tesvikCount + yeniCount,
      totalCertificatesByModel: { Tesvik: tesvikCount, YeniTesvik: yeniCount },
      openMachineProcesses: openCount,
      documentWaiting: docWaitingCount,
      kdvExemptionWaiting: kdvWaiting,
      invoiceDraftWaiting: invoiceDraftWaiting,
      overdueNoResponse: overdue,
      mailsSentToday: sentToday,
      completed
    }
  });
});

// ───────── SERTİFİKA (TEŞVİK) LİSTESİ ─────────
// Varsayılan olarak gösterilmeyenler: kapanan ve pasife alınan belgeler (constants/belgeDurumlari.js)
const { EKIPMAN_TAKIP_GIZLI_DURUMLAR } = require('../constants/belgeDurumlari');

function certAggPipeline(match) {
  const aktifSatirlar = (liste) => ({ $filter: {
    input: { $ifNull: [`$makineListeleri.${liste}`, []] },
    as: 'satir', cond: { $not: ['$$satir.silinmeTarihi'] }
  } });
  return [
    { $match: match },
    { $project: {
      tesvikId: 1, yatirimciUnvan: 1, createdAt: 1,
      belgeDurum: '$durumBilgileri.genelDurum',
      belgeNo: '$belgeYonetimi.belgeNo', belgeId: '$belgeYonetimi.belgeId', belgeTarihi: '$belgeYonetimi.belgeTarihi',
      yatirimKonusu: '$yatirimBilgileri.yatirimKonusu',
      localCount: { $size: aktifSatirlar('yerli') },
      importCount: { $size: aktifSatirlar('ithal') },
      localTotal: { $sum: { $map: { input: aktifSatirlar('yerli'), as: 'r', in: { $ifNull: ['$$r.toplamTutariTl', 0] } } } },
      importTotalUsd: { $sum: { $map: { input: aktifSatirlar('ithal'), as: 'r', in: { $ifNull: ['$$r.toplamTutarFobUsd', 0] } } } }
    } }
  ];
}

function buildCertMatch(q) {
  const m = {};
  if (q.q && q.q.trim()) {
    // Türkçe harf duyarsız (genel aramalarla aynı yardımcı): "armin", "armın", "ARMIN" → "ARMİN".
    // Müşteri (23.10.2026): "ekipman takip de arama yaparken büyük küçük harflerde sıkıntı oluyor … ARMİN
    // yazınca çıkıyor sadece armın/armin/ARMIN olarak yazınca çıkmıyor" — düz 'i' bayrağı İ/ı'yı eşlemiyordu.
    const rx = createTurkishInsensitiveRegex(q.q);
    m.$or = [{ yatirimciUnvan: rx }, { 'belgeYonetimi.belgeNo': rx }, { 'belgeYonetimi.belgeId': rx }];
  }
  if (q.belgeNo) m['belgeYonetimi.belgeNo'] = q.belgeNo;
  if (q.belgeId) m['belgeYonetimi.belgeId'] = q.belgeId;
  // 🗄️ Kapanan belgeler (müşteri: "ekipman takipte kapanan belgeleri gizleyelim ya da
  // filtreleyebilelim"). Varsayılan: kapananlar listede görünmez.
  //   belgeDurum boş  → kapanan ve pasife alınan belgeler hariç
  //   belgeDurum=all  → hepsi
  //   belgeDurum=<x>  → yalnızca o durum
  const belgeDurum = (q.belgeDurum || '').trim();
  if (!belgeDurum) m['durumBilgileri.genelDurum'] = { $nin: EKIPMAN_TAKIP_GIZLI_DURUMLAR };
  else if (belgeDurum !== 'all') m['durumBilgileri.genelDurum'] = belgeDurum;
  return m;
}

exports.listCertificates = wrap(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 25));
  const match = buildCertMatch(req.query);
  const wantModel = req.query.tesvikModel;

  const tasks = [];
  if (!wantModel || wantModel === 'Tesvik') tasks.push(Tesvik.aggregate(certAggPipeline(match)).then((r) => r.map((x) => ({ ...x, tesvikModel: 'Tesvik' }))));
  if (!wantModel || wantModel === 'YeniTesvik') tasks.push(YeniTesvik.aggregate(certAggPipeline(match)).then((r) => r.map((x) => ({ ...x, tesvikModel: 'YeniTesvik' }))));
  // Aynı belgeNo+belgeId'ye sahip mükerrer kayıtlardan yalnızca kanonik olanı göster
  // (müşteri talebi: "Belge no olarak 1 tane olması yeterli")
  const merged = resolver.dedupeCertificateRows((await Promise.all(tasks)).flat());
  merged.sort((a, b) => new Date(b.belgeTarihi || 0) - new Date(a.belgeTarihi || 0));

  const total = merged.length;
  const pageRows = merged.slice((page - 1) * limit, (page - 1) * limit + limit);

  // Sayfa için süreç istatistikleri
  const ids = pageRows.map((r) => r._id);
  const stats = await MachineProcess.aggregate([
    { $match: { tesvikId: { $in: ids } } },
    { $group: {
      _id: { m: '$tesvikModel', t: '$tesvikId' },
      total: { $sum: 1 },
      closed: { $sum: { $cond: [{ $in: ['$status', CLOSED_STATUSES] }, 1, 0] } },
      blocked: { $sum: { $cond: [{ $eq: ['$status', MACHINE_STATUS.BLOCKED] }, 1, 0] } },
      docWaiting: { $sum: { $cond: [{ $in: ['$status', DOCUMENT_WAITING_STATUSES] }, 1, 0] } },
      lastMailAt: { $max: '$lastMailAt' },
      pendingDocs: { $sum: '$documentCount' }
    } }
  ]);
  const statMap = new Map(stats.map((s) => [`${s._id.m}:${s._id.t}`, s]));

  const data = pageRows.map((r) => {
    const s = statMap.get(`${r.tesvikModel}:${r._id}`) || { total: 0, closed: 0, blocked: 0, docWaiting: 0, lastMailAt: null };
    const open = s.total - s.closed;
    let cat = 'bekliyor';
    if (s.total === 0) cat = 'bekliyor';
    else if (s.blocked > 0) cat = 'sorunlu';
    else if (open === 0) cat = 'tamamlandi';
    else if (s.docWaiting > 0) cat = 'evrak';
    else cat = 'islemde';
    return {
      tesvikModel: r.tesvikModel, tesvikId: r._id, tesvikKodu: r.tesvikId,
      firmaAdi: r.yatirimciUnvan || '', belgeNo: r.belgeNo || '', belgeId: r.belgeId || '',
      belgeTarihi: r.belgeTarihi || null, yatirimKonusu: r.yatirimKonusu || '',
      belgeDurum: r.belgeDurum || '',
      localCount: r.localCount, importCount: r.importCount,
      localTotal: r.localTotal || 0, importTotalUsd: r.importTotalUsd || 0,
      openProcesses: open, documentWaiting: s.docWaiting, lastMailAt: s.lastMailAt || null,
      genelDurum: cat, genelDurumBadge: status.STATUS_CATEGORY[cat]
    };
  });

  res.json({ success: true, data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

// ───────── SERTİFİKA DETAY ─────────
exports.getCertificate = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  await resolver.ensureRowIds(tesvikModel, tesvikId); // eski kayıtlarda eksik rowId'leri tamamla
  const cert = await resolver.loadCertificate(tesvikModel, tesvikId, { populateFirma: true });
  if (!cert) { const e = new Error('Teşvik belgesi bulunamadı.'); e.code = 'CERT_NOT_FOUND'; throw e; }
  const identity = resolver.extractCertIdentity(cert);
  const yerli = resolver.activeRowsFor(cert, 'local').map((r) => resolver.extractMachineFields(r, 'local'));
  const ithal = resolver.activeRowsFor(cert, 'import').map((r) => resolver.extractMachineFields(r, 'import'));
  const localTotal = yerli.reduce((s, m) => s + (m.totalPrice || 0), 0);
  const importTotalUsd = ithal.reduce((s, m) => s + (m.totalPrice || 0), 0);
  res.json({
    success: true,
    data: {
      tesvikModel, tesvikId, tesvikKodu: cert.tesvikId,
      identity,
      totals: { localTotal, importTotalUsd, localCount: yerli.length, importCount: ithal.length },
      yerli, ithal
    }
  });
});

exports.getCertificateMachines = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  const data = await mps.listForCertificate({ tesvikModel, tesvikId });
  res.json({ success: true, data });
});

// Personel için müşteri görünümünün ilk sekiz sekmesi. Müşteri bağlantısı
// oluşturmadan, kullanım istatistiklerine ve belge kaydına dokunmadan oku.
exports.getCertificateView = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  const Model = getModel(tesvikModel);
  const belge = mongoose.isObjectIdOrHexString(tesvikId) && await Model.findOne({ _id: tesvikId, aktif: true })
    .select('yatirimciUnvan firmaBilgileri.unvan firma belgeNo kunyeBilgileri yatirimBilgileri belgeYonetimi istihdam maliHesaplamalar makineListeleri.yerli makineListeleri.ithal urunler ozelSartlar destekUnsurlari updatedAt revizyonlar.revizyonTarihi')
    .populate('firma', 'tamUnvan yabanciSermayeli').lean();
  if (!belge) throw Object.assign(new Error('Teşvik belgesi bulunamadı.'), { code: 'CERT_NOT_FOUND' });
  const { belgeGorunumu, etiketleriCoz } = require('../services/musteriPortal/portalService');
  res.json({ success: true, data: { belge: belgeGorunumu(belge), etiketler: await etiketleriCoz(belge, tesvikModel) } });
});

exports.getCertificateGerceklesme = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  if (!mongoose.isObjectIdOrHexString(tesvikId)) {
    throw Object.assign(new Error('Teşvik belgesi bulunamadı.'), { code: 'CERT_NOT_FOUND' });
  }
  const data = await gerceklesmeService.belgeGerceklesmesi(tesvikModel, tesvikId);
  res.json({ success: true, data });
});

// Yalnız personel rotasında: Excel ve kalem evrakları tek arşivde hazırlanır.
// Depo/PDF hataları başlıklar gönderilmeden JSON olarak bildirilir.
exports.gerceklesenListeIndir = wrap(async (req, res) => {
  const denetim = new AbortController();
  const iptal = () => { if (!res.writableEnded) denetim.abort(); };
  req.once('aborted', iptal);
  res.once('close', iptal);
  let arsiv;
  try {
    arsiv = await require('../services/tesvikMakine/gerceklesenIndirmeService').hazirla({ ...req.params, signal: denetim.signal });
    if (denetim.signal.aborted) return;
    await new Promise((resolve, reject) => res.download(arsiv.dosyaYolu, arsiv.dosyaAdi, {
      headers: { 'Content-Type': 'application/zip', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
    }, (error) => error ? reject(error) : resolve()));
  } catch (error) {
    if (denetim.signal.aborted) return;
    if (!res.headersSent) throw error;
    res.destroy(error);
  } finally {
    req.removeListener('aborted', iptal);
    res.removeListener('close', iptal);
    await arsiv?.temizle();
  }
});

exports.getCertificateMails = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  const mails = await MailLog.find({ tesvikModel, tesvikId }).sort({ createdAt: -1 }).limit(500).lean();
  // Hangi makine(ler) için gittiği: toplu mail tek kayıt ama birden çok makineyi kapsar
  const surecIdleri = new Set();
  for (const m of mails) {
    if (m.machineProcessId) surecIdleri.add(String(m.machineProcessId));
    for (const id of m.kapsananSurecIds || []) surecIdleri.add(String(id));
  }
  const surecler = await MachineProcess.find({ _id: { $in: [...surecIdleri] } }).select('siraNo machineName').lean();
  const surecMap = new Map(surecler.map((p) => [String(p._id), p]));
  const data = mails.map((m) => {
    const kapsam = (m.kapsananSurecIds || []).map((id) => surecMap.get(String(id))).filter(Boolean)
      .sort((a, b) => (Number(a.siraNo) || 0) - (Number(b.siraNo) || 0));
    const tek = surecMap.get(String(m.machineProcessId));
    const makine = kapsam.length > 1
      ? `Toplu · ${kapsam.length} makine (sıra ${kapsam.map((p) => p.siraNo).join(', ')})`
      : (tek ? `${tek.siraNo ? `${tek.siraNo}. ` : ''}${tek.machineName || ''}` : '');
    return { ...m, makine };
  });
  res.json({ success: true, data });
});

exports.getCertificateDocuments = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  const docs = await UploadedDocument.find({ tesvikModel, tesvikId })
    .populate('machineProcessId', 'machineName siraNo listType') // #3: hangi makineye ait olduğu görünsün
    .sort({ createdAt: -1 }).limit(1000).lean();
  // Makine bilgisi düz alanlarda (frontend kolonu için); toplu linkten gelen kopyalar tek "ortak" satır
  const data = evraklariGrupla(docs);
  res.json({ success: true, data });
});

exports.getCertificateReminders = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  const procs = await MachineProcess.find({ tesvikModel, tesvikId }).select('_id machineName siraNo status nextReminderAt reminderStopped reminderCount').lean();
  const procIds = procs.map((p) => p._id);
  const jobs = await ReminderJob.find({ machineProcessId: { $in: procIds } }).sort({ dueAt: -1 }).limit(500).lean();
  res.json({ success: true, data: { processes: procs, jobs } });
});

exports.getCertificateTimeline = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  const logs = await MachineProcessLog.find({ tesvikModel, tesvikId }).sort({ createdAt: -1 }).limit(500).lean();
  res.json({ success: true, data: logs.map((l) => ({
    ...l,
    oldStatusLabel: l.oldStatus ? status.getStatusLabel(l.oldStatus) : '',
    newStatusLabel: l.newStatus ? status.getStatusLabel(l.newStatus) : ''
  })) });
});

// ───────── 🧾 KDV MUAFİYET YAZISI (belge geneli tek dosya + geçerlilik aralığı) ─────────
// Müşteri talebi: belgeye yazı yüklenir, başlangıç/bitiş tarihi girilir; tedarikçiye
// mail EKİ yerine public indirme linki gider (bkz. kdvMuafiyetService).

exports.getKdvMuafiyet = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  const data = await kdvMuafiyetService.getOzet(tesvikModel, tesvikId);
  res.json({ success: true, data });
});

exports.saveKdvMuafiyet = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  const { gecerlilikBaslangic, gecerlilikBitis } = req.body || {};
  const data = await kdvMuafiyetService.saveDosya({
    tesvikModel, tesvikId, file: req.file, gecerlilikBaslangic, gecerlilikBitis, user: req.user
  });
  res.json({ success: true, data, message: 'KDV muafiyet yazısı kaydedildi' });
});

exports.updateKdvMuafiyetTarihler = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  const { gecerlilikBaslangic, gecerlilikBitis } = req.body || {};
  const data = await kdvMuafiyetService.updateTarihler({ tesvikModel, tesvikId, gecerlilikBaslangic, gecerlilikBitis });
  res.json({ success: true, data, message: 'Geçerlilik tarihleri güncellendi' });
});

exports.deleteKdvMuafiyet = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  const data = await kdvMuafiyetService.removeDosya({ tesvikModel, tesvikId });
  res.json({ success: true, data, message: 'KDV muafiyet yazısı kaldırıldı' });
});

// Panel içi indirme (auth'lu). Public indirme tesvikEvrakUploadController'da.
exports.downloadKdvMuafiyet = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  const Model = getModel(tesvikModel);
  const doc = await Model.findById(tesvikId).select('kdvMuafiyetYazisi').lean();
  if (!doc) { const e = new Error('Teşvik belgesi bulunamadı.'); e.code = 'CERT_NOT_FOUND'; throw e; }
  const kdv = doc.kdvMuafiyetYazisi;
  if (!kdvMuafiyetService.dosyaVarMi(kdv)) { const e = new Error('KDV muafiyet yazısı yüklenmemiş.'); e.code = 'NO_FILE'; throw e; }
  const file = await kdvMuafiyetService.fetchBuffer(kdv);
  if (!file || file.hata) {
    const kod = (file && file.hata) || 'ERISILEMEDI';
    return res.status(kod === 'DISKTE_YOK' ? 410 : 502)
      .json({ success: false, message: KDV_INDIRME_MESAJI[kod] || KDV_INDIRME_MESAJI.ERISILEMEDI, kod });
  }
  const ad = encodeURIComponent(kdv.orijinalAd || kdv.dosyaAdi || 'kdv-muafiyet-yazisi');
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Length', file.buffer.length);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${ad}`);
  res.send(file.buffer);
});

// ───────── SÜREÇ ─────────
function faturaYaniti(proc) {
  const kalemler = mps.faturaKalemleriniOku(proc);
  return {
    faturalar: kalemler.map((kalem) => ({ ...kalem, tutarParaBirimi: mps.faturaKalemiParaBirimi(kalem, proc) })),
    invoiceRealizedValue: proc.invoiceRealizedValue,
    faturaTutarToplamlari: mps.faturaTutarToplamlari(proc, kalemler),
    invoiceRealizedQty: proc.invoiceRealizedQty,
    invoiceNo: proc.invoiceNo,
    invoiceDate: proc.invoiceDate
  };
}

exports.ensureProcess = wrap(async (req, res) => {
  const { tesvikModel, tesvikId, listType, rowId } = req.body;
  const proc = await mps.ensureProcess({ tesvikModel, tesvikId, listType, rowId, user: req.user });
  const surec = proc.toJSON();
  res.json({ success: true, data: { ...surec, ...faturaYaniti(surec) } });
});

exports.getProcess = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  await mps.eskiFaturaOzetiniKalemeCevir(proc);
  const [timeline, mails, docs, reminders, folder] = await Promise.all([
    mps.getTimeline(proc),
    MailLog.find(mps.surecMailFiltresi(proc._id)).sort({ createdAt: -1 }).limit(200).lean(),
    UploadedDocument.find({ machineProcessId: proc._id }).sort({ createdAt: -1 }).limit(200).lean(),
    ReminderJob.find({ machineProcessId: proc._id }).sort({ dueAt: -1 }).limit(50).lean(),
    proc.folderId ? DocumentFolder.findById(proc.folderId).lean() : Promise.resolve(null)
  ]);
  const surec = proc.toJSON();
  res.json({ success: true, data: {
    process: { ...surec, ...faturaYaniti(surec) },
    statusBadge: status.getStatusBadge(proc.status), timeline, mails, documents: docs, reminders, folder
  } });
});

// ───────── 🧾 FATURA KALEMLERİ (tek tek) ─────────
// Müşteri (13.10.2026): kalem girişi İşlem penceresinden ayrıldı; Yerli/İthal Liste'de makineye
// tıklayınca "üstte makinanın bilgisi, altta fatura listesi, onun altında kalem girme ve kaydetme yeri".
exports.faturaEvrakiIndir = wrap(async (req, res) => {
  const { id, kalemId, evrakId } = req.params;
  const bulunamadi = () => res.status(404).json({ success: false, message: 'Fatura evrakı bulunamadı.' });
  if (![id, kalemId, evrakId].every((deger) => /^[a-f0-9]{24}$/i.test(deger))) return bulunamadi();

  const proc = await MachineProcess.findById(id).select('+faturalar.evraklar.depo');
  const evrak = proc?.faturalar?.id(kalemId)?.evraklar?.id(evrakId);
  if (!evrak?.depo || !Object.values(EVRAK_ALANLARI[proc.listType] || {}).some(({ tur }) => tur === evrak.tur)) return bulunamadi();

  let buffer;
  try {
    buffer = await faturaEvrakDeposu.oku(evrak.depo);
  } catch (error) {
    if (error.status === 404) return bulunamadi();
    return res.status(error.status === 503 ? 503 : 502).json({ success: false, message: 'Fatura evrakı depodan alınamadı. Tekrar deneyin.' });
  }

  res.attachment(evrak.dosyaAdi);
  res.set({
    'Content-Type': evrak.mimeType || (evrak.tur === 'fatura_xml' ? 'application/xml' : 'application/pdf'),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  return res.send(buffer);
});

exports.faturaEvrakYuklemeYetkisi = async (req, res, next) => {
  try {
    const { proc } = await faturaEvrakService.personelFaturaEvrakBaglami(req.params.id, req.params.kalemId);
    req.faturaListType = proc.listType;
    next();
  } catch (error) { return fail(res, error); }
};

exports.faturaEvrakiYukle = async (req, res) => {
  const { id, kalemId } = req.params;
  try {
    const { proc } = await faturaEvrakService.evrakYukle({
      baglamiYukle: () => faturaEvrakService.personelFaturaEvrakBaglami(id, kalemId),
      kalemId, istekId: req.body?.istekId, dosyalar: req.files
    });
    return res.json({ success: true, data: faturaYaniti(proc.toJSON()) });
  } catch (error) {
    if (error.status && error.status < 500) {
      return res.status(error.status).json({ success: false, message: error.message, code: error.code });
    }
    console.error('Kalem evrakı kaydedilemedi:', error.message);
    return res.status(error.status === 503 ? 503 : 500)
      .json({ success: false, message: 'Kalem evrakı kaydedilemedi. Lütfen tekrar deneyin.' });
  }
};

// POST /process/:id/fatura-kalemleri   body: { tarih, no, icerik, tutar, adet }
exports.faturaKalemiEkle = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const govde = req.body || {};
  const { kalemId } = await faturaEvrakService.makineKaleminiKaydet({ proc, girdi: govde, dosyalar: req.files || {},
    kim: { user: req.user, kaynak: 'personel', eskiIstemci: govde.tutarParaBirimi !== 'TRY' } });
  res.json({ success: true, message: 'Fatura kalemi kaydedildi', data: { ...faturaYaniti(proc.toJSON()), yeniKalemId: String(kalemId) } });
});

// PATCH /process/:id/fatura-kalemleri/:kalemId
exports.faturaKalemiGuncelle = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const govde = req.body || {};
  await faturaEvrakService.makineKaleminiKaydet({ proc, kalemId: req.params.kalemId, girdi: govde, dosyalar: req.files || {}, duzenle: true,
    kim: { user: req.user, eskiIstemci: govde.tutarParaBirimi !== 'TRY' } });
  res.json({ success: true, message: 'Fatura kalemi güncellendi', data: faturaYaniti(proc.toJSON()) });
});

// DELETE /process/:id/fatura-kalemleri/:kalemId
exports.faturaKalemiSil = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  await mps.faturaKalemiSil(proc, req.params.kalemId, { user: req.user });
  res.json({ success: true, message: 'Fatura kalemi silindi', data: faturaYaniti(proc.toJSON()) });
});

exports.updateProcessFields = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const updated = await mps.updateFields(proc, req.body || {}, req.user);
  res.json({ success: true, data: updated });
});

exports.updateProcessStatus = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const { status: newStatus, note } = req.body || {};
  const updated = await mps.changeStatus(proc, newStatus, { note, user: req.user });
  res.json({ success: true, data: updated, statusBadge: status.getStatusBadge(updated.status) });
});

exports.setBarcode = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const { barcode, autoSend } = req.body || {};
  const result = await mps.setBarcode(proc, barcode, { user: req.user, autoSend });
  res.json({ success: true, data: result });
});

exports.previewMail = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const { templateCode } = req.body || {};
  const preview = await mps.previewMail(proc, templateCode, { user: req.user });
  res.json({ success: true, data: preview });
});

exports.sendMail = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  // subject/body: önizlemede elle düzenlenmiş metin (müşteri isteği — "anlık değişimler için")
  const { templateCode, toOverride, ccOverride, subject, body } = req.body || {};
  const result = await mps.sendProcessMail(proc, templateCode, {
    user: req.user, toOverride, ccOverride, subjectOverride: subject, bodyOverride: body
  });
  res.json({ success: true, data: result });
});

// ───────── 📮 ARA KONTROL — belge geneli firma maili (makine listesi + fatura talebi) ─────────

exports.araKontrolCompose = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  const ekVar = req.query.ekVar === '1';
  const data = await araKontrolService.composeAraKontrol({ tesvikModel, tesvikId, ekVar });
  res.json({ success: true, data });
});

// 📑 Ara Kontrol özel mail şablonları — listele / kaydet / sil
exports.araKontrolSablonList = wrap(async (req, res) => {
  const data = await araKontrolService.listOzelSablonlar();
  res.json({ success: true, data });
});

exports.araKontrolSablonSave = wrap(async (req, res) => {
  const { ad, subject, body, code, sistemListesi, mevcutEkler } = req.body || {};
  // multipart ile gelen dosyalar şablona sabit ek olarak kaydedilir (müşteri talebi)
  let korunanEkler = [];
  try {
    korunanEkler = typeof mevcutEkler === 'string' ? JSON.parse(mevcutEkler) : (mevcutEkler || []);
  } catch (_) { korunanEkler = []; }

  const data = await araKontrolService.saveOzelSablon({
    ad, subject, body, code, user: req.user,
    files: req.uploadedFiles || [],
    sistemListesi: sistemListesi === '1' || sistemListesi === true,
    mevcutEkler: korunanEkler
  });
  res.json({ success: true, data, message: 'Şablon kaydedildi' });
});

exports.araKontrolSablonDelete = wrap(async (req, res) => {
  await araKontrolService.deleteOzelSablon(req.params.code);
  res.json({ success: true, message: 'Şablon silindi' });
});

exports.araKontrolSend = wrap(async (req, res) => {
  const { tesvikModel, tesvikId } = req.params;
  getModel(tesvikModel);
  const { to, cc, subject, body, sistemListesi, sablonKodu, sablonEkAdlari } = req.body || {};
  const parseList = (v) => String(v || '').split(/[;,\s]+/).map((s) => s.trim()).filter((s) => s.includes('@'));

  // Ekler: elle yüklenen dosyalar + istenirse sistemden üretilen makine listesi Excel'i
  const attachments = (req.uploadedFiles || []).map((f) => ({ filename: f.originalname, content: f.buffer }));
  if (sistemListesi === '1') {
    const xlsx = await araKontrolService.buildMakineListesiXlsx(tesvikModel, tesvikId);
    attachments.push({ filename: xlsx.fileName, content: xlsx.buffer });
  }
  // Şablona kayıtlı sabit ekler (müşteri: "şablonu kaydedince yüklenen ekini de kaydetme").
  // Dosya yolları DAİMA şablon kaydından okunur; istemciden yalnızca "hangi ekler kalsın"
  // bilgisi (ad listesi) kabul edilir — böylece rastgele dosya yolu iliştirilemez.
  if (sablonKodu) {
    const sablon = await araKontrolService.getOzelSablon(sablonKodu);
    let secilenEkler = sablon?.ekler || [];
    if (sablonEkAdlari) {
      try {
        const adlar = typeof sablonEkAdlari === 'string' ? JSON.parse(sablonEkAdlari) : sablonEkAdlari;
        if (Array.isArray(adlar)) secilenEkler = secilenEkler.filter((e) => adlar.includes(e.dosyaAdi));
      } catch (_) { /* bozuk liste → şablonun tüm ekleri gider */ }
    }
    if (secilenEkler.length) {
      attachments.push(...araKontrolService.sablonEkleriniAttachmentaCevir(secilenEkler));
    }
  }

  const result = await araKontrolService.sendAraKontrol({
    tesvikModel, tesvikId,
    to: parseList(to), cc: parseList(cc),
    subject, body, attachments, user: req.user
  });
  res.json({ success: true, data: result });
});

exports.resendMail = wrap(async (req, res) => {
  const result = await mps.resendMail(req.params.mailLogId, { user: req.user });
  res.json({ success: true, data: result });
});

exports.ensureFolders = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const folder = await mps.ensureFolders(proc, { user: req.user });
  res.json({ success: true, data: folder });
});

exports.createUploadLink = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const link = await mps.ensureUploadLink(proc, { days: req.body && req.body.days, user: req.user });
  res.json({ success: true, data: { uploadLink: link, token: proc.uploadToken, expiresAt: proc.uploadTokenExpiresAt } });
});

exports.stopReminders = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  await mps.stopReminders(proc, { user: req.user });
  res.json({ success: true, data: proc });
});

exports.resumeReminders = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  await mps.resumeReminders(proc, { user: req.user });
  res.json({ success: true, data: proc });
});

// Admin paneli üzerinden evrak yükleme (çoklu dosya destekli)
exports.adminUpload = wrap(async (req, res) => {
  const proc = await loadProc(req.params.id);
  const files = req.uploadedFiles || (req.file ? [req.file] : []);
  if (!files.length) { const e = new Error('Dosya bulunamadı.'); e.code = 'NO_RECIPIENT'; throw e; }
  const documentType = (req.body && req.body.documentType) || 'diger';
  const { identity, machineFields } = await mps.buildContext(proc);
  const folderRel = storageService.machineFolderRel(identity, machineFields, proc.listType);
  await storageService.ensureMachineStructure(identity, machineFields, proc.listType);

  const docs = [];
  for (const file of files) {
    const saved = await storageService.saveBuffer({
      folderRel, documentTypeFolder: getDocumentTypeFolder(documentType),
      originalName: file.originalname, buffer: file.buffer
    });
    const doc = await mps.recordUploadedDocument({
      proc, documentType, saved, fileSize: file.size, mimeType: file.mimetype,
      uploadedBy: req.user._id, uploadedByType: 'admin', uploaderName: req.user.adSoyad || req.user.email,
      note: (req.body && req.body.note) || '', originalName: file.originalname
    });
    docs.push(doc);
  }
  res.json({ success: true, data: docs, count: docs.length });
});

// ───────── EVRAK İNDİR / SİL ─────────
// İndirme API üzerinden (auth'lu) yapılır. Cloudinary dosyaları redirect, local dosyalar sendFile ile servis edilir.
exports.downloadDocument = wrap(async (req, res) => {
  const doc = await UploadedDocument.findById(req.params.id).lean();
  if (!doc) { const e = new Error('Evrak kaydı bulunamadı.'); e.code = 'PROC_NOT_FOUND'; throw e; }
  return storageService.serveFile(doc, res);
});

async function evrakKaydiniSil(doc, user) {
  // Depolama sağlayıcıdan sil (Cloudinary veya local disk)
  try {
    await storageService.deleteFile(doc);
  } catch (err) { console.warn('⚠️ [tesvikMakine] dosya silinemedi:', err && err.message); }

  await doc.deleteOne();
  if (doc.machineProcessId) {
    const proc = await MachineProcess.findById(doc.machineProcessId);
    if (proc) {
      proc.documentCount = Math.max(0, (proc.documentCount || 0) - 1);
      await proc.save();
      await mps.addLog({
        proc, actionType: 'fields_updated',
        note: `Evrak silindi: ${doc.originalName || doc.fileName}`,
        meta: { deletedDocumentId: doc._id, documentType: doc.documentType }, user
      });
    }
  }
}

// ?ortak=1 → toplu linkten gelen yüklemenin bütün makinelerdeki kopyaları (ekranda tek satır görünüyor)
exports.deleteDocument = wrap(async (req, res) => {
  const doc = await UploadedDocument.findById(req.params.id);
  if (!doc) { const e = new Error('Evrak kaydı bulunamadı.'); e.code = 'PROC_NOT_FOUND'; throw e; }
  let silinecekler = [doc];
  if (req.query.ortak === '1') {
    const belgeEvraklari = await UploadedDocument.find({ tesvikModel: doc.tesvikModel, tesvikId: doc.tesvikId }).lean();
    const idler = ayniYuklemeninKopyalari(belgeEvraklari, doc._id);
    silinecekler = await UploadedDocument.find({ _id: { $in: idler } });
  }
  for (const d of silinecekler) await evrakKaydiniSil(d, req.user);
  res.json({ success: true, silinen: silinecekler.length });
});

// ───────── TOPLU İŞLEM ─────────
// body: { targets:[{tesvikModel,tesvikId,listType,rowId}], action, payload }
exports.bulk = wrap(async (req, res) => {
  const { targets = [], action, payload = {} } = req.body || {};
  if (!Array.isArray(targets) || !targets.length) { const e = new Error('Hedef makine seçilmedi.'); e.code = 'BAD_MODEL'; throw e; }
  const results = [];
  for (const t of targets) {
    try {
      const proc = await mps.ensureProcess({ ...t, user: req.user });
      let out = { ok: true, rowId: t.rowId };
      if (action === 'set_status') { await mps.changeStatus(proc, payload.status, { note: payload.note, user: req.user }); out.status = payload.status; }
      else if (action === 'send_mail') { const r = await mps.sendProcessMail(proc, payload.templateCode, { user: req.user }); out.mailLogId = r.mailLog._id; }
      else if (action === 'create_folders') { const f = await mps.ensureFolders(proc, { user: req.user }); out.folderPath = f.folderPath; }
      else if (action === 'upload_link') { out.uploadLink = await mps.ensureUploadLink(proc, { user: req.user }); }
      else { out = { ok: false, rowId: t.rowId, error: 'Bilinmeyen aksiyon' }; }
      results.push(out);
    } catch (err) {
      results.push({ ok: false, rowId: t.rowId, error: err.message, code: err.code });
    }
  }
  res.json({ success: true, data: { action, results, total: targets.length, succeeded: results.filter((r) => r.ok).length } });
});

// ───────── BİLDİRİMLER (yeni yüklenen evraklar) ─────────
exports.getNotifications = wrap(async (req, res) => {
  const docs = await UploadedDocument.find({ seenByAdmin: false }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ success: true, data: docs, count: docs.length });
});

exports.markNotificationsSeen = wrap(async (req, res) => {
  const ids = (req.body && req.body.ids) || null;
  const filter = ids && ids.length ? { _id: { $in: ids } } : { seenByAdmin: false };
  await UploadedDocument.updateMany(filter, { $set: { seenByAdmin: true } });
  res.json({ success: true });
});

// ───────── RAPORLAR ─────────
exports.reports = wrap(async (req, res) => {
  const type = req.params.type;
  if (type === 'suppliers') {
    const data = await MachineProcess.aggregate([
      { $match: { status: { $nin: CLOSED_STATUSES }, supplierCompanyName: { $ne: '' } } },
      { $group: { _id: '$supplierCompanyName', open: { $sum: 1 }, lastMailAt: { $max: '$lastMailAt' } } },
      { $sort: { open: -1 } }, { $limit: 200 }
    ]);
    return res.json({ success: true, data });
  }
  if (type === 'kdv-waiting' || type === 'invoice-draft-waiting') {
    const st = type === 'kdv-waiting' ? MACHINE_STATUS.WAITING_KDV_EXEMPTION : MACHINE_STATUS.WAITING_INVOICE_DRAFT;
    const data = await MachineProcess.find({ status: st }).select('firmaName documentNo siraNo machineName supplierCompanyName lastMailAt nextReminderAt').sort({ nextReminderAt: 1 }).limit(500).lean();
    return res.json({ success: true, data });
  }
  if (type === 'firms') {
    const data = await MachineProcess.aggregate([
      { $group: { _id: '$firmaName', total: { $sum: 1 }, open: { $sum: { $cond: [{ $in: ['$status', CLOSED_STATUSES] }, 0, 1] } }, completed: { $sum: { $cond: [{ $eq: ['$status', MACHINE_STATUS.COMPLETED] }, 1, 0] } } } },
      { $sort: { open: -1 } }, { $limit: 300 }
    ]);
    return res.json({ success: true, data });
  }
  const e = new Error('Bilinmeyen rapor türü.'); e.code = 'BAD_MODEL'; throw e;
});

// ───────── MAİL ŞABLONLARI (admin) ─────────
exports.listTemplates = wrap(async (req, res) => {
  const { seedMailTemplates } = require('../services/tesvikMakine/mailTemplateProvider');
  await seedMailTemplates();
  const templates = await MailTemplate.find({}).sort({ code: 1 }).lean();
  res.json({ success: true, data: templates });
});

exports.updateTemplate = wrap(async (req, res) => {
  const { code } = req.params;
  const { name, subjectTemplate, bodyTemplate, isActive } = req.body || {};
  const tpl = await MailTemplate.findOne({ code });
  if (!tpl) { const e = new Error('Şablon bulunamadı.'); e.code = 'TEMPLATE_NOT_FOUND'; throw e; }
  if (name !== undefined) tpl.name = name;
  if (subjectTemplate !== undefined) tpl.subjectTemplate = subjectTemplate;
  if (bodyTemplate !== undefined) tpl.bodyTemplate = bodyTemplate;
  if (isActive !== undefined) tpl.isActive = isActive;
  tpl.placeholders = Array.from(new Set([...extractPlaceholders(tpl.subjectTemplate), ...extractPlaceholders(tpl.bodyTemplate)]));
  tpl.updatedByUserId = req.user._id;
  await tpl.save();
  res.json({ success: true, data: tpl });
});

// ───────── SMTP TEST & HATIRLATMA TETİKLE (admin) ─────────
exports.testSmtp = wrap(async (req, res) => {
  if (!mailService.isConfigured()) { const e = new Error('SMTP yapılandırılmadı (SMTP_HOST/SMTP_USER).'); e.code = 'SMTP_NOT_CONFIGURED'; throw e; }
  await mailService.verify();
  const to = (req.body && req.body.to) || req.user.email;
  await mailService.sendMail({ to, subject: 'SMTP Test - Teşvik Makine Modülü', text: 'Bu bir SMTP test mailidir. Ayarlarınız çalışıyor.\n\n' + mps.getSignature() });
  res.json({ success: true, message: `Test maili gönderildi: ${to}` });
});

exports.runReminders = wrap(async (req, res) => {
  const summary = await reminderService.processDueReminders({ now: new Date() });
  res.json({ success: true, data: summary });
});

// ───────── BAKANLIK MAİL PARSER ─────────
exports.parseMail = wrap(async (req, res) => {
  const text = (req.body && req.body.text) || '';
  const parsed = ministryParser.parse(text);
  const match = await ministryParser.matchToMachine(parsed);
  res.json({ success: true, data: { parsed, match } });
});

exports.ingestMail = wrap(async (req, res) => {
  const { text, autoApply, sender, subject } = req.body || {};
  const result = await ministryParser.ingest(text, { user: req.user, autoApply: !!autoApply, sender, subject });
  res.json({ success: true, data: result });
});

exports.listParserQueue = wrap(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  const items = await ParsedMinistryMail.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  res.json({ success: true, data: items });
});

exports.linkParserQueue = wrap(async (req, res) => {
  const { tesvikModel, tesvikId, listType, rowId, applyBarcode } = req.body || {};
  const result = await ministryParser.linkQueueItem(req.params.id, { tesvikModel, tesvikId, listType, rowId, applyBarcode: applyBarcode !== false, user: req.user });
  res.json({ success: true, data: result });
});

// Eşleşmeyen kayıt için aday makineleri getir (parse edilen belge no/id'den) → elle bağlama UI'ı
exports.parserCandidates = wrap(async (req, res) => {
  const rec = await ParsedMinistryMail.findById(req.params.id).lean();
  if (!rec) { const e = new Error('Kayıt bulunamadı.'); e.code = 'PROC_NOT_FOUND'; throw e; }
  const found = await ministryParser.findCertificate(rec.parsed?.belgeNo, rec.parsed?.belgeId);
  if (!found) return res.json({ success: true, data: { found: false, machines: [] } });
  const identity = resolver.extractCertIdentity(found.cert);
  const machines = resolver.listAllMachines(found.cert);
  res.json({ success: true, data: { found: true, tesvikModel: found.tesvikModel, tesvikId: found.cert._id, firmaName: identity.firmaName, machines } });
});

exports.deleteParserQueue = wrap(async (req, res) => {
  await ParsedMinistryMail.findByIdAndDelete(req.params.id);
  res.json({ success: true });
});

// ───────── TOPLU MAİL (tek ortak mail) ─────────
//
// Müşteri: "toplu işlem yaparken maili düzenleyebilelim ve tek bir ortak mail
// gitsin... Mesela toplu mail göndere tıklayınca o mail şablonunu ve e-mail
// seçme yerini getirebilir, direkt kayıtlı olan şablonu gönderiyor."
//
// Eski akış: /bulk action='send_mail' → her makine için AYRI mail. Tedarikçi 10
// kalemlik teslimat için 10 mail alıyordu. Yeni akış: önce ÖNİZLE (şablon
// doldurulmuş, alıcılar önerilmiş), kullanıcı düzenler, sonra TEK mail gider.

// Seçilen hedeflerin süreç kayıtlarını getirir (yoksa oluşturur)
async function topluSurecler(targets, user) {
  const ilk = targets && targets[0];
  if (ilk && targets.some((t) => t.tesvikModel !== ilk.tesvikModel || String(t.tesvikId) !== String(ilk.tesvikId))) {
    const e = new Error('Toplu mail yalnızca aynı belgedeki makineler için gönderilebilir.'); e.code = 'BAD_INPUT'; throw e;
  }
  const list = [];
  for (const t of targets || []) {
    list.push(await mps.ensureProcess({ ...t, user }));
  }
  return list;
}

exports.bulkMailPreview = wrap(async (req, res) => {
  const { targets = [], templateCode } = req.body || {};
  if (!Array.isArray(targets) || !targets.length) {
    const e = new Error('Hedef makine seçilmedi.'); e.code = 'BAD_INPUT'; throw e;
  }
  const {
    topluPlaceholderVerisi, topluKonuSablonu, makineIdEksikSiralar, eksikAlanEtiketleri
  } = require('../services/tesvikMakine/topluMailIcerik');
  const { snapshotuCanliylaGuncelle } = require('../services/tesvikMakine/certificateResolver');
  const topluYukleme = require('../services/tesvikMakine/topluYuklemeService');
  const engine = require('../services/tesvikMakine/mailTemplateEngine');

  const surecler = await topluSurecler(targets, req.user);
  // Metin İLK sürecin bağlamıyla kuruluyor (firma/belge hepsinde aynı), ama
  // makine kimlikleri TÜM seçilenlerden birleştiriliyor.
  const onizleme = await mps.composeMail(surecler[0], templateCode, {});

  // Makine ID'leri süreç kopyasından değil canlı satırlardan: ID sonradan girilmiş olabilir
  const canli = [];
  for (const p of surecler) {
    const { machineFields } = await mps.buildContext(p);
    canli.push(snapshotuCanliylaGuncelle(p, machineFields));
  }

  // TEK yükleme linki; yüklenen evrak seçilen her makineye işlenir.
  // Müşteri: "belge yükleme linki gelmiyor ... (uploadLink) olarak geliyor" — önizleme hiç link üretmiyordu.
  let uploadLink = '';
  if (onizleme.needsUploadLink) {
    ({ link: uploadLink } = await topluYukleme.ensureTopluYuklemeLinki(surecler, { user: req.user }));
    uploadLink = mps.mailYuklemeLinki(uploadLink, templateCode);
  }
  const veri = topluPlaceholderVerisi({ ...(onizleme.data || {}), uploadLink }, canli);

  // Konu makine adı olmadan ("YTB 568825 Kapsamında Fatura Kesimi Hk."). Şablon mongoose belgesi
  // olabilir; yayma (spread) alanları kopyalamaz, bu yüzden düz nesne kuruluyor.
  const tpl = await mps.resolveTemplate(templateCode);
  const rendered = engine.renderTemplate({
    subjectTemplate: topluKonuSablonu(tpl.subjectTemplate),
    bodyTemplate: tpl.bodyTemplate
  }, veri);
  // Tekil mailde KDV muafiyet linki gövdeye ekleniyor; toplu metinde de eksik kalmasın.
  // İthal makinelerde / beyanname talebinde eklenmez (müşteri: "KDV Muafiyet yazısı linkine de gerek yok")
  const body = mps.kdvLinkiUygun(templateCode, surecler)
    ? mps.kdvLinkiEkle(rendered.body, onizleme.kdvMuafiyet)
    : rendered.body;

  res.json({
    success: true,
    data: {
      to: onizleme.to, cc: onizleme.cc,
      subject: rendered.subject, body,
      makineler: canli.map((p) => ({ rowId: p.rowId, siraNo: p.siraNo, makineId: p.makineId })),
      makineIdListesi: veri.makineIdListesi,
      siraNoListesi: veri.siraNoListesi,
      uploadLink,
      // Doldurulamayan alanlar gönderimden ÖNCE gösterilir; gönderimde de engelleniyor
      eksikAlanlar: eksikAlanEtiketleri(rendered.missing),
      makineIdEksik: makineIdEksikSiralar(canli),
      belgeSuresi: onizleme.belgeSuresi,
      smtpConfigured: mailService.isConfigured()
    }
  });
});

// Ek dosyalı gönderim multipart gelir (müşteri: "Ek yükleyebilirsek yeter" — beyanname listesi); o
// durumda hedefler JSON metni olarak gelir
exports.bulkMailSend = wrap(async (req, res) => {
  const govde = req.body || {};
  let { targets = [] } = govde;
  if (typeof targets === 'string') {
    try { targets = JSON.parse(targets); } catch (_) { targets = []; }
  }
  const { templateCode, to, cc, subject, body } = govde;
  if (!Array.isArray(targets) || !targets.length) {
    const e = new Error('Hedef makine seçilmedi.'); e.code = 'BAD_INPUT'; throw e;
  }
  if (!String(subject || '').trim() || !String(body || '').trim()) {
    const e = new Error('Mail konusu ve metni boş olamaz.'); e.code = 'EMPTY_CONTENT'; throw e;
  }

  // Doldurulmamış yer tutucuyla mail gitmesin: tedarikçiye "{makineId}" yazan mail gitmesi
  // müşterinin şikâyetiydi. Kullanıcı metni düzeltip tekrar gönderir.
  const { cozulmemisYerTutucular, eksikAlanEtiketleri } = require('../services/tesvikMakine/topluMailIcerik');
  const kalan = cozulmemisYerTutucular(`${subject}\n${body}`);
  if (kalan.length) {
    const e = new Error(`Mail metninde doldurulmamış alan var: ${kalan.map((k) => `{${k}}`).join(', ')} (${eksikAlanEtiketleri(kalan).join(', ')}). Metni düzeltip tekrar gönderin.`);
    e.code = 'TEMPLATE_INCOMPLETE'; e.missing = kalan; throw e;
  }

  const surecler = await topluSurecler(targets, req.user);

  // TEK gönderim: ilk süreç üzerinden, konu/metin/alıcı elle verilmiş hâliyle.
  // Log da tek — N adet log üretmek "10 mail gitti" izlenimi verirdi, oysa 1 gitti.
  // Kapsanan makineler yanıtta dönüyor ki arayüz kaç kalemin dahil olduğunu yazsın.
  const r = await mps.sendProcessMail(surecler[0], templateCode, {
    user: req.user,
    toOverride: to,
    ccOverride: cc,
    subjectOverride: subject,
    bodyOverride: body,
    // Son mail tarihi + zaman çizelgesi seçilen HER makineye (eskiden yalnız ilkinde görünüyordu)
    kapsananSurecler: surecler.slice(1),
    // multer Türkçe adı latin1 çözüyor ("GÃ¼mrÃ¼k…") — ek adı alıcıya düzgün gitsin
    ekler: (req.uploadedFiles || []).map((f) => ({ filename: dosyaAdiDuzelt(f.originalname), content: f.buffer }))
  });

  res.json({
    success: true,
    message: `Tek mail gönderildi — ${surecler.length} makine kalemi kapsandı`,
    data: { mailLogId: r.mailLog._id, makineSayisi: surecler.length }
  });
});

// test için
exports._buildCertMatch = buildCertMatch;
