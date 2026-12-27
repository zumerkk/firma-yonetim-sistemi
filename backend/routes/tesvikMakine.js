// 🛠️ TEŞVİK MAKİNE TEÇHİZAT YÖNETİMİ - Admin/Consultant Routes
// Yetki: read → tüm girişliler · write → admin+kullanici · ayar → admin

const express = require('express');
const router = express.Router();
const { authenticate, authorize, adminAuth } = require('../middleware/auth');
const { uploadMultiple } = require('../middleware/tesvikUpload');
const faturaDosyalariniAl = require('../middleware/faturaEvrakYukleme');
const kalemKaydiYukleme = require('../middleware/kalemKaydiYukleme');
const ctrl = require('../controllers/tesvikMakineController');
const harcamalar = require('./tesvikHarcamalari');

// Consultant = kullanici. readonly yazamaz.
const editor = authorize('admin', 'kullanici');

// Tüm route'lar giriş gerektirir
router.use(authenticate);

// Meta & dashboard
router.get('/meta', ctrl.getMeta);
router.get('/dashboard', ctrl.getDashboard);

// Bildirimler (yeni yüklenen evraklar)
router.get('/notifications', ctrl.getNotifications);
router.post('/notifications/seen', editor, ctrl.markNotificationsSeen);

// Raporlar
router.get('/reports/:type', ctrl.reports);

// Mail şablonları
router.get('/templates', ctrl.listTemplates);
router.put('/templates/:code', adminAuth, ctrl.updateTemplate);

// SMTP test & hatırlatma tetikleme (admin)
router.post('/smtp/test', adminAuth, ctrl.testSmtp);
router.post('/reminders/run', adminAuth, ctrl.runReminders);

// Bakanlık mail parser (gelen "Makine Teçhizat Talebi" maillerini ayrıştır/eşleştir)
router.post('/parser/parse', editor, ctrl.parseMail);
router.post('/parser/ingest', editor, ctrl.ingestMail);
router.get('/parser/queue', ctrl.listParserQueue);
router.get('/parser/queue/:id/candidates', ctrl.parserCandidates);
router.post('/parser/queue/:id/link', editor, ctrl.linkParserQueue);
router.delete('/parser/queue/:id', editor, ctrl.deleteParserQueue);

// Toplu işlem
router.post('/bulk', editor, ctrl.bulk);

// 📧 Toplu mail: birden fazla makine TEK ortak mailde
// Once onizle (sablon dolu + alicilar onerili), kullanici duzenler, sonra tek mail gider.
router.post('/bulk/mail/preview', editor, ctrl.bulkMailPreview);
router.post('/bulk/mail/send', editor, uploadMultiple('ekler'), ctrl.bulkMailSend);

// Mail yeniden gönder
router.post('/mail/:mailLogId/resend', editor, ctrl.resendMail);

// Evrak indir (auth'lu proxy) & sil
router.get('/document/:id/download', ctrl.downloadDocument);
router.delete('/document/:id', editor, ctrl.deleteDocument);

// Sertifika (teşvik belgesi) listesi & detayları
router.get('/certificates', ctrl.listCertificates);
router.use('/certificates/:tesvikModel/:tesvikId/harcamalar', harcamalar);
router.use('/certificates/:tesvikModel/:tesvikId/finansman', require('./tesvikFinansman').personel);
router.get('/certificates/:tesvikModel/:tesvikId', ctrl.getCertificate);
router.get('/certificates/:tesvikModel/:tesvikId/machines', ctrl.getCertificateMachines);
router.get('/certificates/:tesvikModel/:tesvikId/belge-gorunumu', ctrl.getCertificateView);
router.get('/certificates/:tesvikModel/:tesvikId/gerceklesme', ctrl.getCertificateGerceklesme);
router.get('/certificates/:tesvikModel/:tesvikId/gerceklesen-indir/:liste', ctrl.gerceklesenListeIndir);
router.get('/certificates/:tesvikModel/:tesvikId/mails', ctrl.getCertificateMails);
router.get('/certificates/:tesvikModel/:tesvikId/documents', ctrl.getCertificateDocuments);
router.get('/certificates/:tesvikModel/:tesvikId/reminders', ctrl.getCertificateReminders);
router.get('/certificates/:tesvikModel/:tesvikId/timeline', ctrl.getCertificateTimeline);

