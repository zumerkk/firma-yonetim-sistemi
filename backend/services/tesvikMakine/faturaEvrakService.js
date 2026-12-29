const crypto = require('crypto');
const path = require('path');
const mongoose = require('mongoose');
const MachineProcess = require('../../models/MachineProcess');
const { EVRAK_ALANLARI, EVRAK_BOYUTU, EVRAK_SAYISI, zorunluEvraklariDogrula } = require('../../constants/faturaEvrak');
const { dosyaAdiDuzelt } = require('../../utils/dosyaAdiKodlama');
const { arsivMime } = require('../../utils/arsivDosyasi');
const mps = require('./machineProcessService');
const resolver = require('./certificateResolver');
const faturaEvrakDeposu = require('./faturaEvrakDeposu');

function hata(message, code, status) {
  return Object.assign(new Error(message), { code, status });
}

async function personelFaturaEvrakBaglami(surecId, kalemId) {
  const bulunamadi = () => hata('Fatura veya beyanname kalemi bulunamadı.', 'FATURA_YOK', 404);
  if (![surecId, kalemId].every((id) => mongoose.isObjectIdOrHexString(id))) throw bulunamadi();
  const proc = await MachineProcess.findOne({
    _id: surecId, listType: { $in: Object.keys(EVRAK_ALANLARI) }, 'faturalar._id': kalemId
  })
    .select(mps.FATURA_EVRAK_OZEL_ALANLARI);
  if (!proc) throw bulunamadi();
  const belge = await resolver.modelFor(proc.tesvikModel).findById(proc.tesvikId)
    .select('makineListeleri.yerli.rowId makineListeleri.ithal.rowId makineListeleri.yerli.silinmeTarihi makineListeleri.ithal.silinmeTarihi').lean();
  if (!resolver.findMachineRow(belge, proc.listType, proc.rowId)) throw bulunamadi();
  return { proc, kalem: proc.faturalar.id(kalemId) };
}

function xmlBaslangici(buffer) {
  const ilkBaytlar = buffer.subarray(0, 4096);
  let kodlama = 'utf-8';
  if ((ilkBaytlar[0] === 0xff && ilkBaytlar[1] === 0xfe) || (ilkBaytlar[0] === 0x3c && ilkBaytlar[1] === 0)) kodlama = 'utf-16le';
  if ((ilkBaytlar[0] === 0xfe && ilkBaytlar[1] === 0xff) || (ilkBaytlar[0] === 0 && ilkBaytlar[1] === 0x3c)) kodlama = 'utf-16be';
  const baslangic = new TextDecoder(kodlama).decode(ilkBaytlar)
    .replace(/^(?:\s|<\?[a-z_:][\w.:-]*(?:\s[\s\S]*?)?\?>|<!--[\s\S]*?-->)+/i, '');
  // İmza kontrolü: XML ayrıştırılmaz ve dış varlıklar çözümlenmez.
  return /^<[\p{L}_][\p{L}\p{N}_.:-]*(?:[\s/>])/u.test(baslangic)
    && !/^<(?:html|head|body|script)(?=[\s/>])/i.test(baslangic);
}

function faturaEvrakDosyasi(dosya, ayarlar) {
  const ad = path.posix.basename(dosyaAdiDuzelt(dosya.originalname).replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const uzanti = path.extname(ad);
  const { buffer } = dosya;
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > EVRAK_BOYUTU) {
    throw hata('Fatura eki boş olamaz ve 10 MB sınırını aşamaz.', 'FATURA_EVRAK_BOYUTU', 400);
  }
  let mimeType = ayarlar.mimeType;
  if (ayarlar.tur === 'arsiv') {
    mimeType = arsivMime(ad, buffer);
    if (!mimeType) throw hata('Geçerli bir ZIP veya RAR dosyası seçin.', 'FATURA_EVRAK_TURU', 400);
  } else {
    const mime = String(dosya.mimetype || '').toLowerCase();
    const pdf = ayarlar.uzanti === '.pdf';
    const mimeUygun = mime === mimeType || mime === 'application/octet-stream'
      || (!pdf && (mime === 'text/xml' || /^application\/[a-z0-9.+-]+\+xml$/.test(mime)));
    const imzaUygun = pdf ? /^%PDF-[12]\.\d/.test(buffer.subarray(0, 8).toString('ascii')) : xmlBaslangici(buffer);
    if (uzanti.toLowerCase() !== ayarlar.uzanti || !mimeUygun || !imzaUygun) {
      throw hata(`Geçerli bir ${pdf ? 'PDF' : 'XML'} dosyası seçin${ad ? ` (${ad})` : ''}.`, 'FATURA_EVRAK_TURU', 400);
    }
  }
  return {
    _id: new mongoose.Types.ObjectId(), tur: ayarlar.tur, mimeType,
    dosyaAdi: `${ad.slice(0, -uzanti.length).slice(0, 180 - uzanti.length)}${uzanti}`,
    fileSize: buffer.length, yuklemeTarihi: new Date(), buffer
  };
}

