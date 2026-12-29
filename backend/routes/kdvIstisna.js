const express = require('express');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const { authenticate, authorize, adminAuth } = require('../middleware/auth');
const { EVRAK_BOYUTU, EVRAK_SAYISI } = require('../constants/faturaEvrak');
const kdv = require('../services/tesvikMakine/kdvIstisnaService');
const portal = require('../services/musteriPortal/portalService');
const { arsivMi } = require('../utils/arsivDosyasi');

const istek = fn => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    const status = [400, 403, 404, 503].includes(err.status) ? err.status : 500;
    res.status(status).json({
      success: false, message: status === 500 ? 'KDV istisna işlemi tamamlanamadı.' : err.message
    });
  }
};

function yukleme(bilgi) {
  const sayi = bilgi ? 1 : EVRAK_SAYISI;
  const al = multer({
    storage: multer.memoryStorage(),
    limits: { files: sayi, fileSize: EVRAK_BOYUTU + 1, fields: 2, fieldSize: 100, fieldNameSize: 40 }
  }).array(bilgi ? 'dosya' : 'dosyalar', sayi);
  return (req, res, next) => al(req, res, err => {
    if (!err) return next();
    const mesaj = err.code === 'LIMIT_FILE_SIZE' ? 'Her dosya en fazla 10 MB olabilir.'
      : bilgi ? 'Bir bilgilendirme PDF’si seçin.' : 'En fazla altı dosya seçin ve formu kontrol edin.';
    res.status(400).json({ success: false, message: mesaj });
  });
}

const kaydet = bilgi => istek(async (req, res) => {
  const data = await kdv.kaydet({
    ...req.kdv, bilgi, govde: req.body, dosyalar: req.files
  });
  res.status(201).json({ success: true, data });
});
const goster = fn => istek(async (req, res) => {
  const { dosyaAdi, mimeType, buffer } = await fn(req);
  if (req.kdv.yetkiyiDogrula) await req.kdv.yetkiyiDogrula();
  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': (arsivMi(dosyaAdi) ? 'attachment' : 'inline') + "; filename*=UTF-8''" + encodeURIComponent(dosyaAdi).replace(/'/g, '%27'),
    'X-Content-Type-Options': 'nosniff'
  });
  res.send(buffer);
});

async function firmaBaglami(token) {
  const sonuc = await portal.belgeBul(token, { yalnizKimlik: true });
  if (!sonuc) throw Object.assign(new Error('Bağlantı bulunamadı veya geçersiz.'), { status: 404 });
  const belge = await kdv.aktifBelge({ tesvikModel: sonuc.tesvikModel, tesvikId: sonuc.belge._id });
  return {
    belge, firma: true,
    yetkiyiDogrula: () => Promise.all([portal.firmaBaglantisiniDogrula(belge, token), kdv.aktifBelge(belge)])
  };
}

function rotalar(firma) {
  const api = express.Router({ mergeParams: true });
  const yazabilir = firma ? rateLimit({
    windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
    message: { success: false, message: 'Çok fazla kayıt denemesi. Lütfen biraz sonra tekrar deneyin.' }
  }) : authorize('admin', 'kullanici');

  api.use(istek(async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    // Müşteri bağlantısında oturum açık olsa da yalnızca bağlantının yetkileri geçerlidir.
    req.kdv = firma ? await firmaBaglami(req.params.token)
      : { belge: await kdv.belgeFiltresi(req.params), user: req.user };
    next();
  }));
  api.get('/', istek(async (req, res) => {
    const data = await kdv.listele(req.kdv.belge, firma ? 'firma' : req.user.rol);
    if (req.kdv.yetkiyiDogrula) await req.kdv.yetkiyiDogrula();
    res.json({ success: true, data });
  }));
  api.post('/yazi', yazabilir, yukleme(false), kaydet(false));
  api.delete('/yazi/:yaziId', yazabilir, istek(async (req, res) => {
    const data = await kdv.sil({ ...req.kdv, yaziId: req.params.yaziId });
    res.json({ success: true, data });
  }));
  api.get('/dosya/:dosyaId', goster(req => kdv.yaziDosyasi(req.kdv.belge, req.params.dosyaId)));
  api.get('/bilgi/:kategori', goster(req => kdv.bilgilendirme(req.params.kategori)));
  if (firma) {
    api.all(['/bilgi', '/bilgi/:kategori'], (_req, res) =>
      res.status(403).json({ success: false, message: 'Bilgilendirme PDF’sini yalnızca yönetici değiştirebilir.' }));
  } else {
    api.post('/bilgi', adminAuth, yukleme(true), kaydet(true));
  }
  return api;
}

const router = express.Router();
router.use(authenticate, authorize('admin', 'kullanici', 'readonly'));
router.use('/:sistem/:tesvikId', rotalar(false));
module.exports = router;
module.exports.firma = rotalar(true);
