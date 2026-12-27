// 🔗 MÜŞTERİ BELGE LİNKİ — personel linki üretir (oturumlu); firma token ile görür ve kalem girer.
// Bkz. services/musteriPortal/portalService.js

const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate, authorize } = require('../middleware/auth');
const faturaDosyalariniAl = require('../middleware/faturaEvrakYukleme');
const kalemKaydiYukleme = require('../middleware/kalemKaydiYukleme');
const portal = require('../services/musteriPortal/portalService');
const ozelNotlar = require('../services/tesvik/belgeOzelNotlar');

const router = express.Router();
const editor = authorize('admin', 'kullanici');

router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

function hataGonder(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error('🚨 [musteriPortal]', err && (err.stack || err.message));
  res.status(status).json({ success: false, message: status >= 500 ? 'İşlem yapılamadı. Lütfen tekrar deneyin.' : err.message, ...(err.eksikEvraklar && { eksikEvraklar: err.eksikEvraklar }) });
}

const gonder = (fn) => async (req, res) => {
  try {
    res.json({ success: true, data: await fn(req) });
  } catch (err) {
    hataGonder(res, err);
  }
};

// ───────── Personel ─────────
router.get('/yonetim/:tesvikModel/:tesvikId/notlar', authenticate,
  gonder((req) => ozelNotlar.listele(req.params.tesvikModel, req.params.tesvikId)));
router.post('/yonetim/:tesvikModel/:tesvikId/notlar', authenticate, editor,
  gonder((req) => ozelNotlar.ekle(req.params.tesvikModel, req.params.tesvikId, req.body?.metin, req.user)));
router.delete('/yonetim/:tesvikModel/:tesvikId/notlar/:notId', authenticate, editor,
  gonder((req) => ozelNotlar.sil(req.params.tesvikModel, req.params.tesvikId, req.params.notId)));
router.get('/yonetim/:tesvikModel/:tesvikId', authenticate,
  gonder((req) => portal.linkGetir(req.params.tesvikModel, req.params.tesvikId)));
router.post('/yonetim/:tesvikModel/:tesvikId', authenticate, editor,
  gonder((req) => portal.linkUret(req.params.tesvikModel, req.params.tesvikId, {
    user: req.user, yenile: req.body?.yenile === true, istekId: req.body?.istekId, beklenenSurum: req.body?.beklenenSurum,
    baslangicTarihi: req.body?.baslangicTarihi, bitisTarihi: req.body?.bitisTarihi
  })));
router.delete('/yonetim/:tesvikModel/:tesvikId', authenticate, editor,
  gonder((req) => portal.linkKapat(req.params.tesvikModel, req.params.tesvikId)));

// ───────── Firma (AUTH YOK, token) ─────────
// Kalem girişi için ayrı sınır: genel /api sınırının (15 dk'da 1000) çok altında
const kalemSiniri = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Çok fazla kayıt denemesi. Lütfen biraz sonra tekrar deneyin.' }
});

router.use('/:token/finansman', require('./tesvikFinansman').firma);
router.use('/:token/kdv-istisna', require('./kdvIstisna').firma);

router.get('/:token', gonder((req) => portal.portalVerisi(req.params.token)));
router.get('/:token/gerceklesme', gonder((req) => portal.firmaGerceklesmesi(req.params.token)));
const tokeniDogrula = async (req, res, next) => {
  try {
    if (!await portal.belgeBul(req.params.token, { yalnizKimlik: true })) throw Object.assign(new Error('Bağlantı bulunamadı veya geçersiz. Lütfen danışmanınızla iletişime geçin.'), { status: 404 });
    next();
  } catch (error) { hataGonder(res, error); }
};
router.post('/:token/fatura-kalemi', kalemSiniri, tokeniDogrula, kalemKaydiYukleme,
  gonder((req) => portal.firmaKalemiEkle(req.params.token, req.body || {}, req.files || {})));
router.patch('/:token/fatura-kalemi/:kalemId', kalemSiniri, tokeniDogrula, kalemKaydiYukleme,
  gonder((req) => portal.firmaKalemiGuncelle(req.params.token, req.params.kalemId, req.body || {}, req.files || {})));
router.delete('/:token/fatura-kalemi/:kalemId', kalemSiniri,
  gonder((req) => portal.firmaKalemiSil(req.params.token, req.params.kalemId, req.body || {})));

async function faturaBaglantisiniDogrula(req, res, next) {
  try {
    const { proc } = await portal.firmaFaturaEvrakBaglami(req.params.token, req.params.kalemId);
    req.faturaListType = proc.listType;
    next();
  } catch (err) { hataGonder(res, err); }
}

router.post('/:token/fatura-kalemi/:kalemId/evrak', kalemSiniri, faturaBaglantisiniDogrula, faturaDosyalariniAl,
  gonder((req) => portal.firmaFaturaEvrakiYukle(req.params.token, req.params.kalemId, req.body, req.files)));

router.get('/:token/harcamalar', gonder((req) => portal.firmaHarcamalariListele(req.params.token)));
router.post('/:token/harcamalar', kalemSiniri, tokeniDogrula, kalemKaydiYukleme,
  gonder((req) => portal.firmaHarcamaKalemiEkle(req.params.token, req.body || {}, req.files || {})));
router.patch('/:token/harcamalar/:kalemId', kalemSiniri, tokeniDogrula, kalemKaydiYukleme,
  gonder((req) => portal.firmaHarcamaKalemiGuncelle(req.params.token, req.params.kalemId, req.body || {}, req.files || {})));
router.delete('/:token/harcamalar/:kalemId', kalemSiniri,
  gonder((req) => portal.firmaHarcamaKalemiSil(req.params.token, req.params.kalemId)));

async function harcamaBaglantisiniDogrula(req, res, next) {
  try {
    const { listType } = await portal.firmaHarcamaEvrakBaglami(req.params.token, req.params.kalemId);
    req.faturaListType = listType;
    next();
  } catch (err) { hataGonder(res, err); }
}

router.post('/:token/harcamalar/:kalemId/evrak', kalemSiniri, harcamaBaglantisiniDogrula, faturaDosyalariniAl,
  gonder((req) => portal.firmaHarcamaEvrakiYukle(req.params.token, req.params.kalemId, req.body, req.files)));

module.exports = router;
