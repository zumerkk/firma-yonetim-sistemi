const express = require('express');
const rateLimit = require('express-rate-limit');
const { authorize } = require('../middleware/auth');
const yukleme = require('../middleware/finansmanYukleme');
const finansman = require('../services/tesvikMakine/finansmanService');
const portal = require('../services/musteriPortal/portalService');

const yanit = (fn) => async (req, res, next) => {
  try { await fn(req, res, next); }
  catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('Finansman Takip:', error.message);
    res.status(status).json({ success: false, message: status < 500 || status === 503 ? error.message : 'Finansman işlemi tamamlanamadı. Lütfen tekrar deneyin.' });
  }
};
const editor = authorize('admin', 'kullanici');
const sinir = rateLimit({ windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  message: { success: false, message: 'Çok fazla kayıt denemesi. Lütfen biraz sonra tekrar deneyin.' } });

function rotalar(firma) {
  const router = express.Router({ mergeParams: true });
  router.use(yanit(async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (firma) {
      const sonuc = await portal.belgeBul(req.params.token, { yalnizKimlik: true });
      if (!sonuc) throw Object.assign(new Error('Bağlantı bulunamadı veya geçersiz. Lütfen danışmanınızla iletişime geçin.'), { status: 404 });
      req.finansmanBelgesi = { tesvikModel: sonuc.tesvikModel, tesvikId: sonuc.belge._id };
      req.finansmanYetkisi = () => portal.firmaBaglantisiniDogrula(req.finansmanBelgesi, req.params.token);
    } else req.finansmanBelgesi = await finansman.belgeFiltresi(req.params);
    next();
  }));
  router.get('/', yanit(async (req, res) => {
    const data = await finansman.listele(req.finansmanBelgesi, firma);
    if (req.finansmanYetkisi) await req.finansmanYetkisi();
    res.json({ success: true, data });
  }));
  const yazabilir = firma ? sinir : editor;
  const kaydet = (duzenle) => yanit(async (req, res) => {
    const data = await finansman.kaydet({ belge: req.finansmanBelgesi,
      ...(duzenle && { kalemId: req.params.kalemId }), govde: req.body || {}, dosyalar: req.files || [],
      user: firma ? undefined : req.user, firma, yetkiyiDogrula: req.finansmanYetkisi });
    res.status(!duzenle && !firma ? 201 : 200).json({ success: true, data });
  });
  router.post('/', yazabilir, yukleme, kaydet(false));
  router.patch('/:kalemId', yazabilir, yukleme, kaydet(true));
  router.delete('/:kalemId', yazabilir, yanit(async (req, res) => {
    res.json({ success: true, data: await finansman.sil(req.finansmanBelgesi, req.params.kalemId, { yetkiyiDogrula: req.finansmanYetkisi }) });
  }));
  router.get('/:kalemId/evrak/:evrakId', yanit(async (req, res) => {
    const { evrak, buffer } = await finansman.evrakIndir(req.finansmanBelgesi, req.params.kalemId, req.params.evrakId,
      { yetkiyiDogrula: req.finansmanYetkisi });
    res.attachment(evrak.dosyaAdi);
    res.set({ 'Content-Type': evrak.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send(buffer);
  }));
  return router;
}
module.exports = { personel: rotalar(false), firma: rotalar(true) };
