// 🧭 CERTIFICATE RESOLVER - Mevcut Tesvik/YeniTesvik gömülü verisini okur
// Süreç katmanı makine MASTER verisini buradan çözer (rowId ile). Tek doğruluk kaynağı = gömülü satır.

const mongoose = require('mongoose');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
let Firma; try { Firma = require('../../models/Firma'); } catch (_) { Firma = null; }

const MODELS = { Tesvik, YeniTesvik };

function modelFor(tesvikModel) {
  const M = MODELS[tesvikModel];
  if (!M) throw new Error(`Bilinmeyen belge modeli: ${tesvikModel}`);
  return M;
}

// 📅 TR tarih (GG.AA.YYYY) — backend'de date lib yok, hafif formatlayıcı
function formatDateTR(date) {
  if (!date) return '';
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const gg = String(d.getDate()).padStart(2, '0');
  const aa = String(d.getMonth() + 1).padStart(2, '0');
  return `${gg}.${aa}.${d.getFullYear()}`;
}

async function loadCertificate(tesvikModel, tesvikId, { populateFirma = false } = {}) {
  const M = modelFor(tesvikModel);
  let q = M.findById(tesvikId);
  if (populateFirma && Firma) q = q.populate('firma', 'tamUnvan vergiNoTC adres firmaEmail');
  const cert = await q.lean();
  return cert;
}

// 🩹 rowId backfill — rowId alanı şemaya eklenmeden önce kaydedilmiş makine satırlarında
// rowId yoktur; bu satırlar süreç katmanında adreslenemez/listelenemez. Eksikleri yerinde üretir.
// Pre-save hook'larını (mali hesaplama vb.) tetiklememek için doğrudan $set ile yazar. Asla throw etmez.
async function ensureRowIds(tesvikModel, tesvikId) {
  try {
    const M = modelFor(tesvikModel);
    const cert = await M.findById(tesvikId).select('makineListeleri').lean();
    if (!cert || !cert.makineListeleri) return false;
    const sets = {};
    for (const key of ['yerli', 'ithal']) {
      (cert.makineListeleri[key] || []).forEach((row, i) => {
        if (!row.rowId) sets[`makineListeleri.${key}.${i}.rowId`] = new mongoose.Types.ObjectId().toString();
      });
    }
    if (!Object.keys(sets).length) return false;
    await M.collection.updateOne({ _id: cert._id }, { $set: sets });
    return true;
  } catch (err) {
    console.warn('⚠️ [tesvikMakine] rowId backfill atlandı:', err && err.message);
    return false;
  }
}

// Belge kimliği (snapshot + placeholder kaynağı)
function extractCertIdentity(cert) {
  if (!cert) return {};
  const firma = cert.firma && typeof cert.firma === 'object' ? cert.firma : null;
  const by = cert.belgeYonetimi || {};
  const yb = cert.yatirimBilgileri || {};
  return {
    firmaName: cert.yatirimciUnvan || (firma && firma.tamUnvan) || cert.kunyeBilgileri?.yatirimciUnvan || '',
    taxNumber: (firma && firma.vergiNoTC) || cert.vergiNoTC || '',
    documentNo: by.belgeNo || '',
    documentId: by.belgeId || '',
    documentDate: by.belgeTarihi || null,
    investmentSubject: yb.yatirimKonusu || '',
    city: yb.yatirimYeriIl || cert.city || '',
    district: yb.yatirimYeriIlce || cert.district || '',
    address: (firma && firma.adres) || cert.address || ''
  };
}

function listKey(listType) {
  return listType === 'import' ? 'ithal' : 'yerli';
}

function listFor(cert, listType) {
  const ml = (cert && cert.makineListeleri) || {};
  return Array.isArray(ml[listKey(listType)]) ? ml[listKey(listType)] : [];
}

// S.Tarih dolu satırlar belgede ve revizyonlarda saklanır. Harcama ve müşteri
// ekranları için bir kopya süzülür. Kaydın dizideki asıl konumu değişmez.
const activeRow = (row) => row && !row.silinmeTarihi;
const sequenceNumber = (row) => Number(row.siraNo) || Number.MAX_SAFE_INTEGER;
const bySequence = (a, b) => sequenceNumber(a) - sequenceNumber(b);

function activeRowsFor(cert, listType) {
  return listFor(cert, listType).filter(activeRow).sort(bySequence);
}

function findMachineRow(cert, listType, rowId) {
  return listFor(cert, listType).find((r) => activeRow(r) && String(r.rowId) === String(rowId)) || null;
}

// Gömülü satırı süreç-katmanı alanlarına eşitle (yerli/ithal farkları normalize)
function extractMachineFields(row, listType) {
  if (!row) return {};
  const isImport = listType === 'import';
  return {
    rowId: row.rowId,
    listType,
    siraNo: Number(row.siraNo || 0),
    makineId: row.makineId || '',
    gtipNo: row.gtipKodu || '',
    machineName: row.adiVeOzelligi || '',
    finansalKiralamaSirket: row.finansalKiralamaSirket || '',
    quantity: Number(row.miktar || 0),
    unit: row.birim || '',
    unitDescription: row.birimAciklamasi || '',
    currency: isImport ? (row.gumrukDovizKodu || 'USD') : 'TRY',
    unitPrice: Number(isImport ? (row.birimFiyatiFob || 0) : (row.birimFiyatiTl || 0)),
    totalPrice: Number(isImport ? (row.toplamTutarFobUsd || 0) : (row.toplamTutariTl || 0)),
    kdvExempt: isImport ? (row.kdvMuafiyeti === 'EVET') : (row.kdvIstisnasi === 'EVET')
  };
}

