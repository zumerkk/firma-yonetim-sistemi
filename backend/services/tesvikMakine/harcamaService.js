const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const HarcamaKalemi = require('../../models/HarcamaKalemi');
const { harcamaTuru } = require('../../constants/harcama');
const { yevmiyeKaydiniOku } = require('../../utils/yevmiyeKaydi');
const { kalemeEvrakYukle, evraklarlaKaydet, istekIdDogrula } = require('./faturaEvrakService');
const { zorunluEvraklariDogrula } = require('../../constants/faturaEvrak');
const { faturaEvrakDepolariniSil } = require('./machineProcessService');
const evrakDeposu = require('./faturaEvrakDeposu');
const resolver = require('./certificateResolver');

const hata = (status, message) => Object.assign(new Error(message), { status });
const kalemYok = () => hata(404, 'Harcama kalemi bulunamadı.');
const evrakYok = () => hata(404, 'Harcama evrakı bulunamadı.');
const OZEL_EVRAK_ALANLARI = '+evraklar.depo +evraklar.istekId +evraklar.istekOzeti';
const KALEM_ALANLARI = ['kategori', 'altKategori', 'tarih', 'no', 'icerik', 'tutar', 'adet', 'yevmiyeNo', 'yevmiyeTarihi'];

async function belgeFiltresi({ tesvikModel, tesvikId }) {
  if (!['Tesvik', 'YeniTesvik'].includes(tesvikModel)) throw hata(400, 'Geçersiz teşvik belge türü.');
  if (!mongoose.isObjectIdOrHexString(tesvikId) || !await resolver.modelFor(tesvikModel).exists({ _id: tesvikId })) {
    throw hata(404, 'Teşvik belgesi bulunamadı.');
  }
  return { tesvikModel, tesvikId };
}

function kalemFiltresi(belge, kalemId) {
  if (!mongoose.isObjectIdOrHexString(kalemId)) throw kalemYok();
  return { ...belge, _id: kalemId, silinmeTarihi: null };
}

function metin(deger, etiket, uzunluk) {
  if (typeof deger !== 'string' || deger.trim().length > uzunluk) {
    throw hata(400, `${etiket} en fazla ${uzunluk} karakter olabilir.`);
  }
  return deger.trim();
}

function tarihOku(deger) {
  const iso = deger instanceof Date ? deger.toISOString().slice(0, 10) : deger;
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw hata(400, 'Fatura tarihini girin.');
  const tarih = new Date(iso);
  if (!Number.isFinite(tarih.getTime()) || tarih.toISOString().slice(0, 10) !== iso) throw hata(400, 'Fatura tarihi geçersiz.');
  return tarih;
}

function sayiOku(deger, desen, mesaj) {
  if (!['number', 'string'].includes(typeof deger) || !desen.test(String(deger).trim())) throw hata(400, mesaj);
  const sayi = Number(deger);
  if (!Number.isFinite(sayi)) throw hata(400, mesaj);
  return sayi;
}

function kalemVerisi(govde, mevcut = {}) {
  const alan = (ad) => Object.hasOwn(govde, ad) ? govde[ad] : mevcut[ad];
  const kategori = alan('kategori');
  const altKategori = alan('altKategori');
  const turKorunuyor = mevcut.kategori === kategori && mevcut.altKategori === altKategori;
  if (typeof kategori !== 'string' || !harcamaTuru(kategori, altKategori, turKorunuyor)) {
    throw hata(400, 'Bu harcama grubu için bir gider türü seçin.');
  }
  const tarih = tarihOku(alan('tarih'));
  const no = metin(alan('no') ?? '', 'Fatura numarası', 100);
  if (!no) throw hata(400, 'Fatura numarasını girin.');
  const icerik = metin(alan('icerik') ?? '', 'Kalem içeriği', 500);
  const tutarHatasi = 'TL tutarını sıfırdan büyük ve en fazla iki ondalık hane ile girin.';
  const tutar = sayiOku(alan('tutar'), /^\d{1,13}(?:\.\d{1,2})?$/, tutarHatasi);
  if (tutar <= 0) throw hata(400, tutarHatasi);
  const adet = sayiOku(alan('adet') ?? 0, /^\d{1,13}(?:\.\d+)?$/, 'Adet sıfır veya pozitif bir sayı olmalıdır.');
  return { kategori, altKategori, tarih, no, icerik, tutar, adet, ...yevmiyeKaydiniOku(govde) };
}

function listele(belge) {
  return HarcamaKalemi.find({ ...belge, silinmeTarihi: null }).sort({ createdAt: 1, _id: 1 });
}

