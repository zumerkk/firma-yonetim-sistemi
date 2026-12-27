const express = require('express');
const multer = require('multer');
const { authenticate, authorize, adminAuth } = require('../middleware/auth');
const { EVRAK_BOYUTU, EVRAK_SAYISI } = require('../constants/faturaEvrak');
const kdv = require('../services/tesvikMakine/kdvIstisnaService');

const router = express.Router();
const yol = '/:sistem/:tesvikId';
const istek = fn => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    const status = [400, 404, 503].includes(err.status) ? err.status : 500;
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
    belge: req.kdvBelgesi, user: req.user, bilgi, govde: req.body, dosyalar: req.files
  });
  res.status(201).json({ success: true, data });
});
const goster = fn => istek(async (req, res) => {
  const { dosyaAdi, mimeType, buffer } = await fn(req);
  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(dosyaAdi).replace(/'/g, '%27'),
    'X-Content-Type-Options': 'nosniff'
  });
  res.send(buffer);
});

router.use(authenticate, authorize('admin', 'kullanici', 'readonly'));
router.use(yol, istek(async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  req.kdvBelgesi = await kdv.belgeFiltresi(req.params);
  next();
}));

router.get(yol, istek(async (req, res) => {
  res.json({ success: true, data: await kdv.listele(req.kdvBelgesi, req.user.rol) });
}));
router.post(yol + '/yazi', authorize('admin', 'kullanici'), yukleme(false), kaydet(false));
router.post(yol + '/bilgi', adminAuth, yukleme(true), kaydet(true));
router.get(yol + '/dosya/:dosyaId', goster(req => kdv.yaziDosyasi(req.kdvBelgesi, req.params.dosyaId)));
router.get(yol + '/bilgi/:kategori', goster(req => kdv.bilgilendirme(req.params.kategori)));

module.exports = router;
