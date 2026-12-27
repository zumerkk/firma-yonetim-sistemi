// ⚙️ MACHINE PROCESS SERVICE - Teşvik makine sürecinin çekirdek iş mantığı
// Durum geçişleri, barkod (bakanlık otomasyon kodu) akışı, mail orkestrasyonu (önizle/gönder/taslak),
// klasör & upload-link, evrak kaydı, hatırlatma planlama — hepsi audit log ile.

const MachineProcess = require('../../models/MachineProcess');
const MailLog = require('../../models/MailLog');
const MachineProcessLog = require('../../models/MachineProcessLog');
const ReminderJob = require('../../models/ReminderJob');
const DocumentFolder = require('../../models/DocumentFolder');
const UploadedDocument = require('../../models/UploadedDocument');

const status = require('../../constants/tesvikMakineStatus');
const {
  MAIL_TEMPLATE_CODE, MAIL_STATUS, PROCESS_ACTION, REMINDER_TYPE,
  DEFAULT_SIGNATURE, getDocumentTypeFolder, DOCUMENT_TYPES
} = require('../../constants/tesvikMakineMail');

const resolver = require('./certificateResolver');
const mailService = require('./mailService');
const engine = require('./mailTemplateEngine');
const storageService = require('./storageService');
const faturaEvrakDeposu = require('./faturaEvrakDeposu');
const tokenService = require('./uploadTokenService');
const kdvMuafiyetService = require('./kdvMuafiyetService');
const { resolveTemplate } = require('./mailTemplateProvider');
const { belgeSuresiDurumu, mailGonderilebilirMi } = require('../../utils/belgeGecerlilik');
const { yevmiyeKaydiniOku } = require('../../utils/yevmiyeKaydi');
const { zorunluEvraklariDogrula } = require('../../constants/faturaEvrak');

const { MACHINE_STATUS } = status;
const FATURA_EVRAK_OZEL_ALANLARI = '+faturalar.istekOzeti +faturalar.evraklar.depo +faturalar.evraklar.istekId +faturalar.evraklar.istekOzeti +silinenFaturaKalemleri';

// ───────────────────────── Yardımcılar ─────────────────────────
function reminderDays() {
  const d = Number(process.env.REMINDER_DAYS);
  return Number.isFinite(d) && d > 0 ? d : 7;
}

function getSignature() {
  const s = process.env.MAIL_SIGNATURE;
  if (s && s.trim()) return s.replace(/\\n/g, '\n');
  return DEFAULT_SIGNATURE;
}

function autoSendDefault() {
  return String(process.env.AUTO_SEND_ENABLED || '').toLowerCase() === 'true';
}

function parseEmails(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input.map((s) => String(s).trim()).filter(Boolean);
  return String(input).split(/[;,\s]+/).map((s) => s.trim()).filter(Boolean);
}

// Hangi şablon kime gider
function audienceForTemplate(code) {
  switch (code) {
    case MAIL_TEMPLATE_CODE.CUSTOMER_DOCUMENT_REQUEST:
      return 'customer';
    case MAIL_TEMPLATE_CODE.REMINDER_NO_RESPONSE:
      return 'reminder';
    default:
      return 'supplier';
  }
}

function recipientsFor(proc, audience) {
  if (audience === 'customer') {
    return { to: proc.customerEmails || [], cc: [] };
  }
  return { to: proc.supplierEmails || [], cc: proc.supplierCcEmails || [] };
}

function templateNeedsUploadLink(tpl) {
  return /\{uploadLink\}/.test(tpl.subjectTemplate || '') || /\{uploadLink\}/.test(tpl.bodyTemplate || '');
}

// Aynı token yaşamaya devam eder; maildeki amaç URL'de taşınır. Sonraki bir hatırlatma/taslak maili
// daha önce gönderilmiş onay mailinin linkini tekrar "taslak" hâline getirmesin.
function mailYuklemeLinki(link, templateCode) {
  const tur = templateCode === MAIL_TEMPLATE_CODE.INVOICE_DRAFT_APPROVED ? 'fatura_onayli'
    : templateCode === MAIL_TEMPLATE_CODE.SUPPLIER_VERIFICATION_INVOICE_INSTRUCTION ? 'fatura_taslak' : '';
  if (!link || !tur) return link;
  const [adres, sorgu = ''] = String(link).split('?');
  const params = new URLSearchParams(sorgu);
  params.set('evrakTuru', tur);
  return `${adres}?${params.toString()}`;
}

async function sureclerinMailSuresiniKontrolEt(surecler) {
  const gorulen = new Set();
  for (const p of surecler) {
    const key = `${p.tesvikModel}:${p.tesvikId}`;
    if (gorulen.has(key)) continue;
    gorulen.add(key);
    const { cert } = await buildContext(p);
    mailGonderilebilirMi(cert);
  }
}

// Audit log yaz
// Bir sürecin mailleri: kendi mailleri + kapsandığı toplu mailler (bkz. MailLog.kapsananSurecIds)
function surecMailFiltresi(procId) {
  return { $or: [{ machineProcessId: procId }, { kapsananSurecIds: procId }] };
}

async function addLog({ proc, actionType, oldStatus = '', newStatus = '', note = '', meta = {}, user = null, performedByLabel = '' }) {
  return MachineProcessLog.create({
    machineProcessId: proc._id,
    rowId: proc.rowId,
    tesvikModel: proc.tesvikModel,
    tesvikId: proc.tesvikId,
    actionType,
    oldStatus,
    newStatus,
    note,
    meta,
    performedByUserId: user ? user._id : null,
    performedByLabel: performedByLabel || (user ? (user.adSoyad || user.email || '') : 'Sistem')
  });
}

// cert + identity + makine alanlarını birlikte yükle
async function buildContext(proc) {
  const cert = await resolver.loadCertificate(proc.tesvikModel, proc.tesvikId, { populateFirma: true });
  if (!cert) {
    const err = new Error('Bağlı teşvik belgesi bulunamadı.');
    err.code = 'CERT_NOT_FOUND';
    throw err;
  }
  const identity = resolver.extractCertIdentity(cert);
  const row = resolver.findMachineRow(cert, proc.listType, proc.rowId);
  const machineFields = resolver.extractMachineFields(row, proc.listType);
  return { cert, identity, machineFields, row };
}

// ───────────────────────── Süreç oluşturma / listeleme ─────────────────────────

// Bir makine satırı için süreç kaydını bul ya da oluştur (idempotent)
async function ensureProcess({ tesvikModel, tesvikId, listType, rowId, user }) {
  if (!['Tesvik', 'YeniTesvik'].includes(tesvikModel)) {
    const e = new Error('Geçersiz belge modeli.'); e.code = 'BAD_MODEL'; throw e;
  }
  let proc = await MachineProcess.findOne({ tesvikModel, tesvikId, rowId });
  if (proc) {
    if (proc.listType !== listType) throw Object.assign(new Error('Makine satırı bu listede bulunamadı.'), { code: 'ROW_NOT_FOUND' });
    await eskiFaturaOzetiniKalemeCevir(proc);
    return proc;
  }

  // Yeni: gömülü satırı doğrula + snapshot al
  const cert = await resolver.loadCertificate(tesvikModel, tesvikId, { populateFirma: true });
  if (!cert) { const e = new Error('Teşvik belgesi bulunamadı.'); e.code = 'CERT_NOT_FOUND'; throw e; }
  const row = resolver.findMachineRow(cert, listType, rowId);
  if (!row) {
    const e = new Error('Belirtilen makine satırı (rowId) bu belgede bulunamadı. Belge no/ID ve liste türünü kontrol edin.');
    e.code = 'ROW_NOT_FOUND'; throw e;
  }
  const identity = resolver.extractCertIdentity(cert);
  const machineFields = resolver.extractMachineFields(row, listType);
  const snapshot = resolver.buildSnapshot(identity, machineFields);

  proc = await MachineProcess.create({
    tesvikModel, tesvikId, rowId, listType,
    ...snapshot,
    status: MACHINE_STATUS.NOT_STARTED,
    autoSendEnabled: autoSendDefault(),
    createdByUserId: user ? user._id : null
  });
  await addLog({ proc, actionType: PROCESS_ACTION.CREATED, newStatus: proc.status, note: 'Makine süreci başlatıldı', user });
  return proc;
}

