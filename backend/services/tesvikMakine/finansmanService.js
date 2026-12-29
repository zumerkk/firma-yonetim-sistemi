const { createHash } = require('node:crypto');
const path = require('node:path');
const mongoose = require('mongoose');
const AdmZip = require('adm-zip');
const FinansmanKalemi = require('../../models/FinansmanKalemi');
const CurrencyCode = require('../../models/CurrencyCode');
const { belgeFiltresi } = require('./harcamaService');
const depo = require('./faturaEvrakDeposu');
const { istekIdDogrula } = require('./faturaEvrakService');
const { dosyaAdiDuzelt } = require('../../utils/dosyaAdiKodlama');
const { arsivMime } = require('../../utils/arsivDosyasi');

const ALANLAR = ['krediTuru', 'bankaAdi', 'kullanimTarihi', 'kullanimMiktariTl', 'dovizCinsi', 'dovizTutari', 'krediKaynagi'];
const OZEL_ALANLAR = '+evraklar.depo +evraklar.istekId +evraklar.istekOzeti +istekOzeti +silinmeTarihi';
const hata = (status, message) => Object.assign(new Error(message), { status });
const yok = () => hata(404, 'Finansman kaydı bulunamadı.');
const ozet = (veri) => createHash('sha256').update(JSON.stringify(veri)).digest('hex');
const kurKodlari = new Set(Intl.supportedValuesOf('currency'));
kurKodlari.add('TRY');

