const path = require('node:path');

// Tarayıcılar aynı arşivi farklı MIME türleriyle gönderir. Dosyayı açmadan
// uzantı ve ikili başlığı birlikte denetleyip depolama türünü belirle.
const basliklar = {
  '.zip': {
    mime: 'application/zip',
    imzalar: ['504b0304', '504b0506', '504b0708'] // normal, boş, çok parçalı
  },
  '.rar': {
    mime: 'application/vnd.rar',
    imzalar: ['526172211a0700', '526172211a070100'] // RAR 4 ve 5
  }
};
const uzanti = ad => path.extname(ad || '').toLowerCase();
const arsivMi = ad => Object.hasOwn(basliklar, uzanti(ad));

function arsivMime(ad, buffer) {
  if (!arsivMi(ad) || !Buffer.isBuffer(buffer)) return null;
  const { mime, imzalar } = basliklar[uzanti(ad)];
  const baslik = buffer.toString('hex', 0, 8);
  return imzalar.some(imza => baslik.startsWith(imza)) ? mime : null;
}

module.exports = { arsivMi, arsivMime };