// /tesvikler/[id]/makineler → tüm makine satırları + (varsa) süreçleri birleşik
async function listForCertificate({ tesvikModel, tesvikId }) {
  await resolver.ensureRowIds(tesvikModel, tesvikId); // eski kayıtlarda eksik rowId'leri tamamla
  const cert = await resolver.loadCertificate(tesvikModel, tesvikId, { populateFirma: true });
  if (!cert) { const e = new Error('Teşvik belgesi bulunamadı.'); e.code = 'CERT_NOT_FOUND'; throw e; }
  const identity = resolver.extractCertIdentity(cert);
  const machines = resolver.listAllMachines(cert);
  const procs = await MachineProcess.find({ tesvikModel, tesvikId }).lean();
  const procByRow = new Map(procs.map((p) => [`${p.listType}:${p.rowId}`, p]));

  const rows = machines.map((m) => {
    const p = procByRow.get(`${m.listType}:${m.rowId}`) || null;
    const st = p ? p.status : MACHINE_STATUS.NOT_STARTED;
    return {
      ...m,
      identity,
      process: p,
      status: st,
      statusBadge: status.getStatusBadge(st),
      lastMailAt: p ? p.lastMailAt : null,
      nextReminderAt: p ? p.nextReminderAt : null,
      documentCount: p ? p.documentCount : 0,
      supplierCompanyName: p ? p.supplierCompanyName : '',
      supplierTaxNumber: p ? p.supplierTaxNumber : '',
      supplierEmails: p ? p.supplierEmails : [],
      customerContactName: p ? p.customerContactName : '',
      customerEmails: p ? p.customerEmails : [],
      barcode: p ? p.barcode : '',
      // 🧾 Fatura gerçekleşme alanları (Yerli Liste düzenlenebilir kolonları)
      faturalar: p ? faturaKalemleriniOku(p) : [],
      invoiceRealizedValue: p ? p.invoiceRealizedValue : 0,
      faturaTutarToplamlari: p ? faturaTutarToplamlari(p) : {},
      invoiceRealizedQty: p ? p.invoiceRealizedQty : 0,
      invoiceNo: p ? p.invoiceNo : '',
      invoiceDate: p ? p.invoiceDate : null
    };
  });
  return { certificate: { _id: cert._id, tesvikModel, ...identity }, rows };
}

// ───────────────────────── Alan & durum güncelleme ─────────────────────────

// Fatura özet alanları (invoice*) burada YOK: kalemlerden hesaplanır (faturaOzetiniYenile).
// Müşteri (13.10.2026): "Fatura değerleri vs buradan güncellenmesin sadece kayıt edilenler görünsün".
const EDITABLE_FIELDS = [
  'supplierCompanyName', 'supplierTaxNumber', 'customerContactName',
  'kdvExemptRequired', 'invoiceDescriptionAuto', 'autoSendEnabled', 'dueDate', 'notes'
];

// 🔄 Fatura gerçekleşme bilgilerini ana teşvik belgesinin gömülü makine satırına geri yaz.
// MachineProcess'teki invoiceRealizedValue/Qty → YeniTesvik.makineListeleri.yerli[].gerceklesenTutar/Adet
// Pre-save hook'ları tetiklememek için doğrudan $set ile yazar.
async function syncInvoiceToMasterList(proc) {
  try {
    const M = resolver.modelFor(proc.tesvikModel);
    const lk = proc.listType === 'import' ? 'ithal' : 'yerli';

    const cert = await M.findById(proc.tesvikId).select('makineListeleri').lean();
    if (!cert || !cert.makineListeleri) return;

    const list = cert.makineListeleri[lk] || [];
    const idx = list.findIndex((r) => String(r.rowId) === String(proc.rowId));
    if (idx < 0) return;

    for (let deneme = 0; deneme < 5; deneme += 1) {
      const son = await MachineProcess.findById(proc._id).select('invoiceRealizedQty invoiceRealizedValue __v').lean();
      if (!son) return;
      const update = {};
      update[`makineListeleri.${lk}.$[makine].gerceklesenAdet`] = son.invoiceRealizedQty || 0;
      update[`makineListeleri.${lk}.$[makine].gerceklesenTutar`] = son.invoiceRealizedValue || 0;
      await M.collection.updateOne({ _id: cert._id }, { $set: update }, { arrayFilters: [{ 'makine.rowId': proc.rowId }] });
      const sonSurum = await MachineProcess.findById(proc._id).select('__v').lean();
      // Başka kalem kaydı bu yansıtma sırasında bittiyse en yeni toplamla tekrar yazılır.
      if (!sonSurum || sonSurum.__v === son.__v) return;
    }
  } catch (err) {
    console.warn('⚠️ [tesvikMakine] fatura→master sync atlandı:', err && err.message);
  }
}

/**
 * 🧾 Fatura kalemlerinden toplamları hesaplar ve sürece yazar.
 *
 * Müşteri (29.09.2026): kalemler "makine ana listesinde toplam miktar ve toplam tutar kısmına
 * yansısın". Tek kalemli eski akış bozulmasın diye invoice* alanları TOPLAM olarak tutulur;
 * ızgaralar, Excel/PDF çıktıları ve ana liste senkronu değişmeden çalışır.
 *
 * @param {object} proc  MachineProcess belgesi (yerinde güncellenir)
 * @param {Array} kalemler  [{ tarih, no, tutar, adet }]
 */
const faturaSayi = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function faturaKalemiParaBirimi(kalem, proc) {
  if (proc.listType !== 'import') return 'TRY';
  // Eski firma formu USD, personel formu makinenin döviz cinsini kullanıyordu.
  const eskiParaBirimi = kalem.kaynak === 'firma' ? 'USD' : proc.currency || 'USD';
  const kod = String(kalem.tutarParaBirimi || eskiParaBirimi).trim().toUpperCase();
  if (kod === 'TL') return 'TRY';
  return /^[A-Z0-9]{1,10}$/.test(kod) ? kod : 'USD';
}

function faturaKalemiTlTutari(kalem, paraBirimi) {
  return paraBirimi === 'TRY' ? faturaSayi(kalem.tutar) : kalem.malBedeliTl;
}

function tutariKurusaCevir(deger) {
  const tutar = faturaSayi(deger);
  // Ondalık basamağı sayı çarpımıyla kaydırmak 1.005 gibi değerlerde yarım kuruşu kaybettirir.
  const [katsayi, us = '0'] = Math.abs(tutar).toString().split('e');
  return Math.sign(tutar) * Math.round(Number(`${katsayi}e${Number(us) + 2}`));
}

function faturaTutarToplamlari(proc, kalemler = faturaKalemleriniOku(proc)) {
  const kurus = new Map();
  const tutariEkle = (paraBirimi, tutar) => {
    if (tutar) kurus.set(paraBirimi, (kurus.get(paraBirimi) || 0) + tutariKurusaCevir(tutar));
  };
  for (const kalem of kalemler) {
    const paraBirimi = faturaKalemiParaBirimi(kalem, proc);
    tutariEkle('TRY', faturaKalemiTlTutari(kalem, paraBirimi));
    if (paraBirimi !== 'TRY') tutariEkle(paraBirimi, faturaSayi(kalem.tutar));
  }
  return Object.fromEntries(Array.from(kurus, ([kod, tutar]) => [kod, tutar / 100]));
}

/**
 * Tek bir fatura kalemini doğrular/temizler. Tamamen boşsa null döner.
 * Kimlik ve kaynak bilgisi (kim, ne zaman, personel mi firma mı) korunur — eskiden bu eşleme
 * yalnız tarih/no/tutar/adet'i taşıyordu, kaydedilen her listede diğer alanlar düşerdi.
 */
