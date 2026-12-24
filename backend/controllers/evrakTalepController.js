const svc = require('../services/islemEvrak/evrakTalepService');
const IslemTalebi = require('../models/IslemTalebi');
const IslemTuru = require('../models/IslemTuru');
const legacy = require('./islemEvrakController');
const ortak = require('../services/islemEvrak/islemEvrakService');
const storage = require('../services/tesvikMakine/storageService');
const dashboard = require('../services/islemEvrak/evrakTalepDashboard');
const crypto = require('node:crypto');
const { evrakTalepIslemKosulu, evrakTalepOzeti } = require('../utils/evrakTalepDurumu');

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((error) => {
  const cakisma = ['DocumentNotFoundError', 'VersionError'].includes(error.name);
  const status = error.status || (cakisma ? 409 : ['ValidationError', 'CastError'].includes(error.name) ? 400 : 500);
  if (status >= 500) console.error('Evrak Talep:', error.message);
  if (!res.headersSent) res.status(status).json({ success: false, message: cakisma ? 'Talep değişti. Sayfayı yenileyin.' : status >= 500 ? 'İşlem tamamlanamadı. Lütfen tekrar deneyin.' : error.message,
    ...(status === 400 && error.eksikEvraklar && { eksikEvraklar: error.eksikEvraklar }) });
});
const cevap = (res, data, status = 200) => res.status(status).json({ success: true, data });

exports.metinListe = wrap(async (_req, res) => cevap(res, await svc.EvrakTalepMetni.find({ aktif: true }).sort({ ad: 1 })));
exports.metinKaydet = wrap(async (req, res) => {
  const govde = { ad: svc.yazi(req.body?.ad, 'Metin adı', 200), metin: svc.metinOku(req.body?.metin) };
  const kayit = req.params.id
    ? await svc.EvrakTalepMetni.findOneAndUpdate({ _id: req.params.id, aktif: true }, { $set: govde }, { new: true, runValidators: true })
    : await svc.EvrakTalepMetni.create({ ...govde, olusturanKullanici: req.user?._id });
  if (!kayit) throw svc.hata(404, 'Metin bulunamadı.');
  cevap(res, kayit);
});
exports.metinSil = wrap(async (req, res) => {
  if (!await svc.EvrakTalepMetni.findOneAndUpdate({ _id: req.params.id }, { $set: { aktif: false } })) throw svc.hata(404, 'Metin bulunamadı.');
  cevap(res, { silindi: true });
});
exports.listeKaydet = wrap(async (req, res) => {
  let oncekiler = [];
  if (req.params.id) {
    const mevcut = await IslemTuru.findById(req.params.id).lean();
    if (!mevcut) throw svc.hata(404, 'Evrak listesi bulunamadı.');
    // Evrak listesi düzenlenirken eski işlem türünün maili/soruları/varyantları silinmez.
    req.body = { ...mevcut, ...req.body };
    oncekiler = [...(mevcut.istenenEvraklar || []), ...(mevcut.varyantlar || []).flatMap((v) => v.istenenEvraklar || [])];
  }
  await svc.ornekleriDogrula([...(req.body.istenenEvraklar || []), ...(req.body.varyantlar || []).flatMap((v) => v.istenenEvraklar || [])], oncekiler);
  return legacy.turKaydet(req, res);
});
exports.ornekYukle = wrap(async (req, res) => {
  const file = req.uploadedFiles?.[0];
  if (!file) throw svc.hata(400, 'Bir örnek dosya seçin.');
  const ornek = await ortak.sablonDosyaKaydet(req.body?.turAd || 'Evrak Talep', file);
  await svc.EvrakTalepOrnegi.updateOne({ ozet: svc.ornekOzeti(ornek) }, { $setOnInsert: { yukleyen: req.user?._id } }, { upsert: true });
  cevap(res, ornek);
});
exports.dosyaVerisi = wrap(async (req, res) => cevap(res, await svc.dosyaVerisi(req.params.id)));
exports.talepOlustur = wrap(async (req, res) => cevap(res, await svc.talepOlustur(req.params.id, req.body || {}, req.user), 201));
exports.talepGuncelle = wrap(async (req, res) => cevap(res, await svc.talepGuncelle(req.params.id, req.body || {}, req.user)));
exports.yayinla = wrap(async (req, res) => cevap(res, await svc.yayinla(req.params.id)));
exports.talepSil = wrap(async (req, res) => cevap(res, await svc.talepKaldir(req.params.id, req.user)));
exports.pasifGuncelle = wrap(async (req, res) => cevap(res, await svc.pasifGuncelle(req.params.id, req.body?.pasif, req.user)));
exports.linkUret = wrap(async (req, res) => cevap(res, await svc.linkUret(req.params.id, req.body?.yenile === true)));
exports.linkKapat = wrap(async (req, res) => cevap(res, await svc.linkKapat(req.params.id)));
exports.erisimler = wrap(async (req, res) => cevap(res, await svc.erisimler(req.query.limit)));
exports.dashboard = wrap(async (req, res) => cevap(res, await dashboard.dashboard(req.user._id, req.query)));
exports.dashboardGizle = wrap(async (req, res) => cevap(res, await dashboard.gizle(req.user._id, req.params.kaynak, req.params.id, req.body?.gizli)));
exports.publicListe = wrap(async (req, res) => cevap(res, await svc.publicListe(req.params.token, { ip: req.ip })));
exports.publicGonder = wrap(async (req, res) => cevap(res, await svc.publicGonder(req.params.token, req.params.id)));
exports.publicAc = wrap(async (req, res) => {
  const talep = await svc.publicAc(req.params.token, req.params.id, { ip: req.ip, kullaniciAraci: req.get('user-agent') });
  if (talep.evrakTalepPasif) {
    return cevap(res, { ...legacy.publicTalepVerisi(talep), pasif: true, yeni: false });
  }
  const sonuc = await ortak.resolveByToken(talep.uploadToken);
  if (!sonuc) throw svc.hata(404, 'Bağlantı bulunamadı veya geçersiz.');
  if (sonuc.expired) throw svc.hata(410, 'Bağlantının süresi dolmuş.');
  cevap(res, { ...legacy.publicTalepVerisi(sonuc.talep), pasif: false, uploadToken: talep.uploadToken, yeni: false });
});
exports.publicPasifDosya = wrap(async (req, res) =>
  storage.serveFile(await svc.pasifDosyaBul(req.params, req.query?.ornek), res));
