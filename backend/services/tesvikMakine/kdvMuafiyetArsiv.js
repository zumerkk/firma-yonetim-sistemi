const { once } = require('node:events');
const { extractCertIdentity, modelFor } = require('./certificateResolver');
const eski = require('./kdvMuafiyetService');
const { isCloudinaryUrl } = require('./storageService');

// Sadece eski alana kaydedilmiş yazılar. Aynı numaralı belgeler ayrı kalır.
async function* kayitlar() {
  for (const [model, sistem] of [['Tesvik', 'Eski'], ['YeniTesvik', 'Yeni']]) {
    const belgeler = await modelFor(model).find({ kdvMuafiyetYazisi: { $exists: true } })
      .select('aktif tesvikId belgeYonetimi.belgeNo belgeYonetimi.belgeId yatirimciUnvan firma kunyeBilgileri.yatirimciUnvan kdvMuafiyetYazisi')
      .populate('firma', 'tamUnvan').sort({ _id: 1 }).lean();
    for (const belge of belgeler) {
      const k = belge.kdvMuafiyetYazisi;
      if (k && (eski.dosyaVarMi(k) || k.dosyaAdi || k.orijinalAd || k.gecerlilikBaslangic || k.gecerlilikBitis)) {
        yield { sistem, belge };
      }
    }
  }
}

function ad(value, limit = 90) {
  const temiz = String(value || '').normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
  return Array.from(temiz || 'belge').slice(0, limit).join('');
}
function hucre(value) {
  const s = String(value ?? '').replace(/[\x00\r\n\t]/g, ' ');
  return '"' + (/^\s*[-+=@]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"';
}

async function dosyaAl(k) {
  if (k.dosyaUrl && /^https?:/i.test(k.dosyaUrl) && !isCloudinaryUrl(k.dosyaUrl)) return null;
  const sonuc = await eski.fetchBuffer(k);
  return sonuc?.buffer;
}

async function arsiviYaz(zip, satirlar = kayitlar(), getir = dosyaAl) {
  const liste = [];
  let eksik = 0;
  const ekle = async (name, data) => {
    // Bir önceki girdi sıkıştırılmadan diğer dosyayı belleğe alma.
    const yazildi = once(zip, 'entry');
    zip.append(data, { name });
    await yazildi;
  };
  for await (const { sistem, belge } of satirlar) {
    if (zip.destroyed) throw new Error('İndirme kesildi.');
    const k = belge.kdvMuafiyetYazisi;
    const { documentNo, documentId, firmaName } = extractCertIdentity(belge);
    const sira = String(liste.length + 1).padStart(4, '0');
    const isim = k.orijinalAd || k.dosyaAdi || 'belge';
    const yol = [sira, sistem, ad(documentNo, 24)].join('_') + '/' + ad(isim);
    let veri;
    try { veri = await getir(k); } catch { veri = null; }
    const varMi = Buffer.isBuffer(veri) && veri.length > 0;
    if (varMi) await ekle(yol, veri);
    const durum = !varMi ? 'Alınamadı' : k.boyut && k.boyut !== veri.length ? 'Boyut farklı' : 'Eklendi';
    if (durum !== 'Eklendi') eksik++;
    // Beyaz liste: özel depolama yolları, anahtarlar ve indirme bağlantıları dışarı çıkmaz.
    liste.push([sira, sistem, belge.tesvikId, documentNo, documentId, firmaName, belge.aktif === false ? 'Pasif' : 'Aktif',
      k.gecerlilikBaslangic, k.gecerlilikBitis, k.yuklenmeTarihi, isim, k.boyut, veri?.length, varMi ? yol : '', durum]
      .map(v => v instanceof Date ? v.toISOString() : v ?? ''));
  }
  const baslik = ['Sıra', 'Sistem', 'Teşvik', 'Belge No', 'Belge ID', 'Firma', 'Kayıt', 'Başlangıç', 'Bitiş',
    'Yükleme', 'Dosya Adı', 'Kayıtlı Bayt', 'Alınan Bayt', 'ZIP Yolu', 'Durum'];
  await ekle('KDV_listesi.csv', '\uFEFF' + [baslik, ...liste].map(row => row.map(hucre).join(';')).join('\r\n'));
  const detay = liste.map(row => Object.fromEntries(baslik.map((key, i) => [key, row[i]])));
  await ekle('KDV_kayitlari.json', JSON.stringify(detay, null, 2));
  if (eksik) await ekle('EKSIK_DOSYALAR.txt', eksik + ' kayıt için dosya alınamadı veya boyut farklı. KDV_listesi.csv içindeki Durum sütununu kontrol edin.');
  await zip.finalize();
}

module.exports = { arsiviYaz };