function faturaKalemiTemizle(k = {}) {
  const tarih = k.tarih ? new Date(k.tarih) : undefined;
  const kalem = {
    tarih: tarih && !Number.isNaN(tarih.getTime()) ? tarih : undefined,
    no: String(k.no || '').trim().slice(0, 100),
    ...(Object.hasOwn(k, 'yevmiyeNo') && { yevmiyeNo: k.yevmiyeNo }),
    ...(Object.hasOwn(k, 'yevmiyeTarihi') && { yevmiyeTarihi: k.yevmiyeTarihi }),
    icerik: String(k.icerik || '').trim().slice(0, 500),
    tutar: faturaSayi(k.tutar),
    tutarParaBirimi: k.tutarParaBirimi,
    malBedeliTl: k.malBedeliTl,
    finansalKiralamaMi: k.finansalKiralamaMi === true,
    adet: faturaSayi(k.adet),
    kaynak: k.kaynak === 'firma' ? 'firma' : 'personel',
    girenAdi: String(k.girenAdi || '').trim().slice(0, 120),
    girisTarihi: k.girisTarihi ? new Date(k.girisTarihi) : new Date()
  };
  if (k._id) kalem._id = k._id;
  // Tamamen boş satır kaydedilmez (kullanıcı satır ekleyip vazgeçebiliyor)
  if (!kalem.no && !kalem.tutar && !kalem.malBedeliTl && !kalem.adet && !kalem.tarih && !kalem.icerik) return null;
  return kalem;
}

/** Sürecin mevcut kalemlerinden özet alanları (invoice*) yeniden hesaplar. */
function faturaOzetiniYenile(proc) {
  const kalemler = proc.faturalar || [];
  // Ana listedeki gerçekleşen mal bedeli TL'dir. Önceki dövizli kalemler
  // kendi para birimlerinde kalır ve ayrı gösterilir.
  proc.invoiceRealizedValue = faturaTutarToplamlari(proc, kalemler).TRY || 0;
  proc.invoiceRealizedQty = kalemler.reduce((t, k) => t + faturaSayi(k.adet), 0);
  // Özet alanlar: tek kalemde o kalemin no'su, çoklu kalemde virgülle ilk üçü
  const nolar = kalemler.map((k) => k.no).filter(Boolean);
  proc.invoiceNo = nolar.length <= 3 ? nolar.join(', ') : `${nolar.slice(0, 3).join(', ')} +${nolar.length - 3}`;
  const tarihler = kalemler.map((k) => k.tarih).filter(Boolean).map((t) => new Date(t)).sort((a, b) => a - b);
  proc.invoiceDate = tarihler[0];
  return proc;
}

function faturaToplamlariniHesapla(proc, kalemler) {
  proc.faturalar = (Array.isArray(kalemler) ? kalemler : []).map(faturaKalemiTemizle).filter(Boolean);
  return faturaOzetiniYenile(proc);
}

// Açılış göçü henüz çalışmamış/yarıda kalmış olsa da eski fatura görünür ve yeni kalem eklenirken
// korunur. Kararlı kimlik, ilk okuma ile kalemi düzeltme/silme arasında değişmez.
function faturaKalemleriniOku(proc) {
  if (proc.faturalar && proc.faturalar.length) return proc.faturalar;
  const kalem = faturaKalemiTemizle({
    _id: proc._id, tarih: proc.invoiceDate, no: proc.invoiceNo,
    tutar: proc.invoiceRealizedValue, adet: proc.invoiceRealizedQty,
    kaynak: 'personel', girenAdi: 'Önceki kayıt', girisTarihi: proc.updatedAt || proc.createdAt
  });
  return kalem ? [kalem] : [];
}

async function eskiFaturaOzetiniKalemeCevir(proc) {
  if (proc.faturalar && proc.faturalar.length) return proc;
  const kalemler = faturaKalemleriniOku(proc);
  if (!kalemler.length) return proc;
  // Eşzamanlı eklenen kalemin üstüne yazılmaz. Sürüm artışı kalem kaydının CAS denetimine katılır.
  await MachineProcess.updateOne(
    { _id: proc._id, 'faturalar.0': { $exists: false } },
    { $set: { faturalar: kalemler }, $inc: { __v: 1 } },
    { timestamps: false }
  );
  const taze = await MachineProcess.findById(proc._id);
  if (taze) proc.init(taze.toObject());
  return proc;
}

/**
 * 🩹 Açılış göçü: kalem listesi gelmeden önce fatura bilgisi doğrudan özet alanlara
 * (invoiceRealizedValue/Qty, invoiceNo, invoiceDate) yazılmış süreçler (canlıda 13.10.2026: 84'ün 4'ü).
 * Özet artık kalemlerden hesaplandığı için ilk yeni kalemde bu değerler silinirdi; tek kaleme
 * çevrilir. Yalnız kalemi hiç olmayan süreçlere dokunur → tekrar çalışınca bir şey yapmaz.
 */
async function eskiFaturaOzetleriniKalemeCevir() {
  const adaylar = await MachineProcess.find({
    'faturalar.0': { $exists: false },
    $or: [{ invoiceRealizedValue: { $ne: 0, $exists: true } }, { invoiceRealizedQty: { $ne: 0, $exists: true } },
      { invoiceNo: { $nin: ['', null], $exists: true } }, { invoiceDate: { $ne: null, $exists: true } }]
  }).select('invoiceRealizedValue invoiceRealizedQty invoiceNo invoiceDate updatedAt').lean();
  let cevrilen = 0;
  for (const p of adaylar) {
    const kalemler = faturaKalemleriniOku(p);
    if (!kalemler.length) continue;
    const r = await MachineProcess.updateOne(
      { _id: p._id, 'faturalar.0': { $exists: false } },
      { $set: { faturalar: kalemler }, $inc: { __v: 1 } },
      { timestamps: false }
    );
    cevrilen += r.modifiedCount || 0;
  }
  return cevrilen;
}

// ───────── 🧾 Fatura kalemi: tek tek ekle / düzelt / sil ─────────
// Bütün listeyi yeniden yazmak yerine kalem bazlı: firma kendi linkinden kalem eklerken personel aynı
// makinede düzeltme yapıyorsa biri ötekinin kalemini silmesin.

async function faturaKaydiniBitir(proc, degistir, not, user, performedByLabel, kayittanSonra, yetkiyiDogrula) {
  let kaydedilen;
  for (let deneme = 0; deneme < 5; deneme += 1) {
    const taze = await MachineProcess.findById(proc._id).select(FATURA_EVRAK_OZEL_ALANLARI);
    if (!taze) throw faturaHatasi('Makine süreci bulunamadı.', 'PROC_NOT_FOUND');
    taze.faturalar = faturaKalemleriniOku(taze);
    degistir(taze);
    faturaOzetiniYenile(taze);
    if (yetkiyiDogrula) await yetkiyiDogrula(taze);
    // Kalem listesi ve toplamları birlikte, ancak okunan sürüm hâlâ güncelse yazılır. Başka kullanıcı
    // arada kalem eklediyse yeni liste üzerinden yeniden denenir; eski listeyle üstüne yazılmaz.
    kaydedilen = await MachineProcess.findOneAndUpdate(
      { _id: taze._id, __v: taze.__v === undefined ? { $exists: false } : taze.__v },
      { $set: { faturalar: taze.faturalar.toObject(), faturaKalemleriKaydedildi: true, invoiceRealizedValue: taze.invoiceRealizedValue,
        silinenFaturaKalemleri: taze.silinenFaturaKalemleri,
        invoiceRealizedQty: taze.invoiceRealizedQty, invoiceNo: taze.invoiceNo, invoiceDate: taze.invoiceDate || null,
        updatedByUserId: user ? user._id : taze.updatedByUserId }, $inc: { __v: 1 } },
      { new: true, runValidators: true }
    );
    if (kaydedilen) break;
  }
  if (!kaydedilen) throw faturaHatasi('Faturalar başka bir kullanıcı tarafından güncellendi. Lütfen yeniden deneyin.', 'FATURA_CAKISMA');
  if (kayittanSonra) await kayittanSonra();
  proc.init(kaydedilen.toObject());
  await syncInvoiceToMasterList(proc);
  await addLog({ proc, actionType: PROCESS_ACTION.FIELDS_UPDATED, note: not, meta: { kalem: proc.faturalar.length, toplam: proc.invoiceRealizedValue }, user, performedByLabel });
  return proc;
}