async function kalemiKaydet(belge, veri, { kaynak, girenAdi, kullaniciId, istekId, yetkiyiDogrula, evraklar = [], dosyaImzasi, kalemId }) {
  istekIdDogrula(istekId);
  const { yevmiyeNo, yevmiyeTarihi, ...digerAlanlar } = veri;
  // Boş yevmiye alanları daha eski istemcilerden gelen tekrarların özetini değiştirmez.
  const kayit = { ...digerAlanlar, ...(yevmiyeNo && { yevmiyeNo }), ...(yevmiyeTarihi && { yevmiyeTarihi }) };
  const yeniKalem = { ...belge, ...kayit, ...(kalemId && { _id: kalemId }), kaynak, girenAdi, olusturanKullanici: kullaniciId, evraklar };
  if (istekId) await HarcamaKalemi.init();
  if (yetkiyiDogrula) await yetkiyiDogrula();
  if (!istekId) return HarcamaKalemi.create(yeniKalem);

  const ozeteAlinan = kaynak === 'firma' ? { ...kayit, girenAdi } : kayit;
  const istekOzeti = createHash('sha256').update(JSON.stringify(dosyaImzasi ? [ozeteAlinan, dosyaImzasi] : ozeteAlinan)).digest('hex');
  const filtre = { ...belge, olusturanKullanici: kullaniciId ?? null, istekId, silinmeTarihi: null };
  try {
    return await HarcamaKalemi.create({ ...yeniKalem, istekId, istekOzeti });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const mevcut = await HarcamaKalemi.findOne(filtre).select('+istekOzeti');
    if (!mevcut || mevcut.istekOzeti !== istekOzeti) throw hata(409, 'Bu kayıt kimliği farklı bir harcama için kullanılmış.');
    return mevcut;
  }
}

function ekle(belge, govde, user, ekler = {}) {
  return kalemiKaydet(belge, kalemVerisi(govde), {
    kaynak: 'personel', girenAdi: (user.adSoyad || '').slice(0, 120), kullaniciId: user._id, istekId: govde.istekId, ...ekler
  });
}

function firmaKalemiEkle(belge, govde, yetkiyiDogrula, ekler = {}) {
  const girenAdi = metin(govde.giren ?? '', 'Adınız', 120);
  if (!girenAdi) throw hata(400, 'Adınızı yazın.');
  const veri = kalemVerisi(govde);
  if (veri.tarih > new Date(Date.now() + 864e5)) throw hata(400, 'Fatura tarihi ileri bir tarih olamaz.');
  return kalemiKaydet(belge, veri, { kaynak: 'firma', girenAdi, istekId: govde.istekId, yetkiyiDogrula, ...ekler });
}

async function guncelle(filtre, govde, user, { yetkiyiDogrula, duzenleyenAdi, evraklar = [], zorunluEvrak, istekOzeti } = {}) {
  if (!evraklar.length && !KALEM_ALANLARI.some((ad) => Object.hasOwn(govde, ad))) throw hata(400, 'Güncellenecek bir kalem bilgisi girin.');
  const mevcut = await HarcamaKalemi.findOne({ ...filtre, silinmeTarihi: null }).select([...KALEM_ALANLARI, '__v', 'evraklar'].join(' ')).schemaLevelProjections(false);
  if (!mevcut) throw kalemYok();
  const onceki = govde.istekId && mevcut.evraklar.find((e) => e.istekId === govde.istekId);
  if (onceki) {
    if (onceki.istekOzeti !== istekOzeti) throw hata(409, 'Bu yükleme kimliği farklı bilgilerle kullanılmış.');
    if (yetkiyiDogrula) await yetkiyiDogrula();
    return HarcamaKalemi.findOne(filtre);
  }
  if (zorunluEvrak) zorunluEvraklariDogrula('local', [...mevcut.evraklar, ...evraklar]);
  const veri = kalemVerisi(govde, mevcut);
  if (yetkiyiDogrula && Object.hasOwn(govde, 'tarih') && veri.tarih > new Date(Date.now() + 864e5)) {
    throw hata(400, 'Fatura tarihi ileri bir tarih olamaz.');
  }
  if (yetkiyiDogrula) await yetkiyiDogrula();
  const kalem = await HarcamaKalemi.findOneAndUpdate({ ...filtre, __v: mevcut.__v }, {
    $set: {
      ...veri,
      ...(user && { sonGuncelleyen: user._id }),
      ...(duzenleyenAdi !== undefined && { sonFirmaDuzenlemesi: { ad: duzenleyenAdi, tarih: new Date() } })
    },
    ...(evraklar.length && { $push: { evraklar: { $each: evraklar } } }),
    $inc: { __v: 1 }
  }, { new: true, runValidators: true });
  if (!kalem) throw hata(409, 'Harcama kalemi değişti. Sayfayı yenileyip tekrar deneyin.');
  return kalem;
}

