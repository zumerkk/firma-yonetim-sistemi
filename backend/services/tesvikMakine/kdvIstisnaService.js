const path = require('node:path');
const mongoose = require('mongoose');
const KdvIstisna = require('../../models/KdvIstisna');
const { EVRAK_BOYUTU, EVRAK_SAYISI } = require('../../constants/faturaEvrak');
const { dosyaAdiDuzelt } = require('../../utils/dosyaAdiKodlama');
const { arsivMime } = require('../../utils/arsivDosyasi');
const { modelFor } = require('./certificateResolver');
const depo = require('./faturaEvrakDeposu');

const hata = (status, message) => Object.assign(new Error(message), { status });
const bulunamadi = () => hata(404, 'KDV dosyası bulunamadı.');
const sonSurum = { createdAt: -1, _id: -1 };

async function belgeFiltresi({ sistem, tesvikId }) {
  if (!['eski', 'yeni'].includes(sistem)) throw hata(400, 'Geçersiz teşvik sistemi.');
  const tesvikModel = sistem === 'eski' ? 'Tesvik' : 'YeniTesvik';
  return aktifBelge({ tesvikModel, tesvikId });
}

async function aktifBelge({ tesvikModel, tesvikId }) {
  if (!mongoose.isObjectIdOrHexString(tesvikId)
      || !await modelFor(tesvikModel).exists({ _id: tesvikId, aktif: { $ne: false } })) {
    throw hata(404, 'Teşvik belgesi bulunamadı.');
  }
  return { tesvikModel, tesvikId };
}

function yaziFiltresi({ tesvikModel, tesvikId }) {
  return { tesvikModel, tesvikId, tur: 'yazi', silinmeTarihi: null };
}

function kategoriDogrula(kategori) {
  if (!KdvIstisna.kategoriler.includes(kategori)) throw hata(400, 'Geçersiz KDV istisna kategorisi.');
}

function dosyaOku({ originalname, buffer, mimetype }, bilgi) {
  const dosyaAdi = path.posix.basename(dosyaAdiDuzelt(originalname).replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const ext = path.extname(dosyaAdi).toLowerCase();
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > EVRAK_BOYUTU) {
    throw hata(400, 'Her dosya boş olmayan, en fazla 10 MB boyutunda bir dosya olmalıdır.');
  }
  const arsiv = !bilgi && arsivMime(dosyaAdi, buffer);
  let mimeType = arsiv;
  if (ext === '.pdf' && /^%PDF-[12]\.\d/.test(buffer.subarray(0, 8).toString('latin1'))) mimeType = 'application/pdf';
  if (!bilgi && ext === '.png' && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) mimeType = 'image/png';
  if (!bilgi && ['.jpg', '.jpeg'].includes(ext) && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) mimeType = 'image/jpeg';
  if (!mimeType || (!arsiv && ![mimeType, 'application/octet-stream'].includes(mimetype))) {
    throw hata(400, bilgi ? 'Bilgilendirme için geçerli bir PDF seçin.' : 'Yalnızca geçerli PDF, PNG, JPEG, ZIP ve RAR dosyaları yüklenebilir.');
  }
  return { dosyaAdi: dosyaAdi.slice(0, -ext.length).slice(0, 180 - ext.length) + ext, mimeType, fileSize: buffer.length, buffer };
}