function kalemFiltresi(belge, kalemId) {
  if (!mongoose.isObjectIdOrHexString(kalemId)) throw yok();
  return { ...belge, _id: kalemId, silinmeTarihi: null };
}
function metin(deger, etiket, uzunluk) {
  if (typeof deger !== 'string' || !deger.trim() || deger.trim().length > uzunluk) {
    throw hata(400, `${etiket} girin (en fazla ${uzunluk} karakter).`);
  }
  return deger.trim();
}
function pozitifTutar(deger, etiket) {
  if (!['number', 'string'].includes(typeof deger) || !/^\d{1,13}(?:\.\d{1,2})?$/.test(String(deger).trim()) || Number(deger) <= 0) {
    throw hata(400, `${etiket} alanını sıfırdan büyük ve en fazla iki ondalık hane ile girin.`);
  }
  return Number(deger);
}
function tutarlariOku(veri = {}) {
  const kod = typeof veri.dovizCinsi === 'string' ? veri.dovizCinsi.trim().toUpperCase() : '';
  const dovizCinsi = kod && kod !== 'TRY' ? kod : null;
  const pozitif = (deger) => typeof deger === 'number' && Number.isFinite(deger) && deger > 0;
  const kullanimMiktariTl = pozitif(veri.kullanimMiktariTl) ? veri.kullanimMiktariTl
    : kod === 'TRY' && pozitif(veri.kullanimMiktari) ? veri.kullanimMiktari : null;
  const dovizTutari = dovizCinsi ? (pozitif(veri.dovizTutari) ? veri.dovizTutari
    : !pozitif(veri.kullanimMiktariTl) && pozitif(veri.kullanimMiktari) ? veri.kullanimMiktari : null) : null;
  return { kullanimMiktariTl, dovizCinsi, dovizTutari, tlEksik: kullanimMiktariTl === null };
}
function veriOku(girdi, onceki = {}) {
  if (Object.hasOwn(girdi, 'kullanimMiktari')) {
    throw hata(400, 'Finansman formu güncellendi. Sayfayı yenileyip Kullanım Miktarı TL alanını doldurun.');
  }
  const al = (alan) => Object.hasOwn(girdi, alan) ? girdi[alan] : onceki[alan];
  const krediTuru = al('krediTuru');
  if (!['kredi', 'finansalKiralama'].includes(krediTuru)) throw hata(400, 'Kredi veya Finansal Kiralama seçin.');
  const krediKaynagi = al('krediKaynagi');
  if (!['ic', 'dis'].includes(krediKaynagi)) throw hata(400, 'İç Kredi veya Dış Kredi seçin.');
  const bankaAdi = metin(al('bankaAdi'), 'Banka adı', 200);
  const rawTarih = al('kullanimTarihi');
  const gun = rawTarih instanceof Date ? rawTarih.toISOString().slice(0, 10) : rawTarih;
  if (typeof gun !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(gun)) throw hata(400, 'Geçerli bir kullanım tarihi girin.');
  const kullanimTarihi = new Date(gun);
  if (!Number.isFinite(kullanimTarihi.getTime()) || kullanimTarihi.toISOString().slice(0, 10) !== gun) throw hata(400, 'Kullanım tarihi geçersiz.');
  const oncekiTutarlar = tutarlariOku(onceki);
  const kullanimMiktariTl = pozitifTutar(Object.hasOwn(girdi, 'kullanimMiktariTl')
    ? girdi.kullanimMiktariTl : oncekiTutarlar.kullanimMiktariTl, 'Kullanım Miktarı TL');
  const rawDoviz = Object.hasOwn(girdi, 'dovizCinsi') ? girdi.dovizCinsi : oncekiTutarlar.dovizCinsi;
  if (rawDoviz != null && typeof rawDoviz !== 'string') throw hata(400, 'Geçerli bir döviz cinsi seçin.');
  const kod = (rawDoviz || '').trim().toUpperCase();
  const dovizCinsi = kod && kod !== 'TRY' ? kod : null;
  if (dovizCinsi && !kurKodlari.has(dovizCinsi)) throw hata(400, 'Geçerli bir döviz cinsi seçin.');
  let dovizTutari = null;
  if (dovizCinsi) {
    if (dovizCinsi !== oncekiTutarlar.dovizCinsi && !Object.hasOwn(girdi, 'dovizTutari')) {
      throw hata(400, 'Döviz cinsi seçildiğinde Döviz Tutarı alanını doldurun.');
    }
    dovizTutari = pozitifTutar(Object.hasOwn(girdi, 'dovizTutari') ? girdi.dovizTutari : oncekiTutarlar.dovizTutari, 'Döviz Tutarı');
  }
  return { krediTuru, bankaAdi, kullanimTarihi, kullanimMiktariTl, dovizCinsi, dovizTutari, krediKaynagi };
}
async function dovizler() {
  const sabit = [{ kod: 'USD', aciklama: 'ABD Doları' }, { kod: 'EUR', aciklama: 'Euro' }, { kod: 'GBP', aciklama: 'İngiliz Sterlini' }, { kod: 'CHF', aciklama: 'İsviçre Frangı' }, { kod: 'JPY', aciklama: 'Japon Yeni' }];
  const kayitlar = await CurrencyCode.find({}).select('kod aciklama').sort({ kod: 1 }).lean();
  const liste = new Map(sabit.map((k) => [k.kod, k]));
  for (const kayit of kayitlar) if (kayit.kod !== 'TRY' && kurKodlari.has(kayit.kod)) liste.set(kayit.kod, { kod: kayit.kod, aciklama: kayit.aciklama });
  return [...liste.values()];
}
function gorunum(kalem, firma = false) {
  const veri = kalem.toJSON ? kalem.toJSON() : kalem;
  const sonuc = Object.fromEntries(['_id', ...ALANLAR, 'kaynak', 'createdAt', 'updatedAt'].map((alan) => [alan, veri[alan]]));
  Object.assign(sonuc, tutarlariOku(veri));
  sonuc.girenAdi = firma && veri.kaynak !== 'firma' ? '' : veri.girenAdi || '';
  sonuc.evraklar = (veri.evraklar || []).map((e) => Object.fromEntries(['_id', 'dosyaAdi', 'mimeType', 'fileSize', 'yuklemeTarihi'].map((alan) => [alan, e[alan]])));
  if (firma) Object.assign(sonuc, { duzenlenebilir: true, silinebilir: true });
  return sonuc;
}
async function listele(belge, firma = false) {
  const [kalemler, kodlar] = await Promise.all([
    FinansmanKalemi.find({ ...belge, silinmeTarihi: null }).sort({ createdAt: 1, _id: 1 }), dovizler()
  ]);
  return { kalemler: kalemler.map((k) => gorunum(k, firma)), dovizler: kodlar };
}
function dosyayiOku(dosya) {
  const dosyaAdi = path.posix.basename(dosyaAdiDuzelt(dosya.originalname || '').replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const ext = path.extname(dosyaAdi).toLowerCase();
  const tipler = { '.pdf': 'application/pdf', '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const { buffer } = dosya;
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 10 * 1024 * 1024) throw hata(400, 'Her itfa planı boş olmayan ve en fazla 10 MB boyutunda bir dosya olmalıdır.');
  const arsiv = arsivMime(dosyaAdi, buffer);
  const mimeType = arsiv || tipler[ext];
  const mime = String(dosya.mimetype || '').toLowerCase();
  let imza = false;
  if (ext === '.pdf') imza = /^%PDF-[12]\.\d/.test(buffer.subarray(0, 8).toString('ascii'));
  if (ext === '.xls') imza = buffer.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'));
  if (ext === '.xlsx' && buffer.subarray(0, 4).equals(Buffer.from('504b0304', 'hex'))) {
    try {
      const entries = new AdmZip(buffer).getEntries();
      const adlar = new Set(entries.map((e) => e.entryName));
      imza = entries.length <= 10000 && entries.reduce((n, e) => n + e.header.size, 0) <= 100 * 1024 * 1024
        && adlar.has('[Content_Types].xml') && adlar.has('xl/workbook.xml');
    } catch (_) { /* Geçersiz ZIP/Excel dosyası reddedilir. */ }
  }
  if (!arsiv && (!mimeType || !imza || ![mimeType, 'application/octet-stream'].includes(mime))) throw hata(400, `Geçerli bir PDF, Excel (.xlsx, .xls), ZIP veya RAR itfa planı seçin${dosyaAdi ? ` (${dosyaAdi})` : ''}.`);
  return { _id: new mongoose.Types.ObjectId(), dosyaAdi: dosyaAdi.slice(0, -ext.length).slice(0, 180 - ext.length) + ext,
    mimeType, fileSize: buffer.length, yuklemeTarihi: new Date(), buffer };
}
async function temizle(ekler) {
  const sonuclar = await Promise.allSettled(ekler.map((e) => depo.sil(e.depo)));
  return ekler.filter((_e, i) => sonuclar[i].status === 'rejected');
}
async function kaydet({ belge, kalemId, govde = {}, dosyalar = [], user, yetkiyiDogrula, firma = false }) {
  istekIdDogrula(govde.istekId);
  if (!kalemId && !govde.istekId) throw hata(400, 'Kayıt kimliği eksik. Formu yeniden açın.');
  const kimlik = kalemId ? kalemFiltresi(belge, kalemId) : { ...belge,
    _id: new mongoose.Types.ObjectId(ozet([belge.tesvikModel, String(belge.tesvikId), firma ? 'firma' : String(user._id), govde.istekId]).slice(0, 24)) };
  const { silinmeTarihi: _silinme, ...tumKimlik } = kimlik;
  const mevcut = await FinansmanKalemi.findOne(tumKimlik).select(OZEL_ALANLAR);
  if (kalemId && (!mevcut || mevcut.silinmeTarihi)) throw yok();
  if (!kalemId && mevcut?.silinmeTarihi) throw hata(409, 'Bu finansman kaydı silinmiş. Yeni kayıt formunu açın.');
  const veri = veriOku(govde, kalemId ? mevcut : {});
  let girenAdi = user ? (user.adSoyad || '').slice(0, 120) : '';
  if (firma && !kalemId) girenAdi = metin(govde.giren, 'Adınız', 120);
  if (firma && kalemId) {
    if (govde.giren !== undefined && (typeof govde.giren !== 'string' || govde.giren.trim().length > 120)) throw hata(400, 'Adınız en fazla 120 karakter olabilir.');
    girenAdi = (govde.giren || '').trim();
  }
  if (dosyalar.length > 6) throw hata(400, 'Bir seferde en fazla 6 itfa planı yüklenebilir.');
  const ekler = dosyalar.map(dosyayiOku);
  if (!(mevcut?.evraklar.length || ekler.length)) throw hata(400, 'İtfa planı yüklenmemiştir. En az bir PDF, Excel, ZIP veya RAR dosyası yükleyin.');
  const istekOzeti = ozet([veri, firma ? girenAdi : '', ekler.map((e) => [e.dosyaAdi, e.mimeType, createHash('sha256').update(e.buffer).digest('hex')])]);
  if (!kalemId && mevcut) {
    if (mevcut.istekOzeti !== istekOzeti) throw hata(409, 'Bu kayıt kimliği farklı finansman bilgileri için kullanılmış.');
    if (yetkiyiDogrula) await yetkiyiDogrula();
    return gorunum(mevcut, firma);
  }
  const onceki = kalemId && ekler.length && govde.istekId && mevcut.evraklar.find((e) => e.istekId === govde.istekId);
  if (onceki) {
    if (onceki.istekOzeti !== istekOzeti) throw hata(409, 'Bu yükleme kimliği farklı bilgiler için kullanılmış.');
    if (yetkiyiDogrula) await yetkiyiDogrula();
    return gorunum(mevcut, firma);
  }
  const yuklenen = [];
  let temizlenebilir = true;
  try {
    for (const { buffer, ...ek } of ekler) yuklenen.push({ ...ek, depo: await depo.kaydet({ buffer, mimeType: ek.mimeType }),
      ...(govde.istekId && { istekId: govde.istekId }), istekOzeti });
    if (yetkiyiDogrula) await yetkiyiDogrula();
    let sonuc;
    try {
      if (kalemId) {
        sonuc = await FinansmanKalemi.findOneAndUpdate({ ...kimlik, __v: mevcut.__v }, {
          $set: { ...veri, ...(user && { sonGuncelleyen: user._id }), ...(firma && { sonFirmaDuzenlemesi: { ad: girenAdi, tarih: new Date() } }) },
          ...(yuklenen.length && { $push: { evraklar: { $each: yuklenen } } }), $inc: { __v: 1 }
        }, { new: true, runValidators: true }).select(OZEL_ALANLAR);
        if (!sonuc) throw hata(409, 'Finansman kaydı değişti. Sayfayı yenileyip tekrar deneyin.');
      } else sonuc = await FinansmanKalemi.create({ ...kimlik, ...veri, kaynak: firma ? 'firma' : 'personel', girenAdi,
        ...(user && { olusturanKullanici: user._id }), istekId: govde.istekId, istekOzeti, evraklar: yuklenen });
    } catch (error) {
      let kayit;
      try { kayit = await FinansmanKalemi.findById(kimlik._id).select(OZEL_ALANLAR); }
      catch (_) { temizlenebilir = false; throw error; }
      const ayniYukleme = yuklenen.length && yuklenen.every((e) => kayit?.evraklar.some((k) => String(k._id) === String(e._id)));
      if (kayit && !kayit.silinmeTarihi && (ayniYukleme || (!kalemId && kayit.istekOzeti === istekOzeti))) sonuc = kayit;
      else throw error;
    }
    temizlenebilir = !yuklenen.every((e) => sonuc.evraklar.some((k) => String(k._id) === String(e._id)));
    if (yetkiyiDogrula) await yetkiyiDogrula();
    return gorunum(sonuc, firma);
  } finally { if (temizlenebilir && yuklenen.length) await temizle(yuklenen); }
}
async function sil(belge, kalemId, { yetkiyiDogrula } = {}) {
  const { silinmeTarihi, ...filtre } = kalemFiltresi(belge, kalemId);
  if (yetkiyiDogrula) await yetkiyiDogrula();
  const kayit = await FinansmanKalemi.findOneAndUpdate(filtre, { $set: { silinmeTarihi: new Date() }, $inc: { __v: 1 } }, { new: true }).select('+evraklar.depo');
  if (!kayit) throw yok();
  const kalan = await temizle(kayit.evraklar);
  await FinansmanKalemi.updateOne({ ...filtre, silinmeTarihi: { $ne: null } }, { $set: { evraklar: kalan } });
  if (yetkiyiDogrula) await yetkiyiDogrula();
  return { _id: kayit._id };
}
async function evrakIndir(belge, kalemId, evrakId, { yetkiyiDogrula } = {}) {
  if (!mongoose.isObjectIdOrHexString(evrakId)) throw hata(404, 'İtfa planı bulunamadı.');
  const kayit = await FinansmanKalemi.findOne({ ...kalemFiltresi(belge, kalemId), 'evraklar._id': evrakId }).select('+evraklar.depo');
  const evrak = kayit?.evraklar.id(evrakId);
  if (!evrak) throw hata(404, 'İtfa planı bulunamadı.');
  if (yetkiyiDogrula) await yetkiyiDogrula();
  const buffer = await depo.oku(evrak.depo);
  if (yetkiyiDogrula) await yetkiyiDogrula();
  return { evrak, buffer };
}
module.exports = { belgeFiltresi, kalemFiltresi, listele, kaydet, sil, evrakIndir, gorunum, veriOku, dosyayiOku, tutarlariOku };