async function sil(filtre, { yetkiyiDogrula } = {}) {
  const { silinmeTarihi, ...kimlik } = filtre;
  if (yetkiyiDogrula) await yetkiyiDogrula();
  const kalem = await HarcamaKalemi.findOneAndUpdate(kimlik, { $set: { silinmeTarihi: new Date() }, $inc: { __v: 1 } }, { new: true }).select('+evraklar.depo');
  if (!kalem) throw kalemYok();
  const kalanlar = await faturaEvrakDepolariniSil(kalem.evraklar.map((e) => e.depo).filter(Boolean));
  const kalanEvraklar = kalem.evraklar.filter((e) => kalanlar.some((d) => d.dosyaYolu === e.depo?.dosyaYolu));
  await HarcamaKalemi.updateOne({ _id: kalem._id }, { $set: { evraklar: kalanEvraklar } });
  return { _id: kalem._id };
}

async function evrakliKaydet({ belge, govde, user, filtre, yetkiyiDogrula, duzenleyenAdi, dosyalar = {} }) {
  istekIdDogrula(govde.istekId);
  const id = filtre?._id || new mongoose.Types.ObjectId();
  const mevcut = filtre ? await HarcamaKalemi.findOne(filtre) : null;
  if (filtre && !mevcut) throw kalemYok();
  const sonucFiltre = filtre || { ...belge, olusturanKullanici: user?._id ?? null, istekId: govde.istekId, silinmeTarihi: null };
  const zorunluEvrak = !user?._id;
  return evraklarlaKaydet({
    listType: 'local', mevcutEvraklar: mevcut?.evraklar, dosyalar, zorunluEvrak,
    kaydet: (evraklar, dosyaImzasi) => {
      if (!filtre && !govde.istekId) throw hata(400, 'Kayıt kimliği eksik. Formu yeniden açın.');
      const istekOzeti = createHash('sha256').update(JSON.stringify([Object.fromEntries(KALEM_ALANLARI.filter((a) => Object.hasOwn(govde, a)).map((a) => [a, govde[a]])), dosyaImzasi])).digest('hex');
      const ekler = evraklar.map((e) => ({ ...e, ...(govde.istekId && { istekId: govde.istekId }), istekOzeti }));
      const secenekler = { yetkiyiDogrula, duzenleyenAdi, evraklar: ekler, dosyaImzasi, kalemId: id, zorunluEvrak, istekOzeti };
      if (filtre) return guncelle(filtre, govde, user, secenekler);
      if (user) return ekle(belge, govde, user, secenekler);
      return firmaKalemiEkle(belge, govde, yetkiyiDogrula, secenekler);
    },
    sonucuOku: () => HarcamaKalemi.findOne(sonucFiltre), evraklariAl: (kalem) => kalem?.evraklar
  });
}

async function evrakBaglami(filtre) {
  const kalem = await HarcamaKalemi.findOne({ ...filtre, silinmeTarihi: null }).select(OZEL_EVRAK_ALANLARI);
  if (!kalem) throw kalemYok();
  return { listType: 'local', kalem };
}

async function evrakYukle(filtre, { istekId, dosyalar, user, yetkiyiDogrula }) {
  const ekleriKaydet = async (_baglam, evraklar) => {
    const kalem = await HarcamaKalemi.findOneAndUpdate({
      ...filtre, ...(istekId ? { 'evraklar.istekId': { $ne: istekId } } : {})
    }, {
      $push: { evraklar: { $each: evraklar } },
      ...(user && { $set: { sonGuncelleyen: user._id } })
    }, { new: true, runValidators: true });
    return kalem && { listType: 'local', kalem };
  };
  const kaydiTekrarOku = async () => {
    const kalem = await HarcamaKalemi.findOne(filtre);
    return kalem && { listType: 'local', kalem };
  };
  const baglamiYukle = async () => {
    if (yetkiyiDogrula) await yetkiyiDogrula();
    return evrakBaglami(filtre);
  };
  const { kalem } = await kalemeEvrakYukle({ baglamiYukle, ekleriKaydet, kaydiTekrarOku, istekId, dosyalar });
  return kalem;
}

async function evrakIndir(filtre, evrakId) {
  if (!mongoose.isObjectIdOrHexString(evrakId)) throw evrakYok();
  const kalem = await HarcamaKalemi.findOne({ ...filtre, 'evraklar._id': evrakId }).select('+evraklar.depo');
  const evrak = kalem?.evraklar.id(evrakId);
  if (!evrak?.depo) throw evrakYok();
  return { evrak, buffer: await evrakDeposu.oku(evrak.depo) };
}

module.exports = { belgeFiltresi, kalemFiltresi, listele, ekle, firmaKalemiEkle, evrakliKaydet, guncelle, sil, evrakBaglami, evrakYukle, evrakIndir };