function faturaHatasi(mesaj, code = 'FATURA_GECERSIZ') {
  const e = new Error(mesaj);
  e.code = code;
  e.status = code === 'FATURA_CAKISMA' ? 409 : ['FATURA_YOK', 'PROC_NOT_FOUND'].includes(code) ? 404 : 400;
  return e;
}

function faturaFinansalKiralamasiniOku(listType, girdi = {}, mevcut = {}) {
  const deger = Object.hasOwn(girdi, 'finansalKiralamaMi') ? girdi.finansalKiralamaMi : mevcut.finansalKiralamaMi ?? false;
  if (typeof deger !== 'boolean' || (listType !== 'local' && deger)) {
    throw faturaHatasi('Finansal kiralama seçimi yalnız yerli fatura kaleminde kullanılabilir ve onay kutusu değeri olmalıdır.');
  }
  return deger;
}

/** @param {{kaynak?: 'personel'|'firma', girenAdi?: string}} kim */
async function faturaKalemiEkle(proc, girdi, { user = null, kaynak = 'personel', girenAdi = '', kalemId, eskiIstemci = false, evraklar = [], istekOzeti, zorunluEvrak = false, yetkiyiDogrula } = {}) {
  const finansalKiralamaMi = faturaFinansalKiralamasiniOku(proc.listType, girdi);
  const tutarParaBirimi = eskiIstemci ? faturaKalemiParaBirimi({ kaynak }, proc) : 'TRY';
  const kalem = faturaKalemiTemizle({
    ...girdi, ...yevmiyeKaydiniOku(girdi), finansalKiralamaMi, _id: kalemId, kaynak, tutarParaBirimi, malBedeliTl: undefined, girisTarihi: new Date(),
    girenAdi: girenAdi || (user && user.adSoyad) || ''
  });
  if (!kalem) throw faturaHatasi('Fatura tarihi, numarası, içeriği veya tutarından en az birini girin.');
  if (kalem.tutar < 0 || kalem.adet < 0) throw faturaHatasi('Tutar ve adet eksi olamaz.');
  const kim = kaynak === 'firma' ? `Firma${kalem.girenAdi ? ` — ${kalem.girenAdi}` : ''}` : '';
  return faturaKaydiniBitir(proc, (p) => {
    if (kalemId && p.silinenFaturaKalemleri.some((k) => String(k.kalemId) === String(kalemId))) {
      throw faturaHatasi('Bu kayıt daha önce silinmiş. Yeni bir kayıt için formu yeniden açın.', 'FATURA_CAKISMA');
    }
    const mevcut = kalemId && p.faturalar.id(kalemId);
    if (mevcut) {
      if (!istekOzeti || (mevcut.istekOzeti || mevcut.evraklar[0]?.istekOzeti) !== istekOzeti) throw faturaHatasi('Bu kayıt kimliği farklı bir kalem için kullanılmış.', 'FATURA_CAKISMA');
      return;
    }
    if (zorunluEvrak) zorunluEvraklariDogrula(p.listType, evraklar, { finansalKiralamaMi });
    p.faturalar.push({ ...kalem, evraklar, istekOzeti });
  }, `Fatura kalemi eklendi${kalem.no ? `: ${kalem.no}` : ''}${kim ? ` (${kim})` : ''}`, user, kim, undefined, yetkiyiDogrula);
}

async function faturaKalemiGuncelle(proc, kalemId, girdi, { user = null, eskiIstemci = false, yetkiyiDogrula, performedByLabel, evraklar = [], zorunluEvrak = false, istekOzeti, istekId } = {}) {
  const yevmiye = yevmiyeKaydiniOku(girdi);
  return faturaKaydiniBitir(proc, (p) => {
    const mevcut = p.faturalar.id(kalemId);
    if (!mevcut) throw faturaHatasi('Fatura kalemi bulunamadı.', 'FATURA_YOK');
    const finansalKiralamaMi = faturaFinansalKiralamasiniOku(p.listType, girdi, mevcut);
    const oncekiIstek = istekId && mevcut.evraklar.find((e) => e.istekId === istekId);
    if (oncekiIstek) {
      if (oncekiIstek.istekOzeti !== istekOzeti) throw faturaHatasi('Bu yükleme kimliği farklı bir kalem için kullanılmış.', 'FATURA_CAKISMA');
      return;
    }
    if (zorunluEvrak) zorunluEvraklariDogrula(p.listType, [...mevcut.evraklar, ...evraklar], { finansalKiralamaMi });
    const tutarParaBirimi = faturaKalemiParaBirimi(mevcut, p);
    let malBedeliTl = mevcut.malBedeliTl;
    if (Object.hasOwn(girdi, 'malBedeliTl')) {
      if (tutarParaBirimi === 'TRY') throw faturaHatasi('TL karşılığı yalnız dövizli ithal kalemlere girilebilir.');
      malBedeliTl = girdi.malBedeliTl;
      if (malBedeliTl === null) malBedeliTl = undefined;
      else if (typeof malBedeliTl !== 'number' || !/^\d{1,13}(?:\.\d{1,2})?$/.test(String(malBedeliTl)) || malBedeliTl <= 0) {
        throw faturaHatasi('Mal bedelini sıfırdan büyük ve en fazla iki ondalık hane ile girin.');
      }
    }
    const yeni = faturaKalemiTemizle({ ...mevcut.toObject(), ...girdi, ...yevmiye, malBedeliTl, _id: mevcut._id, kaynak: mevcut.kaynak, girenAdi: mevcut.girenAdi, girisTarihi: mevcut.girisTarihi });
    if (!yeni) throw faturaHatasi('Kalem boş bırakılamaz; silmek için Sil düğmesini kullanın.');
    if (yeni.tutar < 0 || yeni.adet < 0) throw faturaHatasi('Tutar ve adet eksi olamaz.');
    if (eskiIstemci && p.listType === 'import' && mevcut.tutarParaBirimi === 'TRY' && yeni.tutar !== mevcut.tutar) {
      throw faturaHatasi('TL tutarını güncellemek için sayfayı yenileyip tekrar deneyin.');
    }
    mevcut.set({ tarih: yeni.tarih, no: yeni.no, icerik: yeni.icerik, tutar: yeni.tutar, adet: yeni.adet, tutarParaBirimi, malBedeliTl, finansalKiralamaMi, ...yevmiye });
    mevcut.evraklar.push(...evraklar);
  }, 'Fatura kalemi düzeltildi', user, performedByLabel, undefined, yetkiyiDogrula);
}

async function faturaKalemiSil(proc, kalemId, { user = null, yetkiyiDogrula, performedByLabel } = {}) {
  let silinecekler;
  return faturaKaydiniBitir(proc, (p) => {
    const mevcut = p.faturalar.id(kalemId);
    const silinen = p.silinenFaturaKalemleri.find((k) => String(k.kalemId) === String(kalemId));
    if (!mevcut) {
      if (!silinen) throw faturaHatasi('Fatura kalemi bulunamadı.', 'FATURA_YOK');
      silinecekler = silinen.depolar;
      return;
    }
    silinecekler = mevcut.evraklar.map((e) => e.depo).filter(Boolean);
    p.silinenFaturaKalemleri.push({ kalemId: mevcut._id, depolar: silinecekler });
    mevcut.deleteOne();
  }, 'Fatura kalemi silindi', user, performedByLabel, async () => {
    const kalanlar = await faturaEvrakDepolariniSil(silinecekler);
    await MachineProcess.updateOne({ _id: proc._id, 'silinenFaturaKalemleri.kalemId': kalemId }, { $set: { 'silinenFaturaKalemleri.$.depolar': kalanlar } });
  }, yetkiyiDogrula);
}

async function faturaEvrakDepolariniSil(depolar) {
  const kalanlar = [];
  for (const depo of depolar) {
    try { await faturaEvrakDeposu.sil(depo); }
    catch (error) { kalanlar.push(depo); console.warn('Fatura ekinin depo kopyası silinemedi:', error.message); }
  }
  return kalanlar;
}