const dosyaOzeti = (ekler) => crypto.createHash('sha256').update(JSON.stringify(ekler.map((e) => [
  e.tur, e.dosyaAdi, crypto.createHash('sha256').update(e.buffer).digest('hex')
]).sort())).digest('hex');

function tekrarEvrakIstegi(kalem, istekId, istekOzeti) {
  const kayitli = istekId && kalem.evraklar.find((e) => e.istekId === istekId);
  if (kayitli && kayitli.istekOzeti !== istekOzeti) {
    throw hata('Bu yükleme kimliği farklı dosyalarla kullanılmış. Dosyaları yeniden seçin.', 'FATURA_EVRAK_ISTEK_CAKISMA', 409);
  }
  return Boolean(kayitli);
}

function istekIdDogrula(istekId) {
  if (istekId !== undefined && (typeof istekId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(istekId))) {
    throw hata('Geçersiz yükleme kimliği.', 'BAD_REQUEST_ID', 400);
  }
}

async function evraklarlaKaydet({ listType, mevcutEvraklar = [], dosyalar = {}, finansalKiralamaMi = false, zorunluEvrak = true, kaydet, sonucuOku, evraklariAl }) {
  const alanlar = EVRAK_ALANLARI[listType];
  if (!alanlar || Object.keys(dosyalar).some((alan) => !Object.hasOwn(alanlar, alan))) {
    throw hata('Bu liste için dosya alanları geçersiz.', 'FATURA_EVRAK_TURU', 400);
  }
  const ekler = Object.entries(alanlar).flatMap(([alan, ayar]) => (dosyalar[alan] || []).map((dosya) => faturaEvrakDosyasi(dosya, ayar)));
  if (ekler.length > EVRAK_SAYISI) throw hata('Bir seferde en fazla 6 dosya yüklenebilir.', 'FATURA_EVRAK_ADEDI', 400);
  if (zorunluEvrak) zorunluEvraklariDogrula(listType, [...mevcutEvraklar, ...ekler], { finansalKiralamaMi });
  const dosyaOzetiDegeri = dosyaOzeti(ekler);
  const evraklar = [];
  let temizle = true;
  try {
    for (const { buffer, ...ek } of ekler) {
      const depo = await faturaEvrakDeposu.kaydet({ buffer, mimeType: ek.mimeType });
      evraklar.push({ ...ek, depo });
    }
    let sonuc;
    try { sonuc = await kaydet(evraklar, dosyaOzetiDegeri); }
    catch (error) {
      let mevcut;
      try { mevcut = await sonucuOku(); } catch (_) { temizle = false; throw error; }
      if (!evraklar.length || !evraklar.every((ek) => evraklariAl(mevcut)?.some((e) => String(e._id) === String(ek._id)))) throw error;
      sonuc = mevcut;
    }
    temizle = !evraklar.every((ek) => evraklariAl(sonuc)?.some((e) => String(e._id) === String(ek._id)));
    return sonuc;
  } finally {
    if (temizle) await mps.faturaEvrakDepolariniSil(evraklar.map((e) => e.depo));
  }
}

function kayitOzeti(girdi, dosyalarOzeti) {
  const alanlar = ['tarih', 'no', 'icerik', 'tutar', 'adet', 'yevmiyeNo', 'yevmiyeTarihi', 'malBedeliTl', 'tutarParaBirimi', 'giren', 'finansalKiralamaMi'];
  const veri = Object.fromEntries(alanlar.filter((a) => Object.hasOwn(girdi, a)).map((a) => [a, girdi[a]]));
  return crypto.createHash('sha256').update(JSON.stringify([veri, dosyalarOzeti])).digest('hex');
}

async function makineKaleminiKaydet({ proc, kalemId, girdi, kim, dosyalar, duzenle = false }) {
  istekIdDogrula(girdi.istekId);
  const id = kalemId || new mongoose.Types.ObjectId(girdi.istekId
    ? crypto.createHash('sha256').update(`${proc._id}:${kim.kaynak || 'personel'}:${girdi.istekId}`).digest('hex').slice(0, 24) : undefined);
  const mevcut = mps.faturaKalemleriniOku(proc).find((k) => String(k._id) === String(id));
  if (duzenle && !mevcut) throw hata('Fatura kalemi bulunamadı.', 'FATURA_YOK', 404);
  const finansalKiralamaMi = mps.faturaFinansalKiralamasiniOku(proc.listType, girdi, mevcut);
  // Muafiyet düzenlemeyi yapan oturuma aittir. Kalemin ilk kaynağı ve istek gövdesi yetki vermez.
  const zorunluEvrak = !kim.user?._id;
  const evraklariAl = (p) => p?.faturalar?.find((k) => String(k._id) === String(id))?.evraklar;
  const sonuc = await evraklarlaKaydet({
    listType: proc.listType, mevcutEvraklar: mevcut?.evraklar, dosyalar, finansalKiralamaMi, zorunluEvrak,
    kaydet: async (evraklar, dosyaImzasi) => {
      if (!duzenle && !girdi.istekId) throw hata('Kayıt kimliği eksik. Formu yeniden açın.', 'BAD_REQUEST_ID', 400);
      const istekOzeti = kayitOzeti({ ...girdi, giren: kim.girenAdi || kim.performedByLabel || kim.user?.adSoyad || '' }, dosyaImzasi);
      const ekler = evraklar.map((e) => ({ ...e, ...(girdi.istekId && { istekId: girdi.istekId }), istekOzeti }));
      const secenekler = { ...kim, kalemId: id, evraklar: ekler, zorunluEvrak, istekOzeti, istekId: girdi.istekId };
      if (duzenle) await mps.faturaKalemiGuncelle(proc, id, girdi, secenekler);
      else await mps.faturaKalemiEkle(proc, girdi, secenekler);
      return proc;
    },
    sonucuOku: () => MachineProcess.findById(proc._id), evraklariAl
  });
  // Yanıtı kaybolan yazım yeniden okunmuş olabilir; çağıranların elindeki belge de güncel kalsın.
  if (sonuc !== proc) proc.init(sonuc.toObject());
  return { proc, kalemId: String(id) };
}

