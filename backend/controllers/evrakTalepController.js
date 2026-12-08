const svc = require('../services/islemEvrak/evrakTalepService');
const IslemTalebi = require('../models/IslemTalebi');
const IslemTuru = require('../models/IslemTuru');
const legacy = require('./islemEvrakController');
const ortak = require('../services/islemEvrak/islemEvrakService');
const storage = require('../services/tesvikMakine/storageService');
const dashboard = require('../services/islemEvrak/evrakTalepDashboard');

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((error) => {
  const status = error.status || (['ValidationError', 'CastError'].includes(error.name) ? 400 : 500);
  if (status >= 500) console.error('Evrak Talep:', error.message);
  if (!res.headersSent) res.status(status).json({ success: false, message: status >= 500 ? 'İşlem tamamlanamadı. Lütfen tekrar deneyin.' : error.message,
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
exports.linkUret = wrap(async (req, res) => cevap(res, await svc.linkUret(req.params.id, req.body?.yenile === true)));
exports.linkKapat = wrap(async (req, res) => cevap(res, await svc.linkKapat(req.params.id)));
exports.erisimler = wrap(async (req, res) => cevap(res, await svc.erisimler(req.query.limit)));
exports.dashboard = wrap(async (req, res) => cevap(res, await dashboard.dashboard(req.user._id, req.query)));
exports.dashboardGizle = wrap(async (req, res) => cevap(res, await dashboard.gizle(req.user._id, req.params.kaynak, req.params.id, req.body?.gizli)));
exports.publicListe = wrap(async (req, res) => cevap(res, await svc.publicListe(req.params.token, { ip: req.ip })));
exports.publicGonder = wrap(async (req, res) => cevap(res, await svc.publicGonder(req.params.token, req.params.id)));
exports.publicAc = wrap(async (req, res) => {
  const talep = await svc.publicAc(req.params.token, req.params.id, { ip: req.ip, kullaniciAraci: req.get('user-agent') });
  const veri = await new Promise((resolve, reject) => {
    const cikti = { code: 200, status(code) { this.code = code; return this; }, json(body) {
      if (this.code !== 200 || !body.success) reject(svc.hata(this.code, body.message)); else resolve(body.data);
    } };
    legacy.publicBilgi({ params: { token: talep.uploadToken } }, cikti).catch(reject);
  });
  cevap(res, { ...veri, uploadToken: talep.uploadToken, yeni: false });
});
exports.ekEkle = wrap(async (req, res) => {
  const talep = await svc.talepBul(req.params.id);
  const aciklama = svc.yazi(req.body?.aciklama || '', 'Ek açıklaması', 500, true).replace(/[\r\n]+/g, ' ');
  const files = req.uploadedFiles || [];
  if (!files.length) throw svc.hata(400, 'Bir dosya seçin.');
  if (talep.mailEkleri.length + files.length > 30) throw svc.hata(400, 'Bir talepte en fazla 30 ek olabilir.');
  const ekler = [];
  try {
    for (const file of files) ekler.push({ ...await ortak.dosyaKaydet(talep, file, 'Talep_Ekleri'), aciklama });
    talep.mailEkleri.push(...ekler); talep.evrakTalepYayinda = false;
    await talep.save();
  } catch (error) {
    await Promise.allSettled(ekler.map((e) => storage.deleteFile(e)));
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
  const talep = await svc.talepBul(req.params.id), ek = talep.mailEkleri.id(req.params.ekId);
  if (!ek) throw svc.hata(404, 'Ek bulunamadı.');
  return storage.serveFile({ ...ek.toObject(), originalName: ek.dosyaAdi, fileName: ek.dosyaAdi }, res);
});

// Eski panelin talep cevaplarını okuma/işaretleme uçları kullanılabilir; talep kapsamı burada sınanır.
exports.talepYetkisi = (req, res, next) => svc.talepBul(req.params.id).then(() => next()).catch((error) => res.status(error.status || 500).json({ success: false, message: error.message }));