function faturaEvraklariniEkle({ surecId, tesvikModel, tesvikId, rowId, listType, kalemId, kaynak, evraklar, istekId }) {
  const kalem = { _id: kalemId, ...(kaynak && { kaynak }) };
  if (istekId) kalem['evraklar.istekId'] = { $ne: istekId };
  return MachineProcess.findOneAndUpdate({
    _id: surecId, tesvikModel, tesvikId, rowId, listType, faturalar: { $elemMatch: kalem }
  }, {
    $push: { 'faturalar.$.evraklar': { $each: evraklar } }, $inc: { __v: 1 }
  }, { new: true, runValidators: true });
}

async function updateFields(proc, fields = {}, user) {
  const changed = {};
  for (const f of EDITABLE_FIELDS) {
    if (fields[f] !== undefined) { proc[f] = fields[f]; changed[f] = fields[f]; }
  }
  if (fields.supplierEmails !== undefined) { proc.supplierEmails = parseEmails(fields.supplierEmails); changed.supplierEmails = proc.supplierEmails; }
  if (fields.supplierCcEmails !== undefined) { proc.supplierCcEmails = parseEmails(fields.supplierCcEmails); changed.supplierCcEmails = proc.supplierCcEmails; }
  if (fields.customerEmails !== undefined) { proc.customerEmails = parseEmails(fields.customerEmails); changed.customerEmails = proc.customerEmails; }
  // Barkod düzeltme/temizleme — durum akışını TETİKLEMEZ (akış için setBarcode kullanılır)
  if (fields.barcode !== undefined) {
    const code = String(fields.barcode || '').trim();
    if (code !== proc.barcode) { proc.barcode = code; changed.barcode = code || '(temizlendi)'; }
  }
  proc.updatedByUserId = user ? user._id : proc.updatedByUserId;
  await proc.save();

  if (Object.keys(changed).length) {
    await addLog({ proc, actionType: PROCESS_ACTION.FIELDS_UPDATED, note: 'Alanlar güncellendi', meta: { changed: Object.keys(changed) }, user });
  }
  return proc;
}

async function changeStatus(proc, newStatus, { note = '', user = null, actionType = PROCESS_ACTION.STATUS_CHANGE } = {}) {
  if (!status.isValidStatus(newStatus)) {
    const e = new Error(`Geçersiz durum: ${newStatus}`); e.code = 'BAD_STATUS'; throw e;
  }
  const oldStatus = proc.status;
  if (oldStatus === newStatus) return proc;
  proc.status = newStatus;
  if (newStatus === MACHINE_STATUS.COMPLETED || newStatus === MACHINE_STATUS.INVOICE_APPROVED) {
    if (newStatus === MACHINE_STATUS.COMPLETED) proc.completedAt = new Date();
  }
  // Hatırlatma bastırılan duruma geçildiyse bekleyen hatırlatmaları iptal et
  if (status.isReminderSuppressed(newStatus)) {
    proc.nextReminderAt = null;
    await ReminderJob.updateMany(
      { machineProcessId: proc._id, status: 'pending' },
      { $set: { status: 'skipped', skipReason: `status:${newStatus}` } }
    );
  }
  proc.updatedByUserId = user ? user._id : proc.updatedByUserId;
  await proc.save();
  await addLog({ proc, actionType, oldStatus, newStatus, note, user });
  return proc;
}

// ───────────────────────── Mail oluşturma / önizleme / gönderme ─────────────────────────

// Şablonu render et (DB yazmaz). uploadLink dışarıdan verilir.
// subjectOverride/bodyOverride: önizlemede elle düzenlenmiş konu/içerik — doluysa şablon yerine bunlar gönderilir
async function composeMail(proc, templateCode, { uploadLink = '', toOverride, ccOverride, subjectOverride, bodyOverride } = {}) {
  const tpl = await resolveTemplate(templateCode);
  const { cert, identity, machineFields } = await buildContext(proc);
  // Arşivlenen yazılar yeni tedarikçi mesajlarına otomatik olarak eklenmez.
  // Önceden gönderilen bağlantılar ve elle yazılmış mesajlar değişmez.
  const kdvMuafiyet = kdvMuafiyetService.ozet(null);
  // {mailTarihi} = bu makine için SON GÖNDERİLEN mailin tarihi (müşteri isteği: hatırlatmada
  // bugünün değil, önceki talebin tarihi yazmalı). Hiç gönderilmiş mail yoksa bugüne düşer.
  let mailDate = new Date();
  if (`${tpl.subjectTemplate || ''} ${tpl.bodyTemplate || ''}`.includes('{mailTarihi}')) {
    const sonGonderilen = await MailLog.findOne({ ...surecMailFiltresi(proc._id), status: MAIL_STATUS.SENT })
      .sort({ sentAt: -1, createdAt: -1 })
      .select('sentAt createdAt')
      .lean();
    if (sonGonderilen) mailDate = sonGonderilen.sentAt || sonGonderilen.createdAt || mailDate;
  }
  // Makine ID/adı süreç kopyasından değil canlı satırdan (bkz. resolver.snapshotuCanliylaGuncelle)
  const data = resolver.buildPlaceholderData({
    process: resolver.snapshotuCanliylaGuncelle(proc, machineFields),
    identity, signature: getSignature(), uploadLink: mailYuklemeLinki(uploadLink, templateCode), mailDate, kdvMuafiyet
  });
  const rendered = engine.renderTemplate(tpl, data);
  const audience = audienceForTemplate(templateCode);
  const def = recipientsFor(proc, audience);
  const to = toOverride !== undefined ? parseEmails(toOverride) : def.to;
  const cc = ccOverride !== undefined ? parseEmails(ccOverride) : def.cc;
  // Müşteri isteği ("maili istediğimiz gibi düzenleyebilelim"): önizlemede düzenlenen metin şablonun önüne geçer
  const subject = (typeof subjectOverride === 'string' && subjectOverride.trim()) ? subjectOverride : rendered.subject;
  // Müşteri isteği: KDV muafiyet yazısı EK olarak değil, indirme linki olarak iletilir.
  // Şablonda {kdvMuafiyetLinki} yoksa link imzanın üstüne otomatik eklenir.
  // Elle düzenlenmiş metne (bodyOverride) DOKUNULMAZ — kullanıcı önizlemede linki
  // bilerek sildiyse gönderimde geri gelmemeli.
  const body = (typeof bodyOverride === 'string' && bodyOverride.trim())
    ? bodyOverride
    : (kdvLinkiUygun(templateCode, [proc]) ? kdvLinkiEkle(rendered.body, kdvMuafiyet) : rendered.body);
  return {
    template: tpl, audience, subject, body, to, cc,
    // Toplu mailde ayni veri makine listeleriyle zenginlestirilip yeniden
    // render ediliyor (bkz. topluMailIcerik). Disari vermezsek cagiran
    // tarafin sablon verisini bastan kurmasi gerekirdi.
    data,
    missing: rendered.missing, ok: rendered.ok && to.length > 0,
    needsUploadLink: templateNeedsUploadLink(tpl), kdvMuafiyet,
    // Süresi dolmuş belgeye mail gitmez (müşteri, 13.10.2026) — önizleme uyarır, gönderim reddeder
    belgeSuresi: belgeSuresiDurumu(cert)
  };
}

// KDV muafiyet yazısı yerli alımların (fatura) belgesidir. İthal makinelerde (gümrükte) ve beyanname
// talebinde gerekmez — müşteri (22.09.2026): "KDV Muafiyet yazısı linkine de gerek yok".
function kdvLinkiUygun(templateCode, surecler = []) {
  if (templateCode === MAIL_TEMPLATE_CODE.SUPPLIER_BEYANNAME_REQUEST) return false;
  return !(surecler || []).some((p) => p && p.listType === 'import');
}