async function kaydet({ belge, user, firma = false, yetkiyiDogrula, bilgi, govde = {}, dosyalar = [] }) {
  if (bilgi && (firma || user?.rol !== 'admin')) throw hata(403, 'Bilgilendirme PDF’sini yalnızca yönetici değiştirebilir.');
  const { kategori, tarih } = govde;
  kategoriDogrula(kategori);
  if (!bilgi && (typeof tarih !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(tarih)
      || !Number.isFinite(Date.parse(tarih)) || new Date(tarih).toISOString().slice(0, 10) !== tarih)) {
    throw hata(400, 'Geçerli bir yazı tarihi girin.');
  }
  if (!dosyalar.length || dosyalar.length > (bilgi ? 1 : EVRAK_SAYISI)) {
    throw hata(400, bilgi ? 'Bir bilgilendirme PDF’si seçin.' : 'Bir ile altı arasında dosya seçin.');
  }
  const ekler = dosyalar.map(d => dosyaOku(d, bilgi));
  const yuklenen = [];
  let kayitId;
  try {
    for (const { buffer, ...dosya } of ekler) {
      const konum = await depo.kaydet({ buffer, mimeType: dosya.mimeType });
      yuklenen.push({ ...dosya, depo: konum });
    }
    // Yükleme sırasında bağlantı kapatıldıysa yarım kalan ekleri temizle.
    if (yetkiyiDogrula) await yetkiyiDogrula();
    kayitId = new mongoose.Types.ObjectId();
    const kayit = await KdvIstisna.create({
      _id: kayitId,
      ...(bilgi ? { tur: 'bilgi' } : { tur: 'yazi', ...belge, tarih }),
      kategori, dosyalar: yuklenen,
      ...(firma ? { kaynak: 'firma' } : { kaynak: 'personel', olusturanKullanici: user._id })
    });
    return { _id: kayit._id };
  } catch (err) {
    // Yazma yanıtı kesildiğinde MongoDB kaydı tamamlamış olabilir. Kontrol de
    // başarısızsa dosyaları silmeden çık, erişilebilir bir ekin kaybolmasını önle.
    if (kayitId && await KdvIstisna.exists({ _id: kayitId })) return { _id: kayitId };
    const sonuc = await Promise.allSettled(yuklenen.map(d => depo.sil(d.depo)));
    if (sonuc.some(s => s.status === 'rejected')) console.warn('KDV yüklemesinden kalan dosya temizlenemedi.');
    if (err.status === 503) throw hata(503, 'KDV dosya deposuna şu anda erişilemiyor.');
    throw err;
  }
}

async function sil({ belge, yaziId, user, firma = false, yetkiyiDogrula }) {
  if (!mongoose.isObjectIdOrHexString(yaziId)) throw bulunamadi();
  if (yetkiyiDogrula) await yetkiyiDogrula();
  // Yazı ve ekleri geri alınabilsin diye depoda korunur. Aynı yazı yalnız bir kez silinebilir.
  const kayit = await KdvIstisna.findOneAndUpdate({ ...yaziFiltresi(belge), _id: yaziId }, {
    $set: {
      silinmeTarihi: new Date(),
      ...(firma ? { silenKaynak: 'firma' } : { silenKaynak: 'personel', silenKullanici: user._id })
    }
  }).select('_id');
  if (!kayit) throw bulunamadi();
  return { _id: kayit._id };
}

async function listele(belge, rol) {
  const [yazilar, ...bilgiler] = await Promise.all([
    KdvIstisna.find(yaziFiltresi(belge)).sort({ tarih: -1, _id: -1 }).lean(),
    ...KdvIstisna.kategoriler.map(kategori =>
      KdvIstisna.findOne({ tur: 'bilgi', kategori }).sort(sonSurum).lean())
  ]);
  return {
    yazilar: yazilar.map(({ _id, kategori, tarih, dosyalar }) => ({
      _id, kategori, tarih,
      dosyalar: dosyalar.map(({ _id, dosyaAdi, mimeType, fileSize }) => ({ _id, dosyaAdi, mimeType, boyut: fileSize }))
    })),
    bilgiler: bilgiler.filter(Boolean).map(({ kategori, dosyalar }) => ({ kategori, dosyaAdi: dosyalar[0].dosyaAdi })),
    yazabilir: ['admin', 'kullanici', 'firma'].includes(rol),
    bilgiYukleyebilir: rol === 'admin'
  };
}

async function oku(dosya) {
  if (!dosya?.depo) throw bulunamadi();
  try {
    return { dosyaAdi: dosya.dosyaAdi, mimeType: dosya.mimeType, buffer: await depo.oku(dosya.depo) };
  } catch (err) {
    if (err.status === 404) throw bulunamadi();
    throw hata(503, 'KDV dosya deposuna şu anda erişilemiyor.');
  }
}

async function yaziDosyasi(belge, dosyaId) {
  if (!mongoose.isObjectIdOrHexString(dosyaId)) throw bulunamadi();
  const kayit = await KdvIstisna.findOne({ ...yaziFiltresi(belge), 'dosyalar._id': dosyaId }).select('+dosyalar.depo');
  return oku(kayit?.dosyalar.id(dosyaId));
}

async function bilgilendirme(kategori) {
  kategoriDogrula(kategori);
  const kayit = await KdvIstisna.findOne({ tur: 'bilgi', kategori }).sort(sonSurum).select('+dosyalar.depo');
  return oku(kayit?.dosyalar[0]);
}

module.exports = { belgeFiltresi, aktifBelge, kaydet, sil, listele, yaziDosyasi, bilgilendirme };
