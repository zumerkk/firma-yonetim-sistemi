const { arsivMi, arsivMime } = require('../utils/arsivDosyasi');

// Multer fileFilter aşamasında yalnızca tarayıcının bildirdiği türü bilir.
// Depoya geçmeden ilk 8 baytı kontrol et ve aynı akışa geri koy. Böylece
// disk, bellek ve parçalı bulut yüklemeleri için dosyanın ikinci kopyası gerekmez.
function arsivDogrulamaliDepo(depo) {
  return {
    _handleFile(req, file, cb) {
      if (!arsivMi(file.originalname)) return depo._handleFile(req, file, cb);
      const { stream } = file;
      function reddet() {
        stream.removeListener('readable', kontrol);
        stream.resume();
        cb(Object.assign(new Error('Dosya içeriği ZIP veya RAR uzantısıyla eşleşmiyor.'), { code: 'UNSUPPORTED_FILE_TYPE' }));
      }
      function kontrol() {
        const baslik = stream.read(8);
        if (!baslik) return;
        stream.removeListener('readable', kontrol);
        stream.removeListener('end', reddet);
        const mime = arsivMime(file.originalname, baslik);
        if (!mime) return reddet();
        file.mimetype = mime;
        stream.unshift(baslik);
        depo._handleFile(req, file, cb);
      }
      stream.once('end', reddet);
      stream.on('readable', kontrol);
    },
    _removeFile(req, file, cb) {
      depo._removeFile(req, file, cb);
    }
  };
}

module.exports = arsivDogrulamaliDepo;