// 🧾 KDV muafiyet yazısı indirme linkini mail gövdesine ekler.
// Kural: yazı yüklenmiş VE bugün geçerlilik aralığındaysa eklenir — süresi dolmuş bir
// yazının linki tedarikçiye gönderilmez. İmza bloğu varsa linki imzanın ÜSTÜNE koyar.
function kdvLinkiEkle(body, kdvMuafiyet) {
  const link = kdvMuafiyet && kdvMuafiyet.varMi && kdvMuafiyet.gecerliMi ? kdvMuafiyet.indirmeLinki : '';
  if (!link) return body;
  const metin = String(body || '');
  if (metin.includes(link)) return metin; // şablonda {kdvMuafiyetLinki} vardı ya da elle eklenmiş

  const blok = ['KDV muafiyet yazısını aşağıdaki bağlantıdan indirebilirsiniz:', '', link].join('\n');
  const imza = getSignature();
  const imzaIdx = imza ? metin.lastIndexOf(imza) : -1;
  if (imzaIdx > 0) {
    return `${metin.slice(0, imzaIdx).replace(/\s+$/, '')}\n\n${blok}\n\n${metin.slice(imzaIdx)}`;
  }
  return `${metin.replace(/\s+$/, '')}\n\n${blok}\n`;
}

// Önizleme: gerekirse upload link üretir (idempotent), MailLog YAZMAZ
async function previewMail(proc, templateCode, { user } = {}) {
  const tpl = await resolveTemplate(templateCode);
  let uploadLink = '';
  if (templateNeedsUploadLink(tpl)) uploadLink = await ensureUploadLink(proc, { user });
  const composed = await composeMail(proc, templateCode, { uploadLink });
  const missingRecipients = composed.to.length === 0;
  return {
    templateCode,
    subject: composed.subject,
    body: composed.body,
    to: composed.to,
    cc: composed.cc,
    missing: composed.missing,
    missingRecipients,
    belgeSuresi: composed.belgeSuresi,
    canSend: composed.ok && mailService.isConfigured() && !composed.belgeSuresi.doldu,
    smtpConfigured: mailService.isConfigured(),
    // Önizleme ekranı bunu gösterir: link eklendi mi, süresi dolmuş mu, hiç yüklenmemiş mi
    kdvMuafiyet: composed.kdvMuafiyet
  };
}

// MailLog oluştur (taslak) — autoSend kapalıyken kullanılır
async function createDraftMail(proc, templateCode, { user, uploadLink } = {}) {
  const composed = await composeMail(proc, templateCode, { uploadLink });
  const log = await MailLog.create({
    tesvikModel: proc.tesvikModel, tesvikId: proc.tesvikId, machineProcessId: proc._id, rowId: proc.rowId,
    templateCode, toEmails: composed.to, ccEmails: composed.cc,
    subject: composed.subject, body: composed.body,
    status: MAIL_STATUS.DRAFT, createdByUserId: user ? user._id : null
  });
  await addLog({ proc, actionType: PROCESS_ACTION.MAIL_DRAFT, note: `Taslak: ${templateCode}`, meta: { mailLogId: log._id, templateCode }, user });
  return log;
}

// Asıl gönderim. Doğrulama başarısızsa fırlatır (eksik placeholder/alıcı).
// kapsananSurecler: toplu mailde ilk süreç dışındaki makineler. Mail TEK gider ve tek log tutulur; ama
// son mail tarihi ve zaman çizelgesi kaydı hepsine yazılır (eskiden yalnız ilk makinede görünüyordu).
// ekler: nodemailer ekleri [{ filename, content }] — toplu mail penceresinden yüklenen dosyalar
async function sendProcessMail(proc, templateCode, { user, toOverride, ccOverride, subjectOverride, bodyOverride, isReminder = false, reminderMailLogId = null, kapsananSurecler = [], ekler = [] } = {}) {
  const digerleri = (kapsananSurecler || []).filter((p) => p && String(p._id) !== String(proc._id));
  await sureclerinMailSuresiniKontrolEt([proc, ...digerleri]);
  const toplu = digerleri.length > 0;
  const topluNotu = toplu ? ` (toplu mail — ${digerleri.length + 1} makine, tek mail)` : '';
  const tpl = await resolveTemplate(templateCode);
  let uploadLink = '';
  if (templateNeedsUploadLink(tpl)) uploadLink = await ensureUploadLink(proc, { user });

  const composed = await composeMail(proc, templateCode, { uploadLink, toOverride, ccOverride, subjectOverride, bodyOverride });
  if (composed.belgeSuresi.doldu) {
    const e = new Error(composed.belgeSuresi.mesaj); e.code = 'BELGE_SURESI_DOLDU'; throw e;
  }
  if (composed.to.length === 0) {
    const e = new Error('Gönderim için alıcı (to) e-posta adresi yok.'); e.code = 'NO_RECIPIENT'; throw e;
  }
  // İçerik elle düzenlendiyse eksik placeholder kontrolü anlamsızlaşır (kullanıcı boşlukları kendisi doldurmuştur)
  if (composed.missing.length && !(typeof bodyOverride === 'string' && bodyOverride.trim())) {
    const e = new Error(`Şablonda eksik bilgi var: ${composed.missing.join(', ')}`);
    e.code = 'TEMPLATE_INCOMPLETE'; e.missing = composed.missing; throw e;
  }

  // Önce taslak log
  const log = await MailLog.create({
    tesvikModel: proc.tesvikModel, tesvikId: proc.tesvikId, machineProcessId: proc._id, rowId: proc.rowId,
    templateCode, toEmails: composed.to, ccEmails: composed.cc,
    subject: composed.subject, body: composed.body,
    status: MAIL_STATUS.DRAFT, isReminder, reminderJobId: null,
    kapsananSurecIds: toplu ? [proc._id, ...digerleri.map((p) => p._id)] : [],
    ekDosyaAdlari: (ekler || []).map((e) => e.filename).filter(Boolean),
    createdByUserId: user ? user._id : null
  });

  try {
    const res = await mailService.sendMail({ to: composed.to, cc: composed.cc, subject: composed.subject, text: composed.body, attachments: ekler || [] });
    log.status = MAIL_STATUS.SENT;
    log.smtpMessageId = res.messageId || ''; log.smtpYaniti = String(res.response || '').slice(0, 300); log.reddedilenler = (res.rejected || []).map(String);
    log.sentAt = new Date();
    await log.save();

    // Süreç bookkeeping — toplu mailde kapsanan her makineye
    for (const p of [proc, ...digerleri]) {
      p.lastMailAt = log.sentAt;
      p.lastMailTemplateCode = templateCode;
      await p.save();
      await addLog({ proc: p, actionType: PROCESS_ACTION.MAIL_SENT, note: `Mail gönderildi: ${templateCode}${topluNotu}`, meta: { mailLogId: log._id, templateCode, isReminder, toplu }, user });
    }

    // Asıl mailse hatırlatma planla
    if (!isReminder) await scheduleReminder(proc, log);
    return { mailLog: log, sent: true };
  } catch (error) {
    log.status = MAIL_STATUS.FAILED;
    log.errorMessage = error.message || 'Gönderim hatası';
    await log.save();
    for (const p of [proc, ...digerleri]) {
      await addLog({ proc: p, actionType: PROCESS_ACTION.MAIL_FAILED, note: `${log.errorMessage}${topluNotu}`, meta: { mailLogId: log._id, templateCode, toplu }, user });
    }
    const e = new Error(error.message || 'Mail gönderilemedi');
    e.code = error.code || 'SMTP_SEND_FAILED'; e.mailLogId = log._id; throw e;
  }
}

// Başarısız/taslak maili yeniden gönder
async function resendMail(mailLogId, { user } = {}) {
  const log = await MailLog.findById(mailLogId);
  if (!log) { const e = new Error('Mail kaydı bulunamadı.'); e.code = 'MAILLOG_NOT_FOUND'; throw e; }
  const proc = await MachineProcess.findById(log.machineProcessId);
  if (!proc) { const e = new Error('Süreç bulunamadı.'); e.code = 'PROC_NOT_FOUND'; throw e; }
  const kapsananlar = await MachineProcess.find({ _id: { $in: log.kapsananSurecIds || [] } });
  await sureclerinMailSuresiniKontrolEt([proc, ...kapsananlar]);
  try {
    const res = await mailService.sendMail({ to: log.toEmails, cc: log.ccEmails, subject: log.subject, text: log.body });
    log.status = MAIL_STATUS.SENT; log.smtpMessageId = res.messageId || ''; log.smtpYaniti = String(res.response || '').slice(0, 300); log.reddedilenler = (res.rejected || []).map(String); log.sentAt = new Date(); log.errorMessage = '';
    await log.save();
    proc.lastMailAt = log.sentAt; proc.lastMailTemplateCode = log.templateCode; await proc.save();
    await addLog({ proc, actionType: PROCESS_ACTION.MAIL_SENT, note: `Yeniden gönderildi: ${log.templateCode}`, meta: { mailLogId: log._id }, user });
    if (!log.isReminder) await scheduleReminder(proc, log);
    return { mailLog: log, sent: true };
  } catch (error) {
    log.status = MAIL_STATUS.FAILED; log.errorMessage = error.message || 'Gönderim hatası'; await log.save();
    const e = new Error(error.message || 'Mail gönderilemedi'); e.code = error.code || 'SMTP_SEND_FAILED'; throw e;
  }
}

