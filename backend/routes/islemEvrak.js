// 🧩 İŞLEM VE EVRAK YÖNETİMİ ROUTES
// /api/islem-evrak/* → admin/danışman (auth) · /api/islem-evrak/public/* → token ile açık

const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const { uploadMultiple } = require('../middleware/tesvikUpload');
const ctrl = require('../controllers/islemEvrakController');
const evrakTalep = require('../controllers/evrakTalepController');

const editor = authorize('admin', 'kullanici');

// ── Public (AUTH YOK) — auth middleware'inden ÖNCE tanımlanmalı
router.use('/public', (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.get('/public/:token', ctrl.publicBilgi);
router.get('/public/:token/yuklenen/:dosyaId/indir', evrakTalep.publicYuklenenIndir);
router.delete('/public/:token/yuklenen/:dosyaId', evrakTalep.publicYuklenenSil);
router.get('/public/:token/ornek/:evrakId', ctrl.publicOrnekIndir);
router.post('/public/:token/neden', ctrl.publicNedenKaydet);
router.post('/public/:token/ek-belge', ctrl.publicEkBelgeEkle);
router.delete('/public/:token/ek-belge/:ekId', ctrl.publicEkBelgeSil);
router.get('/public/:token/mail-eki/:ekId', ctrl.publicMailEkiIndir);
router.post('/public/:token', uploadMultiple('dosyalar'), ctrl.publicYukle);

// ── Bundan sonrası giriş gerektirir
router.use(authenticate);

// İşlem türleri (şablonlar)
router.get('/turler', ctrl.turListe);
router.get('/turler/:id', ctrl.turDetay);
router.post('/turler', editor, ctrl.turKaydet);
// Şablon örnek dosyası: yükleme türe bağlı değil — dosyayı depoya koyup künyesini
// döner, satıra yazmayı ve kalıcılaştırmayı "Kaydet" (PUT /turler/:id) yapar.
// İndirme ise kayıtlı türden okunur; dosya yolu istemciden alınmaz.
router.post('/turler/ornek-yukle', editor, uploadMultiple('dosyalar'), ctrl.turOrnekDosyaYukle);
router.get('/turler/:id/ornek-indir', ctrl.turOrnekDosyaIndir);
router.put('/turler/:id', editor, ctrl.turKaydet);
router.delete('/turler/:id', editor, ctrl.turSil);

// Talepler
router.get('/talepler', ctrl.talepListe);
router.post('/talepler', editor, ctrl.talepOlustur);
router.get('/talepler/:id', ctrl.talepDetay);
router.patch('/talepler/:id', editor, ctrl.talepGuncelle);
router.delete('/talepler/:id', editor, ctrl.talepSil);
router.post('/talepler/:id/varyant', editor, ctrl.talepVaryantUygula);
router.get('/talepler/:id/mail-onizle', ctrl.talepMailOnizle);
router.post('/talepler/:id/mail-gonder', editor, uploadMultiple('ekDosyalar'), ctrl.talepMailGonder);
router.post('/talepler/:id/link', editor, ctrl.talepLinkUret);
router.post('/talepler/:id/evrak/:evrakId/ornek', editor, uploadMultiple('dosyalar'), ctrl.talepOrnekDosyaYukle);
// 🔁 Gelen evrak eksik / hatalı → tekrar iste (devam maili için); DELETE geri alır
router.post('/talepler/:id/evrak/:evrakId/tekrar-iste', editor, ctrl.talepTekrarIste);
router.delete('/talepler/:id/evrak/:evrakId/tekrar-iste', editor, ctrl.talepTekrarIstemeGeriAl);
// İndirme: hem firmanın yüklediği evrak hem örnek/şablon dosya (görüntüleme yetkisi yeterli)
router.get('/talepler/:id/dosya/:dosyaId/indir', ctrl.talepDosyaIndir);
// Firmadan gelen evrakların hepsi tek ZIP (müşteri, 21.09.2026: "toplu bir şekilde indirebilme")
router.get('/talepler/:id/toplu-indir', ctrl.talepTopluIndir);
router.delete('/talepler/:id/yuklenen/:dosyaId', editor, ctrl.talepYuklenenSil);
router.delete('/talepler/:id/firma-eki/:ekId', editor, ctrl.talepFirmaEkiSil);
router.delete('/talepler/:id/mail-eki/:ekId', editor, ctrl.talepMailEkiSil);

module.exports = router;