// 🧾 KDV Muafiyet Yazısı (belge geneli tek dosya + geçerlilik aralığı)
router.get('/certificates/:tesvikModel/:tesvikId/kdv-muafiyet', ctrl.getKdvMuafiyet);
router.get('/certificates/:tesvikModel/:tesvikId/kdv-muafiyet/download', ctrl.downloadKdvMuafiyet);
// Eski form açık kalsa bile yükleme, tarih değişikliği ve silme işlemlerini durdur.
// Önceden paylaşılan belgelerin indirme bağlantıları çalışmaya devam eder.
const arsiveAlindi = (_req, res) => res.status(410).json({
  success: false, message: 'Eski KDV muafiyet alanı arşivlendi. Harcama Takip içindeki KDV İstisna Yazı sekmesini kullanın.'
});
router.route('/certificates/:tesvikModel/:tesvikId/kdv-muafiyet')
  .post(editor, arsiveAlindi)
  .patch(editor, arsiveAlindi)
  .delete(editor, arsiveAlindi);

// Süreç (makine) işlemleri
router.post('/process', editor, ctrl.ensureProcess);
router.get('/process/:id', ctrl.getProcess);
router.get('/process/:id/fatura-kalemleri/:kalemId/evrak/:evrakId', ctrl.faturaEvrakiIndir);
router.post('/process/:id/fatura-kalemleri/:kalemId/evrak', editor, ctrl.faturaEvrakYuklemeYetkisi, faturaDosyalariniAl, ctrl.faturaEvrakiYukle);
router.patch('/process/:id/fields', editor, ctrl.updateProcessFields);
router.post('/process/:id/fatura-kalemleri', editor, kalemKaydiYukleme, ctrl.faturaKalemiEkle);
router.patch('/process/:id/fatura-kalemleri/:kalemId', editor, kalemKaydiYukleme, ctrl.faturaKalemiGuncelle);
router.delete('/process/:id/fatura-kalemleri/:kalemId', editor, ctrl.faturaKalemiSil);
router.patch('/process/:id/status', editor, ctrl.updateProcessStatus);
router.post('/process/:id/barcode', editor, ctrl.setBarcode);
router.post('/process/:id/mail/preview', editor, ctrl.previewMail);
router.post('/process/:id/mail/send', editor, ctrl.sendMail);
router.post('/process/:id/folders', editor, ctrl.ensureFolders);
router.post('/process/:id/upload-link', editor, ctrl.createUploadLink);
router.post('/process/:id/upload', editor, uploadMultiple('files'), ctrl.adminUpload);
router.post('/process/:id/reminders/stop', editor, ctrl.stopReminders);
router.post('/process/:id/reminders/resume', editor, ctrl.resumeReminders);

// 📮 Ara Kontrol (belge geneli firma maili): şablon doldur + düzenlenmiş haliyle gönder
// NOT: /sablonlar rotaları /:tesvikModel'den ÖNCE tanımlanmalı (aksi halde parametre olarak yakalanır)
router.get('/ara-kontrol/sablonlar', ctrl.araKontrolSablonList);
router.post('/ara-kontrol/sablonlar', editor, uploadMultiple('ekler'), ctrl.araKontrolSablonSave);
router.delete('/ara-kontrol/sablonlar/:code', editor, ctrl.araKontrolSablonDelete);
router.get('/ara-kontrol/:tesvikModel/:tesvikId/compose', ctrl.araKontrolCompose);
router.post('/ara-kontrol/:tesvikModel/:tesvikId/send', editor, uploadMultiple('ekler'), ctrl.araKontrolSend);

module.exports = router;