// ───────────────────────── Barkod (Bakanlık otomasyon kodu) akışı ─────────────────────────
// Kod girilince: durum ministry_code_received → mail hazırla → autoSend ise gönder (verification_mail_sent)
// değilse taslak beklet. Aynı barkod başka süreçte varsa uyarı döner (bloklamaz).
async function setBarcode(proc, barcode, { user, autoSend } = {}) {
  const code = String(barcode || '').trim();
  if (!code) { const e = new Error('Barkod/otomasyon kodu boş olamaz.'); e.code = 'EMPTY_BARCODE'; throw e; }

  // Çakışma kontrolü (uyarı amaçlı)
  const dup = await MachineProcess.findOne({ _id: { $ne: proc._id }, barcode: code }).lean();
  const warning = dup ? `Bu barkod (${code}) zaten başka bir makineye atanmış (Sıra ${dup.siraNo || '-'}, ${dup.machineName || ''}).` : null;

  proc.barcode = code;
  await proc.save();
  await addLog({ proc, actionType: PROCESS_ACTION.BARCODE_ENTERED, note: `Otomasyon kodu girildi: ${code}`, meta: { barcode: code }, user });
  await changeStatus(proc, MACHINE_STATUS.MINISTRY_CODE_RECEIVED, { note: 'Bakanlık otomasyon kodu alındı', user });

  const effectiveAutoSend = autoSend !== undefined ? !!autoSend : (proc.autoSendEnabled || autoSendDefault());
  const templateCode = MAIL_TEMPLATE_CODE.SUPPLIER_VERIFICATION_INVOICE_INSTRUCTION;

  // Önizleme her durumda hazırlanır
  const preview = await composeMail(proc, templateCode, {});

  if (effectiveAutoSend && mailService.isConfigured() && preview.ok) {
    const sent = await sendProcessMail(proc, templateCode, { user });
    await changeStatus(proc, MACHINE_STATUS.VERIFICATION_MAIL_SENT, { note: 'Doğrulama maili otomatik gönderildi', user });
    return { process: proc, autoSent: true, mailLog: sent.mailLog, warning, preview };
  }

  // autoSend kapalı / SMTP yok / eksik bilgi → taslak beklet
  const draft = await createDraftMail(proc, templateCode, { user });
  return { process: proc, autoSent: false, draft, warning, preview, reason: !mailService.isConfigured() ? 'SMTP yapılandırılmadı' : (!preview.ok ? 'Şablon/alıcı eksik' : 'Otomatik gönderim kapalı') };
}

// ───────────────────────── Hatırlatma planlama ─────────────────────────
async function scheduleReminder(proc, mailLog) {
  if (proc.reminderStopped || status.isReminderSuppressed(proc.status)) return null;
  const due = new Date();
  due.setDate(due.getDate() + reminderDays());
  proc.nextReminderAt = due;
  await proc.save();
  const job = await ReminderJob.create({
    machineProcessId: proc._id,
    mailLogId: mailLog ? mailLog._id : null,
    dueAt: due,
    status: 'pending',
    reminderType: REMINDER_TYPE.NO_RESPONSE
  });
  return job;
}

async function stopReminders(proc, { user } = {}) {
  proc.reminderStopped = true;
  proc.nextReminderAt = null;
  await proc.save();
  await ReminderJob.updateMany({ machineProcessId: proc._id, status: 'pending' }, { $set: { status: 'skipped', skipReason: 'manual_stop' } });
  await addLog({ proc, actionType: PROCESS_ACTION.REMINDER_STOPPED, note: 'Hatırlatmalar durduruldu', user });
  return proc;
}

async function resumeReminders(proc, { user } = {}) {
  proc.reminderStopped = false;
  // Açılış migrasyonu (hatirlatmaVarsayilan) elle açılan süreci bir daha kapatmasın
  proc.reminderManuallyEnabledAt = new Date();
  await proc.save();
  // Not metni hatirlatmaVarsayilan.ELLE_ACILDI_NOTU ile aynı kalmalı (geçmiş elle açmaları tanıyor)
  await addLog({ proc, actionType: PROCESS_ACTION.FIELDS_UPDATED, note: 'Hatırlatmalar yeniden etkinleştirildi', user });

  // Hatırlatmalar kapalı başladığı için mail çoğu zaman ÖNCE gidiyor, hatırlatma sonra açılıyor.
  // Planlama yalnızca gönderim anında yapıldığından o durumda hiç hatırlatma kurulmazdı;
  // son asıl maile göre şimdi kur (bekleyen iş varsa ikincisini açma).
  if (proc.lastMailAt && !status.isReminderSuppressed(proc.status)) {
    const bekleyen = await ReminderJob.countDocuments({ machineProcessId: proc._id, status: 'pending' });
    if (!bekleyen) {
      const sonMail = await MailLog.findOne({ ...surecMailFiltresi(proc._id), status: MAIL_STATUS.SENT, isReminder: { $ne: true } })
        .sort({ sentAt: -1, createdAt: -1 });
      await scheduleReminder(proc, sonMail);
    }
  }
  return proc;
}

// Cron tarafından çağrılır: bir hatırlatma jobunu gönder
async function sendReminderForJob(proc, originalMailLog, { user = null } = {}) {
  const tpl = await resolveTemplate(MAIL_TEMPLATE_CODE.REMINDER_NO_RESPONSE);
  let uploadLink = '';
  if (templateNeedsUploadLink(tpl)) uploadLink = await ensureUploadLink(proc, { user });

  // Hatırlatma, asıl mailin alıcılarına gider (varsa); yoksa süreç alıcıları
  const to = originalMailLog && originalMailLog.toEmails && originalMailLog.toEmails.length
    ? originalMailLog.toEmails
    : (proc.supplierEmails && proc.supplierEmails.length ? proc.supplierEmails : proc.customerEmails);
  const cc = originalMailLog ? (originalMailLog.ccEmails || []) : (proc.supplierCcEmails || []);

  const result = await sendProcessMail(proc, MAIL_TEMPLATE_CODE.REMINDER_NO_RESPONSE, {
    user, toOverride: to, ccOverride: cc, isReminder: true
  });
  proc.reminderCount = (proc.reminderCount || 0) + 1;
  proc.lastReminderAt = new Date();
  await proc.save();
  await addLog({ proc, actionType: PROCESS_ACTION.REMINDER_SENT, note: 'Hatırlatma maili gönderildi', meta: { mailLogId: result.mailLog._id }, user });
  return result.mailLog;
}

// ───────────────────────── Klasör & Upload Link ─────────────────────────
async function ensureFolders(proc, { user } = {}) {
  const { identity, machineFields } = await buildContext(proc);
  const res = await storageService.ensureMachineStructure(identity, machineFields, proc.listType);
  let folder = await DocumentFolder.findOne({ tesvikModel: proc.tesvikModel, tesvikId: proc.tesvikId, rowId: proc.rowId, folderPath: res.folderPath });
  if (!folder) {
    folder = await DocumentFolder.create({
      tesvikModel: proc.tesvikModel, tesvikId: proc.tesvikId, machineProcessId: proc._id, rowId: proc.rowId,
      provider: res.provider, folderPath: res.folderPath, shareUrl: res.shareUrl
    });
    await addLog({ proc, actionType: PROCESS_ACTION.FOLDER_CREATED, note: `Klasör oluşturuldu: ${res.folderPath}`, meta: { folderPath: res.folderPath }, user });
  }
  if (!proc.folderId || String(proc.folderId) !== String(folder._id)) {
    proc.folderId = folder._id;
    await proc.save();
  }
  return folder;
}

