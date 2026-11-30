const multer = require('multer');
const al = multer({ storage: multer.memoryStorage(), limits: {
  fileSize: 10 * 1024 * 1024 + 1, files: 6, fields: 1, fieldSize: 16000, fieldNameSize: 40
} }).array('itfaPlani', 6);
module.exports = (req, res, next) => al(req, res, (error) => {
  if (error) return res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE'
    ? 'Her itfa planı en fazla 10 MB olabilir.' : 'Bir seferde en fazla 6 itfa planı yüklenebilir. Dosya alanlarını kontrol edin.' });
  if (req.is('multipart/form-data')) {
    try {
      const veri = JSON.parse(req.body?.veri);
      if (!veri || typeof veri !== 'object' || Array.isArray(veri)) throw new Error();
      req.body = veri;
    } catch (_) { return res.status(400).json({ success: false, message: 'Finansman bilgileri geçersiz. Formu kontrol edin.' }); }
  }
  next();
});
