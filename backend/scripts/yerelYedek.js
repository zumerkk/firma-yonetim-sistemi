#!/usr/bin/env node
// node backend/scripts/yerelYedek.js
// node backend/scripts/yerelYedek.js --kontrol /yol/GM_Yedek_....zip
// Ayarlar ekranıyla aynı veritabanı arşivi. Harici evrakların kendisi ZIP'e girmez.
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { createHash } = require('node:crypto');
const { TextDecoder } = require('node:util');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const AdmZip = require('adm-zip');
const { KOLEKSIYONLAR, yeniArsiv, arsiveYaz } = require('../services/yedek/veritabaniArsivi');
const { finansalKontrol } = require('../utils/yeniFinansalKontrol');

function yedegiDogrula(dosya) {
  const icerik = fs.readFileSync(dosya);
  const zip = new AdmZip(icerik);
  const girdiler = zip.getEntries();
  const adlar = new Set(girdiler.map((g) => g.entryName));
  if (girdiler.length !== KOLEKSIYONLAR.length + 1 || adlar.size !== girdiler.length) {
    throw new Error('Eksik, fazladan veya tekrarlı ZIP girdisi.');
  }
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  function oku(ad) {
    const girdi = zip.getEntry(ad);
    if (!girdi || girdi.isDirectory) throw new Error(`Yedekte dosya eksik: ${ad}`);
    // getData açarken her girdinin CRC değerini de denetler. Diske çıkartma yapılmaz.
    return JSON.parse(utf8.decode(girdi.getData()));
  }
  const meta = oku('metadata.json');
  if (meta?.collectionSayisi !== KOLEKSIYONLAR.length ||
      !Array.isArray(meta.eksikler) || meta.eksikler.length !== 0 ||
      !Number.isFinite(Date.parse(meta.yedekTarihi)) ||
      Object.keys(meta.kayitSayilari || {}).length !== KOLEKSIYONLAR.length) {
    throw new Error('Yedek üstverisi geçersiz veya eksik koleksiyon var.');
  }
  let toplam = 0;
  let kontrol;
  for (const { dosya: ad, etiket } of KOLEKSIYONLAR) {
    const kayitlar = oku(ad);
    if (!Array.isArray(kayitlar) || kayitlar.length !== meta.kayitSayilari[etiket] ||
        kayitlar.some((k) => !k || typeof k !== 'object' || Array.isArray(k))) {
      throw new Error(`Kayıt yapısı veya sayısı geçersiz: ${ad}`);
    }
    toplam += kayitlar.length;
    if (ad === 'yeni_tesvik_belgeleri.json') kontrol = finansalKontrol(kayitlar);
  }
  if (!toplam || toplam !== meta.toplamKayitSayisi) throw new Error('Toplam kayıt sayısı geçersiz.');
  return {
    collectionSayisi: meta.collectionSayisi, toplamKayitSayisi: toplam, yedekTarihi: meta.yedekTarihi,
    sha256: createHash('sha256').update(icerik).digest('hex'), finansalKontrol: kontrol
  };
}

async function yedekOlustur(kok = path.resolve(__dirname, '../..')) {
  const zaman = new Date().toISOString().replace(/[:.]/g, '-');
  const dizin = fs.mkdtempSync(path.join(kok, `.yedek-${zaman}-`));
  const ozel = { mode: 0o600, flag: 'wx' };
  fs.writeFileSync(path.join(dizin, '.gitignore'), '*\n', ozel);
  const ad = `GM_Yedek_${zaman}.zip`;
  const dosya = path.join(dizin, ad);
  const gecici = `${dosya}.part`;
  const arsiv = yeniArsiv();
  const yazma = pipeline(arsiv, fs.createWriteStream(gecici, { mode: 0o600, flags: 'wx' }));
  try {
    await Promise.all([yazma, arsiveYaz(arsiv, { yedekAlan: 'Yerel yedek' })]);
    const sonuc = yedegiDogrula(gecici);
    fs.writeFileSync(path.join(dizin, 'SHA256SUMS'), `${sonuc.sha256}  ${ad}\n`, ozel);
    fs.renameSync(gecici, dosya);
    return { dosya, ...sonuc };
  } catch (hata) {
    arsiv.destroy();
    await yazma.catch(() => {});
    fs.rmSync(gecici, { force: true });
    throw hata;
  }
}

async function calistir(args) {
  if (args.length === 2 && args[0] === '--kontrol' && args[1]) return yedegiDogrula(args[1]);
  if (args.length) throw new Error('İsteğe bağlı kullanım: --kontrol DOSYA');
  const { MONGODB_URI } = dotenv.parse(fs.readFileSync(path.resolve(__dirname, '../.env')));
  if (!MONGODB_URI) throw new Error('MONGODB_URI eksik.');
  try {
    await mongoose.connect(MONGODB_URI, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
    return await yedekOlustur();
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  calistir(process.argv.slice(2)).then(({ collectionSayisi, toplamKayitSayisi, finansalKontrol: kontrol }) => {
    const { taranan, yardimciBina, yardimciMakine, eskiIdare, incelemeGereken, numarasiz } = kontrol;
    console.log(JSON.stringify({ collectionSayisi, toplamKayitSayisi, taranan, yardimciBina, yardimciMakine, eskiIdare, incelemeGereken, numarasiz }));
  }).catch((hata) => {
    // Sürücü ve JSON hata metinleri kimlik veya belge bilgisi içerebilir.
    const kod = /^[A-Z0-9_]+$/.test(String(hata.code)) ? hata.code : 'KONTROL';
    console.error(`Yedek doğrulanamadı (${kod}).`);
    process.exitCode = 1;
  });
}

module.exports = { yedegiDogrula, yedekOlustur, calistir };
