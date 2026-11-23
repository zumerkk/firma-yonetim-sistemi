const multer = require('multer');
const { EVRAK_ALANLARI, EVRAK_BOYUTU, EVRAK_SAYISI } = require('../constants/faturaEvrak');

const alanlar = [...new Set(Object.values(EVRAK_ALANLARI).flatMap(Object.keys))];
const al = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: EVRAK_BOYUTU + 1, files: EVRAK_SAYISI, fields: 1, fieldSize: 16000, fieldNameSize: 40 }
}).fields(alanlar.map((name) => ({ name, maxCount: EVRAK_SAYISI })));

module.exports = function kalemKaydiYukleme(req, res, next) {
  al(req, res, (error) => {
    if (error) return res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE'
      ? 'Her dosya en fazla 10 MB olabilir.' : 'Kalem dosyalarını kontrol edin. Bir seferde en fazla 6 dosya yüklenebilir.' });
    if (req.is('multipart/form-data')) {
      try {
        const veri = JSON.parse(req.body?.veri);
        if (!veri || typeof veri !== 'object' || Array.isArray(veri)) throw new Error();
        req.body = veri;
      } catch (_) { return res.status(400).json({ success: false, message: 'Kalem bilgileri geçersiz. Formu kontrol edin.' }); }
    }
    next();
  });
};