// Tablo için tüm makineler (yerli + ithal), listType + rowId etiketli
function listAllMachines(cert) {
  const out = [];
  for (const lt of ['local', 'import']) {
    for (const row of listFor(cert, lt)) {
      if (activeRow(row)) out.push(extractMachineFields(row, lt));
    }
  }
  return out.sort(bySequence);
}

// MachineProcess snapshot'ı için birleşik nesne
function buildSnapshot(identity, machineFields) {
  return {
    firmaName: identity.firmaName || '',
    taxNumber: identity.taxNumber || '',
    documentNo: identity.documentNo || '',
    documentId: identity.documentId || '',
    documentDate: identity.documentDate || null,
    siraNo: machineFields.siraNo || 0,
    makineId: machineFields.makineId || '',
    gtipNo: machineFields.gtipNo || '',
    machineName: machineFields.machineName || '',
    quantity: machineFields.quantity || 0,
    unit: machineFields.unit || '',
    unitDescription: machineFields.unitDescription || '',
    currency: machineFields.currency || '',
    unitPrice: machineFields.unitPrice || 0,
    totalPrice: machineFields.totalPrice || 0,
    kdvExempt: !!machineFields.kdvExempt,
    listType: machineFields.listType
  };
}

// 🧩 Mail şablonu için placeholder verisi (snapshot + süreç + imza + upload link)
// kdvMuafiyet: kdvMuafiyetService.ozet() çıktısı — belgeye yüklenmiş KDV muafiyet
// yazısının public indirme linki ve geçerlilik tarihleri (yoksa placeholder'lar boş kalır).
function buildPlaceholderData({ process: proc, identity, signature, uploadLink, mailDate, kdvMuafiyet }) {
  const id = identity || {};
  const p = proc || {};
  const kdv = kdvMuafiyet || {};
  return {
    kdvMuafiyetLinki: kdv.indirmeLinki || '',
    kdvMuafiyetBaslangic: formatDateTR(kdv.gecerlilikBaslangic),
    kdvMuafiyetBitis: formatDateTR(kdv.gecerlilikBitis),
    firmaAdi: p.firmaName || id.firmaName || '',
    makineAdi: p.machineName || '',
    belgeNo: p.documentNo || id.documentNo || '',
    belgeId: p.documentId || id.documentId || '',
    belgeTarihi: formatDateTR(p.documentDate || id.documentDate),
    makineId: p.makineId || '',
    siraNo: p.siraNo != null ? String(p.siraNo) : '',
    tedarikciMail: (Array.isArray(p.supplierEmails) && p.supplierEmails[0]) || '',
    tedarikciVergiNo: p.supplierTaxNumber || '',
    uploadLink: uploadLink || '',
    mailTarihi: formatDateTR(mailDate || new Date()),
    imza: signature || ''
  };
}

// 🔁 Mükerrer belge ayıklama (liste görünümü için)
// Aynı belgeNo+belgeId çifti birden fazla kayıtta varsa yalnızca KANONİK olanı gösterilir:
// tercih sırası → YeniTesvik > Tesvik, sonra makinesi olan, sonra en yeni kayıt.
// belgeNo VE belgeId ikisi de boşsa kayıt tekilleştirilmez (taslaklar birbirini gizlemesin).
function dedupeCertificateRows(rows) {
  // 🔧 FIX (müşteri: "bazı firmaların makineleri kayıtlı olsa bile görünmüyor"):
  // Makine varlığı model tercihinden ÖNCE gelir. Aksi halde aynı belge no'lu bir
  // YeniTesvik kaydı (makinesiz), makineleri olan Tesvik kaydını gizliyordu.
  const score = (r) =>
    (((r.localCount || 0) + (r.importCount || 0)) > 0 ? 1000 : 0) +
    (r.tesvikModel === 'YeniTesvik' ? 100 : 0);
  const newer = (a, b) => new Date(a.createdAt || 0) >= new Date(b.createdAt || 0);
  const keep = new Map();
  for (const r of rows) {
    const no = String(r.belgeNo || '').trim();
    const id = String(r.belgeId || '').trim();
    if (!no && !id) { keep.set(`uniq:${r.tesvikModel}:${r._id}`, r); continue; }
    const key = `${no}|${id}`;
    const prev = keep.get(key);
    if (!prev || score(r) > score(prev) || (score(r) === score(prev) && newer(r, prev))) {
      keep.set(key, r);
    }
  }
  return Array.from(keep.values());
}

// Süreç kaydındaki makine bilgisi SÜRECİN AÇILDIĞI ANIN kopyası. Makine ID'si ETUYS'ten sonradan
// girilir, ad düzeltilir; kopya ise eskide kalır ve mail "{makineId}" gibi boş yer tutucuyla gider.
// Mail metni kurulurken canlı satırın DOLU alanları kopyanın önüne geçer; satır silinmişse
// (alanlar boş gelir) kopya korunur.
function snapshotuCanliylaGuncelle(proc, machineFields) {
  const p = proc && typeof proc.toObject === 'function' ? proc.toObject() : { ...(proc || {}) };
  const a = machineFields || {};
  return {
    ...p,
    makineId: String(a.makineId || '').trim() || p.makineId || '',
    siraNo: a.siraNo || p.siraNo || 0,
    machineName: a.machineName || p.machineName || '',
    gtipNo: a.gtipNo || p.gtipNo || ''
  };
}

module.exports = {
  snapshotuCanliylaGuncelle,
  modelFor,
  formatDateTR,
  loadCertificate,
  ensureRowIds,
  dedupeCertificateRows,
  extractCertIdentity,
  listFor,
  activeRowsFor,
  findMachineRow,
  extractMachineFields,
  listAllMachines,
  buildSnapshot,
  buildPlaceholderData
};