exports.publicYuklenenIndir = wrap(async (req, res) => {
  const { dosya } = await svc.musteriYuklemesiBul(req.params);
  if (!dosya.fileUrl && !dosya.filePath) throw svc.hata(404, 'Dosya bulunamadı.');
  return storage.serveFile({
    fileUrl: dosya.fileUrl, filePath: dosya.filePath, mimeType: dosya.mimeType,
    originalName: dosya.orijinalAd || dosya.dosyaAdi, fileName: dosya.dosyaAdi
  }, res);
});
exports.publicYuklenenSil = wrap(async (req, res) =>
  cevap(res, legacy.publicTalepVerisi(await svc.musteriYuklemesiniKaldir(req.params))));
exports.ekEkle = wrap(async (req, res) => {
  const talep = await svc.talepBul(req.params.id);
  const aciklama = svc.yazi(req.body?.aciklama || '', 'Ek açıklaması', 500, true).replace(/[\r\n]+/g, ' ');
  const files = req.uploadedFiles || [];
  if (!files.length) throw svc.hata(400, 'Bir dosya seçin.');
  const anahtar = req.body?.yuklemeAnahtari;
  if (anahtar !== undefined && (typeof anahtar !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(anahtar))) {
    throw svc.hata(400, 'Ek yükleme anahtarı geçersiz.');
  }
  const ozet = anahtar && crypto.createHash('sha256').update(JSON.stringify({ aciklama, dosyalar: files.map((file) => ({
    ad: file.originalname, mime: file.mimetype, boyut: file.buffer.length,
    ozet: crypto.createHash('sha256').update(file.buffer).digest('hex')
  })) })).digest('hex');
  const tekrar = (kayit) => {
    const onceki = kayit.evrakTalepEkYuklemeleri?.find((e) => e.anahtar === anahtar);
    if (!onceki) return false;
    if (onceki.ozet !== ozet) throw svc.hata(409, 'Bu yükleme anahtarı farklı bir ek için kullanılmış. Dosyaları yeniden seçin.');
    return true;
  };
  if (anahtar && tekrar(talep)) return cevap(res, svc.gorunum(talep));
  if (talep.mailEkleri.length + files.length > 30) throw svc.hata(400, 'Bir talepte en fazla 30 ek olabilir.');
  const ekler = [];
  let kaydedildi = false;
  try {
    // Depo aynı adlı eşzamanlı yazımlarda aynı varlığı döndürebilir. Her deneme
    // ve dosya için ayrı yol, kaybeden denemenin temizliğini kazanan ekten ayırır.
    const denemeKlasoru = `Talep_Ekleri/${crypto.randomUUID()}`;
    for (const [i, file] of files.entries()) ekler.push({ ...await ortak.dosyaKaydet(talep, file, `${denemeKlasoru}/${i + 1}`), aciklama });
    if (anahtar) {
      const simdi = new Date();
      const guncel = await IslemTalebi.findOneAndUpdate({ _id: talep._id, aktif: true, evrakTalepSistemi: true,
        ...evrakTalepIslemKosulu(talep), 'evrakTalepEkYuklemeleri.anahtar': { $ne: anahtar },
        $expr: { $lte: [{ $size: { $ifNull: ['$mailEkleri', []] } }, 30 - ekler.length] } }, {
        $push: { mailEkleri: { $each: ekler }, evrakTalepEkYuklemeleri: { anahtar, ozet } },
        $set: { evrakTalepYayinda: false, durum: evrakTalepOzeti(talep).tamamlanma.gelen ? 'kismi_geldi' : 'taslak' },
        $inc: { evrakTalepYanitSurumu: 1, __v: 1 }, $max: { 'sonDegisiklikler.dosya': simdi },
        $unset: { evrakTalepGonderimTarihi: 1, evrakTalepGonderilenYayinSurumu: 1, evrakTalepGonderilenYanitSurumu: 1 }
      }, { new: true, runValidators: true });
      if (!guncel) {
        const mevcut = await svc.talepBul(talep.id);
        if (tekrar(mevcut)) {
          await Promise.allSettled(ekler.map((e) => storage.deleteFile(e)));
          return cevap(res, svc.gorunum(mevcut));
        }
        throw svc.hata(409, 'Talep veya ek sınırı değişti. Sayfayı yenileyin.');
      }
      kaydedildi = true;
      await guncel.dashboardDegisiminiYansit({ dosya: simdi });
      return cevap(res, svc.gorunum(guncel));
    }
    talep.mailEkleri.push(...ekler); talep.evrakTalepYayinda = false;
    await talep.save();
    kaydedildi = true;
  } catch (error) {
    if (!kaydedildi) await Promise.allSettled(ekler.map((e) => storage.deleteFile(e)));
    throw error;
  }
  cevap(res, svc.gorunum(talep));
});
exports.ekGuncelle = wrap(async (req, res) => {
  const talep = await svc.talepBul(req.params.id), ek = talep.mailEkleri.id(req.params.ekId);
  if (!ek) throw svc.hata(404, 'Ek bulunamadı.');
  ek.aciklama = svc.yazi(req.body?.aciklama || '', 'Ek açıklaması', 500, true).replace(/[\r\n]+/g, ' ');
  talep.evrakTalepYayinda = false; await talep.save();
  cevap(res, svc.gorunum(talep));
});
exports.ekSil = wrap(async (req, res) => {
  const talep = await svc.talepBul(req.params.id), ek = talep.mailEkleri.id(req.params.ekId);
  if (!ek) throw svc.hata(404, 'Ek bulunamadı.');
  const belge = ek.toObject(); ek.deleteOne(); talep.evrakTalepYayinda = false; await talep.save();
  await storage.deleteFile(belge).catch((error) => console.warn('Evrak Talep eki silinemedi:', error.message));
  cevap(res, svc.gorunum(talep));
});
exports.ekIndir = wrap(async (req, res) => {
  const talep = await svc.talepBul(req.params.id, { pasifDahil: true }), ek = talep.mailEkleri.id(req.params.ekId);
  if (!ek) throw svc.hata(404, 'Ek bulunamadı.');
  return storage.serveFile({ ...ek.toObject(), originalName: ek.dosyaAdi, fileName: ek.dosyaAdi }, res);
});

// Eski panelin talep cevaplarını okuma/işaretleme uçları kullanılabilir; talep kapsamı burada sınanır.
exports.talepYetkisi = (req, res, next) => svc.talepBul(req.params.id).then(() => next()).catch((error) => res.status(error.status || 500).json({ success: false, message: error.message }));