async function kalemeEvrakYukle({ baglamiYukle, ekleriKaydet, kaydiTekrarOku, istekId, dosyalar = {} }) {
  istekIdDogrula(istekId);
  let baglam = await baglamiYukle();
  const { listType } = baglam;
  const alanlar = EVRAK_ALANLARI[listType];
  if (!alanlar || Object.keys(dosyalar).some((alan) => !Object.hasOwn(alanlar, alan))) {
    throw hata('Bu makine listesi için dosya alanları geçersiz.', 'FATURA_EVRAK_TURU', 400);
  }
  const ekler = Object.entries(alanlar).flatMap(([alan, ayarlar]) =>
    (dosyalar[alan] || []).map((dosya) => faturaEvrakDosyasi(dosya, ayarlar)));
  if (!ekler.length || ekler.length > EVRAK_SAYISI) {
    throw hata(`Bir seferde 1–${EVRAK_SAYISI} dosya seçin.`, 'FATURA_EVRAK_ADEDI', 400);
  }
  const istekOzeti = istekId ? dosyaOzeti(ekler) : undefined;
  if (tekrarEvrakIstegi(baglam.kalem, istekId, istekOzeti)) return baglam;

  const evraklar = [];
  let temizle = true;
  try {
    for (const { buffer, ...ek } of ekler) {
      const depo = await faturaEvrakDeposu.kaydet({ buffer, dosyaAdi: ek.dosyaAdi, mimeType: ek.mimeType });
      evraklar.push({ ...ek, depo, ...(istekId ? { istekId, istekOzeti } : {}) });
    }
    baglam = await baglamiYukle();
    if (baglam.listType !== listType) throw hata('Kalemin listesi değişti. Sayfayı yenileyip tekrar deneyin.', 'FATURA_CAKISMA', 409);
    if (tekrarEvrakIstegi(baglam.kalem, istekId, istekOzeti)) return baglam;

    let kaydedilen;
    try {
      kaydedilen = await ekleriKaydet(baglam, evraklar);
    } catch (error) {
      // Yazımın yanıtı kaybolduysa gerçekten kaydedilen dosyaların depo kopyasına dokunma.
      const sonuc = await kaydiTekrarOku(baglam).catch(() => undefined);
      if (sonuc === undefined) temizle = false;
      const mevcut = sonuc?.kalem?.evraklar;
      if (!mevcut || !evraklar.every((ek) => mevcut.id(ek._id))) throw error;
      kaydedilen = sonuc;
    }
    if (kaydedilen) {
      temizle = false;
      return kaydedilen;
    }
    baglam = await baglamiYukle();
    if (tekrarEvrakIstegi(baglam.kalem, istekId, istekOzeti)) return baglam;
    throw hata('Fatura kalemi değişti. Sayfayı yenileyip tekrar deneyin.', 'FATURA_CAKISMA', 409);
  } finally {
    if (temizle) await mps.faturaEvrakDepolariniSil(evraklar.map((e) => e.depo));
  }
}

function evrakYukle({ baglamiYukle, kalemId, kaynak, istekId, dosyalar }) {
  const guncelBaglam = (baglam, proc) => proc && { ...baglam, proc, kalem: proc.faturalar.id(kalemId) };
  return kalemeEvrakYukle({
    baglamiYukle: async () => {
      const baglam = await baglamiYukle();
      return { ...baglam, listType: baglam.proc.listType };
    },
    ekleriKaydet: async (baglam, evraklar) => {
      const proc = baglam.proc;
      return guncelBaglam(baglam, await mps.faturaEvraklariniEkle({
        surecId: proc._id, tesvikModel: proc.tesvikModel, tesvikId: proc.tesvikId, rowId: proc.rowId,
        listType: proc.listType, kalemId, kaynak, evraklar, istekId
      }));
    },
    kaydiTekrarOku: async (baglam) => guncelBaglam(baglam, await MachineProcess.findById(baglam.proc._id)),
    istekId, dosyalar
  });
}

module.exports = { evrakYukle, kalemeEvrakYukle, evraklarlaKaydet, makineKaleminiKaydet, personelFaturaEvrakBaglami, istekIdDogrula };