async function ensureUploadLink(proc, { days, user } = {}) {
  await ensureFolders(proc, { user });

  // Belge no'yu okunaklı önek olarak ekle (varsa): "568825-K7m2Pq9aB3"
  let belgeNo = '';
  try {
    const TesvikModel = proc.tesvikModel === 'YeniTesvik'
      ? require('../../models/YeniTesvik')
      : require('../../models/Tesvik');
    const doc = await TesvikModel.findById(proc.tesvikId).select('belgeYonetimi.belgeNo').lean();
    belgeNo = doc?.belgeYonetimi?.belgeNo || '';
  } catch (_) { /* belge no alınamazsa sadece kısa kod kullanılır */ }

  // Geçerli token aynen kullanılır: belge no revizede değişse bile firmaya gitmiş link yaşamalı.
  if (tokenService.korunmaliMi(proc.uploadToken, proc.uploadTokenExpiresAt)) {
    return tokenService.buildUploadLink(proc.uploadToken);
  }

  proc.uploadToken = tokenService.generateToken(belgeNo);
  proc.uploadTokenExpiresAt = tokenService.computeExpiry(days);
  await proc.save();
  await addLog({ proc, actionType: PROCESS_ACTION.UPLOAD_LINK_CREATED, note: 'Public yükleme linki üretildi', meta: { expiresAt: proc.uploadTokenExpiresAt }, user });
  return tokenService.buildUploadLink(proc.uploadToken);
}

// 🔔 Firma/tedarikçi public link üzerinden evrak yükleyince ekibe bilgilendirme maili.
// Alıcı: UPLOAD_NOTIFY_EMAIL → yoksa SMTP_FROM_EMAIL → yoksa SMTP_USER (kendi gelen kutunuz).
// Best-effort: hata yüklemeyi etkilemez (controller'da .catch ile çağrılır).
async function notifyUploadReceived(proc, { count = 1, documentType = '', uploaderType = '', uploaderName = '', note = '' } = {}) {
  if (!mailService.isConfigured()) return false;
  const to = process.env.UPLOAD_NOTIFY_EMAIL || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
  if (!to) return false;

  const turLabel = (DOCUMENT_TYPES.find((d) => d.key === documentType) || {}).label || documentType || 'Diğer';
  const kim = uploaderType === 'supplier' ? 'Tedarikçi' : 'Firma';
  const subject = `Yeni evrak yüklendi - ${proc.firmaName || 'Firma'}${proc.machineName ? ` - ${proc.machineName}` : ''}`;
  const lines = [
    'Public yükleme bağlantısı üzerinden yeni evrak yüklendi:',
    '',
    `Firma: ${proc.firmaName || '-'}`,
    `Belge No: ${proc.documentNo || '-'}`,
    `Makine: ${proc.machineName || '-'}${proc.siraNo ? ` (${proc.siraNo}. sıra)` : ''}`,
    `Evrak Türü: ${turLabel}`,
    `Dosya Adedi: ${count}`,
    `Yükleyen: ${kim}${uploaderName ? ` - ${uploaderName}` : ''}`
  ];
  if (note) lines.push(`Not: ${note}`);
  lines.push('', 'Detay için Teşvik Makine Yönetimi ekranından ilgili süreci kontrol edebilirsiniz.');

  await mailService.sendMail({ to, subject, text: lines.join('\n') });
  return true;
}

// Yüklenen evrakı kaydet (admin veya public). storageService.saveBuffer çıktısı (saved) + boyut/mime ile çağrılır.
async function recordUploadedDocument({ proc, documentType = 'diger', saved, fileSize = 0, mimeType = '', uploadedBy = null, uploadedByType = 'admin', uploaderName = '', note = '', originalName = '', ortakYuklemeId = null }) {
  const folder = proc.folderId ? await DocumentFolder.findById(proc.folderId) : await ensureFolders(proc);
  const doc = await UploadedDocument.create({
    tesvikModel: proc.tesvikModel, tesvikId: proc.tesvikId, machineProcessId: proc._id, rowId: proc.rowId,
    folderId: folder ? folder._id : null,
    documentType,
    fileName: saved.fileName, originalName: originalName || saved.fileName,
    fileUrl: saved.fileUrl, filePath: saved.relPath, providerFileId: saved.providerFileId || '',
    fileSize: fileSize || 0, mimeType: mimeType || '',
    uploadedBy, uploadedByType, uploaderName, note, seenByAdmin: uploadedByType === 'admin',
    ortakYuklemeId: ortakYuklemeId || null
  });
  proc.documentCount = (proc.documentCount || 0) + 1;
  await proc.save();
  await addLog({
    proc, actionType: PROCESS_ACTION.DOCUMENT_UPLOADED,
    note: `Evrak yüklendi: ${doc.originalName} (${documentType})`,
    meta: { uploadedDocumentId: doc._id, documentType, uploadedByType },
    performedByLabel: uploadedByType === 'admin' ? (uploaderName || 'Admin') : `${uploadedByType} (link)`,
    user: uploadedBy ? { _id: uploadedBy, adSoyad: uploaderName } : null
  });

  // Konservatif otomatik durum ilerletme (asla geri almaz)
  await maybeAdvanceOnUpload(proc, documentType);
  return doc;
}

async function maybeAdvanceOnUpload(proc, documentType) {
  const map = {
    kdv_muafiyet: { from: [MACHINE_STATUS.WAITING_KDV_EXEMPTION], to: MACHINE_STATUS.KDV_EXEMPTION_UPLOADED },
    fatura_taslak: { from: [MACHINE_STATUS.WAITING_INVOICE_DRAFT], to: MACHINE_STATUS.INVOICE_DRAFT_RECEIVED }
  };
  const rule = map[documentType];
  if (rule && rule.from.includes(proc.status)) {
    await changeStatus(proc, rule.to, { note: 'Evrak yüklemesi ile otomatik ilerletildi', actionType: PROCESS_ACTION.STATUS_CHANGE });
  }
}

// ───────────────────────── Timeline ─────────────────────────
async function getTimeline(proc) {
  const logs = await MachineProcessLog.find({ machineProcessId: proc._id }).sort({ createdAt: -1 }).limit(500).lean();
  return logs.map((l) => ({
    id: l._id,
    at: l.createdAt,
    actionType: l.actionType,
    oldStatus: l.oldStatus,
    newStatus: l.newStatus,
    oldStatusLabel: l.oldStatus ? status.getStatusLabel(l.oldStatus) : '',
    newStatusLabel: l.newStatus ? status.getStatusLabel(l.newStatus) : '',
    note: l.note,
    meta: l.meta,
    by: l.performedByLabel || 'Sistem'
  }));
}

module.exports = {
  faturaToplamlariniHesapla,
  faturaTutarToplamlari,
  faturaKalemiParaBirimi,
  faturaKalemiTlTutari,
  tutariKurusaCevir,
  faturaKalemiTemizle,
  faturaFinansalKiralamasiniOku,
  faturaKalemiEkle,
  faturaKalemiGuncelle,
  faturaKalemiSil,
  faturaEvraklariniEkle,
  faturaEvrakDepolariniSil,
  FATURA_EVRAK_OZEL_ALANLARI,
  eskiFaturaOzetleriniKalemeCevir,
  eskiFaturaOzetiniKalemeCevir,
  faturaKalemleriniOku,
  // helpers
  reminderDays, getSignature, autoSendDefault, parseEmails, audienceForTemplate, buildContext, addLog,
  // core
  ensureProcess, listForCertificate, updateFields, changeStatus,
  resolveTemplate,
  composeMail, previewMail, createDraftMail, sendProcessMail, resendMail, kdvLinkiEkle,
  setBarcode,
  scheduleReminder, stopReminders, resumeReminders, sendReminderForJob,
  ensureFolders, ensureUploadLink, recordUploadedDocument, notifyUploadReceived, getTimeline,
  surecMailFiltresi, kdvLinkiUygun, mailYuklemeLinki
};
