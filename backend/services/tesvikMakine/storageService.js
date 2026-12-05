// 🗄️ STORAGE SERVICE - Cloudinary + local disk (env-toggle)
// Spec klasör yapısı:
//   Tesvikler/{Firma}/{BelgeNo}-{BelgeId}/
//     01_Belge_Kunyesi · 02_Yerli_Makineler · 03_Ithal_Makineler · 04_Mail_Ekleri · 05_Genel_Evraklar
//     02|03/{SiraNo}_{MakineAdi}_{GTIP}/{KDV_Muafiyet, Proforma_Teklif, Fatura_Taslak, Fatura_Onayli, Sevk_Teslimat, Diger}
//
// Provider seçimi:
//   - CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET env varsa → cloudinary
//   - Yoksa → local disk (geliştirme ortamı / lokal test)
// Dışarıya verilen API aynı kalır; çağıran kodlar değişiklik gerektirmez.

const path = require('path');
const fs = require('fs-extra');
const cloudinary = require('cloudinary').v2;

const ROOT_LABEL = 'Tesvikler';

// ────────── Local disk ayarları (fallback) ──────────
const BASE_DIR = process.env.TESVIK_UPLOAD_DIR
  ? path.resolve(process.env.TESVIK_UPLOAD_DIR)
  : path.join(__dirname, '..', '..', 'uploads', 'tesvik-evrak');
const URL_BASE = '/uploads/tesvik-evrak';

const CERT_SUBFOLDERS = ['01_Belge_Kunyesi', '02_Yerli_Makineler', '03_Ithal_Makineler', '04_Mail_Ekleri', '05_Genel_Evraklar'];
const MACHINE_SUBFOLDERS = ['KDV_Muafiyet', 'Proforma_Teklif', 'Fatura_Taslak', 'Fatura_Onayli', 'Sevk_Teslimat', 'Diger'];

// ────────── Cloudinary yapılandırma ──────────
let _cloudinaryConfigured = false;

// Teşvik makine evrak depolama için Cloudinary aktif mi?
// CLOUDINARY_STORAGE_ENABLED=true olmalı + credentials tam olmalı.
// (dosyaTakip modülü kendi Cloudinary config'ini kullanır, bu toggle ona etki etmez)
const { dosyaAdiDuzelt } = require('../../utils/dosyaAdiKodlama');
const parcaliDosya = require('../../utils/parcaliDosya');

function isCloudinaryConfigured() {
  // Bayrak AYARLI DEĞİLSE: üretimde kimlik bilgileri tamsa bulut varsayılandır.
  // 8 Eylül 2026'da bayrak yokken evraklar sessizce Render'ın UÇUCU diskine yazılmış ve her
  // yeniden başlatmada silinmişti (canlıda 7 makine evrakı + 1 KDV yazısı bu şekilde kayıp).
  // Yerelde varsayılan hâlâ diskte kalmak; bayrağı açıkça 'false' yapmak bulutu yine kapatır.
  const varsayilan = process.env.NODE_ENV === 'production';
  return Boolean(
    envBool(process.env.CLOUDINARY_STORAGE_ENABLED, varsayilan) &&
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

function ensureCloudinaryInit() {
  if (_cloudinaryConfigured) return;
  if (!isCloudinaryConfigured()) return;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
  _cloudinaryConfigured = true;
  console.log('☁️  [storageService] Cloudinary yapılandırıldı (cloud:', process.env.CLOUDINARY_CLOUD_NAME + ')');
}

// ────────── Yardımcılar ──────────
function envBool(v, def = false) {
  if (v === undefined || v === null || v === '') return def;
  return String(v).toLowerCase() === 'true' || v === '1';
}

function getProvider() {
  if (isCloudinaryConfigured()) return 'cloudinary';
  if (envBool(process.env.DRIVE_ENABLED)) return 'drive';
  if (envBool(process.env.S3_ENABLED)) return 's3';
  return 'local';
}

// ⚠️ UÇUCU DİSK UYARISI — bir kez, açılışta.
//
// Render (ve çoğu PaaS) ücretsiz planda dosya sistemi KALICI DEĞİL: her dağıtım
// ve her yeniden başlatmada `uploads/` altındaki her şey silinir. Sağlayıcı
// 'local' kalırsa yüklenen evrak sessizce kaybolur; kullanıcı dosyayı sistemde
// GÖRÜR (kayıt veritabanında durur) ama indiremez.
//
// Gerçek vaka (8 Eylül 2026): KDV muafiyet yazısı linki "Dosya indirilemedi"
// veriyordu. Kayıt duruyordu, dosya yoktu — dosyaYolu
// /opt/render/project/src/backend/uploads/... idi ve backend o gün iki kez
// yeniden başlamıştı. Müşteri "silip yeniden yükleyince düzeliyor" demişti;
// çünkü yeniden yükleme dosyayı diske geri koyuyor, sonraki restart'a kadar.
//
// Sebebi yapılandırmaydı: CLOUDINARY_STORAGE_ENABLED ayarlı değildi. Kimlik
// bilgileri vardı (dosyaTakip modülü onları kullanıp Cloudinary'ye yazıyordu)
// ama bu modül ayrıca bu bayrağı arıyor. Bayrak olmayınca sessizce diske düştü.
//
// Bir daha sessiz olmasın: açılışta yüksek sesle uyar.
let _uyariVerildi = false;
function uyarUcucuDepolama() {
  if (_uyariVerildi) return;
  _uyariVerildi = true;
  if (getProvider() !== 'local') return;
  if (process.env.NODE_ENV !== 'production') return;   // yerelde normal

  const eksik = [];
  if (!envBool(process.env.CLOUDINARY_STORAGE_ENABLED, false)) eksik.push('CLOUDINARY_STORAGE_ENABLED=true');
  if (!process.env.CLOUDINARY_CLOUD_NAME) eksik.push('CLOUDINARY_CLOUD_NAME');
  if (!process.env.CLOUDINARY_API_KEY) eksik.push('CLOUDINARY_API_KEY');
  if (!process.env.CLOUDINARY_API_SECRET) eksik.push('CLOUDINARY_API_SECRET');

  console.warn('');
  console.warn('⚠️ ⚠️ ⚠️  TEŞVİK EVRAK DEPOLAMA: YEREL DİSK (UÇUCU)  ⚠️ ⚠️ ⚠️');
  console.warn('   Yüklenen evrak her yeniden başlatmada SİLİNİR.');
  console.warn('   Eksik ayar:', eksik.join(', ') || '(bilinmiyor)');
  console.warn('   Çözüm: Render → Environment → yukarıdaki değişkenleri ekle → yeniden dağıt.');
  console.warn('');
}

// 🔤 Path-güvenli segment. Türkçe harfler korunur; boşluk → _; tehlikeli karakterler atılır.
function normalizeSegment(input, maxLen = 80) {
  let s = String(input == null ? '' : input).trim();
  if (!s) return '_';
  s = s.replace(/\s+/g, '_');
  // İzinli: harf/rakam (Türkçe dahil), _ . -  → gerisi silinir
  s = s.replace(/[^A-Za-z0-9çğıöşüÇĞİÖŞÜ._-]/g, '');
  s = s.replace(/_+/g, '_').replace(/^[._-]+|[._-]+$/g, '');
  if (!s) return '_';
  if (s.length > maxLen) s = s.slice(0, maxLen).replace(/[._-]+$/g, '');
  return s || '_';
}

// Dosya adı normalize (uzantı korunur, stem kısaltılır)
function normalizeFileName(name, maxStem = 120) {
  const ext = path.extname(String(name || '')).toLowerCase().slice(0, 10);
  const stem = path.basename(String(name || ''), path.extname(String(name || '')));
  return `${normalizeSegment(stem, maxStem)}${ext}`;
}

// Belge klasörü göreli yolu
function certificateFolderRel(identity) {
  const firma = normalizeSegment(identity.firmaName || 'FIRMA', 80);
  const belge = `${normalizeSegment(identity.documentNo || 'BELGENO', 40)}-${normalizeSegment(identity.documentId || 'BELGEID', 40)}`;
  return [ROOT_LABEL, firma, belge].join('/');
}

function machineListRoot(listType) {
  return listType === 'import' ? '03_Ithal_Makineler' : '02_Yerli_Makineler';
}

function machineFolderName(machine) {
  const sira = normalizeSegment(String(machine.siraNo || 0), 6);
  const ad = normalizeSegment(machine.machineName || 'MAKINE', 80);
  const gtip = normalizeSegment(machine.gtipNo || '', 20);
  return [sira, ad, gtip].filter(Boolean).join('_');
}

function machineFolderRel(identity, machine, listType) {
  return [certificateFolderRel(identity), machineListRoot(listType), machineFolderName(machine)].join('/');
}

function absOf(relPath) {
  return path.join(BASE_DIR, relPath);
}

function urlOf(relPath) {
  return `${URL_BASE}/${relPath.split('/').map(encodeURIComponent).join('/')}`;
}

// ────────── Cloudinary folder prefix ──────────
// Cloudinary'de "klasör" fiziksel değil, public_id prefix'idir.
// Prefix: tesvik-evrak/{folderRel} (ROOT_LABEL zaten folderRel içinde)
const CLOUDINARY_ROOT_PREFIX = 'tesvik-evrak';

function cloudinaryFolder(folderRel) {
  return `${CLOUDINARY_ROOT_PREFIX}/${folderRel}`;
}

// ════════════════════════════════════════════════════════════════
// 📁 Belge klasör yapısını oluştur (idempotent)
// ════════════════════════════════════════════════════════════════
async function ensureCertificateStructure(identity) {
  const rel = certificateFolderRel(identity);
  const provider = getProvider();

  if (provider === 'cloudinary') {
    // Cloudinary'de fiziksel klasör oluşturmaya gerek yok — sadece meta döndür
    return {
      folderPath: rel,
      absPath: null,
      provider: 'cloudinary',
      shareUrl: null // Cloudinary'de folder-seviye share URL yok
    };
  }

  // Local fallback
  const abs = absOf(rel);
  await fs.ensureDir(abs);
  for (const sub of CERT_SUBFOLDERS) {
    await fs.ensureDir(path.join(abs, sub));
  }
  return { folderPath: rel, absPath: abs, provider: 'local', shareUrl: urlOf(rel) };
}

// ════════════════════════════════════════════════════════════════
// 📁 Makine klasör yapısını oluştur (belge yapısı yoksa onu da kurar)
// ════════════════════════════════════════════════════════════════
async function ensureMachineStructure(identity, machine, listType) {
  await ensureCertificateStructure(identity);
  const rel = machineFolderRel(identity, machine, listType);
  const provider = getProvider();

  if (provider === 'cloudinary') {
    return {
      folderPath: rel,
      absPath: null,
      provider: 'cloudinary',
      shareUrl: null
    };
  }

  // Local fallback
  const abs = absOf(rel);
  await fs.ensureDir(abs);
  for (const sub of MACHINE_SUBFOLDERS) {
    await fs.ensureDir(path.join(abs, sub));
  }
  return { folderPath: rel, absPath: abs, provider: 'local', shareUrl: urlOf(rel) };
}

// ════════════════════════════════════════════════════════════════
// 💾 Buffer'ı kaydet — Cloudinary veya local disk
// ════════════════════════════════════════════════════════════════
async function saveBuffer({ folderRel, documentTypeFolder = 'Diger', originalName, buffer, mimeType = '' }) {
  // multer dosya adını latin1 çözüyor: "Güncel İmza Sirküleri.pdf" kayda "GÃ¼ncel Ä°mza
  // SirkÃ¼leri.pdf" olarak giriyordu (müşteri ekran görüntüsü, 16.09.2026). Ad burada bir kez
  // onarılır; hem depodaki dosya adı hem de kayda yazılan görünen ad düzgün olur.
  const ad = dosyaAdiDuzelt(originalName);
  const provider = getProvider();

  if (provider === 'cloudinary') {
    return _saveToCloudinary({ folderRel, documentTypeFolder, originalName: ad, buffer, mimeType });
  }

  return _saveToLocal({ folderRel, documentTypeFolder, originalName: ad, buffer });
}

// Cloudinary'de hangi tür? Resimler 'image' (önizleme/dönüşüm oradan geliyor), BELGELER 'raw'.
//
// Müşteri (16.09.2026, İşlem & Evrak): "evrak indirmeye çalışırken 'Dosya indirilemedi.' hatası".
// Ölçüldü: 'auto' ile yüklenen PDF Cloudinary'de image türünde saklanıyor ve hesapta PDF teslimatı
// kapalı olduğu için o adres 401 dönüyor (aynı talepteki JPEG 200 dönüyordu). Belge Takip modülü
// baştan beri raw kullanıyor; oradaki 912 dosya sorunsuz iniyor. Ölçüt bu yüzden uzantı.
const RESIM_UZANTILARI = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.svg'];
function cloudinaryKaynakTipi(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return RESIM_UZANTILARI.includes(ext) ? 'image' : 'raw';
}

// 📏 Cloudinary public_id en fazla 255 karakter. Klasör = firma + belge + liste + makine adı + evrak türü;
// uzun firma/makine adında dosya adı da uzunsa sınır aşılıyor ve yükleme reddediliyordu. Müşteri
// (23.10.2026): ARMİN GRUP … / "Çapak Alma Makinesi{Aksesuarları ile birlikte komple}" klasöründe
// "645A2AA3-CAC7-4A3F-9E66-9460F6C0E724~24254915" adlı dosya 260 karaktere çıktı → "Dosya yüklenemedi";
// adı kısaltınca (233 karakter) yüklendi. Önce dosya adı, yetmezse klasör kısaltılır. Kayıttaki
// görünen ad değişmez (originalName); kimlik yalnız depodaki anahtardır. Parçalı yüklemede eklenen
// ".parca-001" / manifest son eki için pay bırakılır.
const PUBLIC_ID_SINIRI = 230;
function publicIdKur(folder, stem, sonek) {
  let klasor = String(folder);
  let ad = String(stem || 'dosya');
  const boy = () => `${klasor}/${ad}${sonek}`.length;
  if (boy() > PUBLIC_ID_SINIRI) {
    ad = ad.slice(0, Math.max(12, ad.length - (boy() - PUBLIC_ID_SINIRI))).replace(/[._-]+$/g, '') || 'dosya';
  }
  if (boy() > PUBLIC_ID_SINIRI) {
    klasor = klasor.slice(0, klasor.length - (boy() - PUBLIC_ID_SINIRI)).replace(/[/._-]+$/g, '');
  }
  return `${klasor}/${ad}${sonek}`;
}

// ─── Cloudinary upload ───
async function _saveToCloudinary({ folderRel, documentTypeFolder, originalName, buffer, mimeType = '' }) {
  ensureCloudinaryInit();

  const fileName = normalizeFileName(originalName);
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext);
  const folder = cloudinaryFolder([folderRel, documentTypeFolder].join('/'));
  const kaynakTipi = cloudinaryKaynakTipi(fileName);
  const timestamp = Date.now();

  // 🧩 Cloudinary planı dosya başına 10 MiB kabul ediyor (müşteri, 21.09.2026: "File size too large.
  // Got 20231360. Maximum is 10485760"). Sınırı aşan dosya parçalı saklanır; kayda manifest adresi girer,
  // bulutDosyasiniIndir/deleteFile onu tanır (utils/parcaliDosya).
  if (buffer.length > parcaliDosya.TEK_DOSYA_SINIRI) {
    const sonuc = await parcaliDosya.bufferdanYukle(buffer, {
      tabanPid: publicIdKur(folder, stem, `_${timestamp}${ext}`),
      tekYukle: () => { throw new Error('beklenmeyen tek parça yükleme'); },
      mimeType,
      ad: originalName
    });
    const relPath = [folderRel, documentTypeFolder, fileName].join('/');
    return {
      fileName,
      filePath: relPath,
      relPath,
      fileUrl: sonuc.secure_url,
      providerFileId: sonuc.public_id,
      provider: 'cloudinary'
    };
  }

  // Cloudinary upload (buffer → stream)
  const result = await new Promise((resolve, reject) => {
    // raw dosyada uzantı public_id'nin parçasıdır: adres .pdf ile biter, içerik tipi ve
    // indirilen dosyanın adı doğru olur.
    const publicId = kaynakTipi === 'image'
      ? publicIdKur(folder, stem, `_${timestamp}`)
      : publicIdKur(folder, stem, `_${timestamp}${ext}`);

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        resource_type: kaynakTipi,
        overwrite: false,
        folder: undefined, // public_id içinde zaten folder var
        use_filename: true,
        unique_filename: true
      },
      (error, result) => {
        if (error) {
          console.error('🚨 [storageService] Cloudinary upload hatası:', error.message);
          reject(error);
        } else {
          resolve(result);
        }
      }
    );

    uploadStream.end(buffer);
  });

  const relPath = [folderRel, documentTypeFolder, fileName].join('/');

  return {
    fileName,
    filePath: relPath, // DB'de saklanan göreli yol (uyumluluk)
    relPath,
    fileUrl: result.secure_url, // ✅ Cloudinary tam URL
    providerFileId: result.public_id, // Cloudinary public_id (silme için)
    provider: 'cloudinary'
  };
}

// ─── Local disk upload (orijinal mantık) ───
async function _saveToLocal({ folderRel, documentTypeFolder, originalName, buffer }) {
  const targetDirRel = [folderRel, documentTypeFolder].join('/');
  const targetDirAbs = absOf(targetDirRel);
  await fs.ensureDir(targetDirAbs);

  let fileName = normalizeFileName(originalName);
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext);
  let counter = 1;
  while (await fs.pathExists(path.join(targetDirAbs, fileName))) {
    counter += 1;
    fileName = `${stem}_${counter}${ext}`;
  }

  const fileAbs = path.join(targetDirAbs, fileName);
  await fs.writeFile(fileAbs, buffer);
  const relPath = [targetDirRel, fileName].join('/');
  return {
    fileName,
    filePath: fileAbs,
    relPath,
    fileUrl: urlOf(relPath),
    providerFileId: '',
    provider: 'local'
  };
}

// ════════════════════════════════════════════════════════════════
// 🗑️ Dosya sil — Cloudinary veya local
// ════════════════════════════════════════════════════════════════
async function deleteFile(doc) {
  const provider = getProvider();

  if (provider === 'cloudinary' || doc.providerFileId) {
    // Cloudinary'den sil (providerFileId = public_id)
    if (doc.providerFileId) {
      try {
        ensureCloudinaryInit();
        // destroy 'auto' desteklemez; tür public_id'deki uzantıdan çıkarılır.
        // Parçalı (10 MiB üstü) dosyada parçalar da silinir.
        if (parcaliDosya.manifestMi(doc.providerFileId)) {
          await parcaliDosya.sil(doc.providerFileId);
        } else {
          await cloudinary.uploader.destroy(doc.providerFileId, { resource_type: cloudinaryKaynakTipi(doc.providerFileId) });
        }
        console.log('☁️  [storageService] Cloudinary dosya silindi:', doc.providerFileId);
      } catch (err) {
        console.warn('⚠️ [storageService] Cloudinary silme hatası (devam ediliyor):', err.message);
      }
    }
    return;
  }

  // Local disk'ten sil
  if (doc.filePath) {
    try {
      const abs = path.isAbsolute(doc.filePath) ? doc.filePath : absOf(doc.filePath);
      const base = path.resolve(BASE_DIR);
      if (abs && kokIcindemi(base, abs) && (await fs.pathExists(abs))
        && kokIcindemi(await fs.realpath(base), await fs.realpath(abs))) {
        await fs.remove(abs);
      }
    } catch (err) {
      console.warn('⚠️ [storageService] Dosya silinemedi:', err.message);
    }
  }
}

// ════════════════════════════════════════════════════════════════
// 📥 Dosya indir/serve — Cloudinary ise redirect, local ise sendFile
// ════════════════════════════════════════════════════════════════
function kokIcindemi(base, dosya) {
  const goreli = path.relative(path.resolve(base), path.resolve(dosya));
  return !!goreli && goreli !== '..' && !goreli.startsWith(`..${path.sep}`) && !path.isAbsolute(goreli);
}

function isCloudinaryUrl(url) {
  try {
    const adres = new URL(url);
    return ['https:', 'http:'].includes(adres.protocol) && adres.hostname === 'res.cloudinary.com'
      && !adres.port && !adres.username && !adres.password
      && /^\/[^/]+\/(image|raw|video)\/(upload|private|authenticated)\/.+/.test(adres.pathname);
  } catch { return false; }
}

async function serveFile(doc, res, { buluttanIndir = bulutDosyasiniIndir } = {}) {
  const gorunenAd = dosyaAdiDuzelt(doc.originalName || doc.fileName || 'dosya');

  // Bulut dosyası YÖNLENDİRİLMEZ, sunucuda indirilip akıtılır.
  //
  // Müşteri (16.09.2026, İşlem & Evrak → "Firmadan Gelen Evraklar"): "evrak indirmeye çalışırken
  // böyle bir hata alıyorum" → "Dosya indirilemedi." Ölçüldü (canlı veri): o talebin 6 dosyasından
  // 5 PDF'inin doğrudan Cloudinary adresi 401, JPEG'i 200 dönüyor. Sebep, 'auto' ile yüklenen
  // PDF'in image türünde saklanması ve hesabın PDF teslimatını kısıtlaması — mail eklerindeki
  // sorunun aynısı. Yetkili indirme API'si → imzalı adres → ham adres sırası bu kısıtı aşıyor.
  if (isCloudinaryUrl(doc.fileUrl)) {
    const indirilen = await buluttanIndir(doc.fileUrl, doc.mimeType);
    if (!indirilen) {
      return res.status(502).json({
        success: false,
        message: 'Dosya bulut depodan alınamadı. Tekrar deneyin; sorun sürerse dosyayı yeniden yükleyin.'
      });
    }
    res.setHeader('Content-Type', doc.mimeType || indirilen.contentType || 'application/octet-stream');
    res.setHeader('Content-Length', indirilen.buffer.length);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(gorunenAd)}`);
    return res.send(indirilen.buffer);
  }

  // Local disk dosyası
  const abs = doc.filePath
    ? (path.isAbsolute(doc.filePath) ? doc.filePath : absOf(doc.filePath))
    : '';
  const base = path.resolve(BASE_DIR);

  if (!abs || !kokIcindemi(base, abs)) {
    return res.status(403).json({ success: false, message: 'Yetkisiz dosya erişimi.' });
  }
  if (!(await fs.pathExists(abs))) {
    return res.status(404).json({
      success: false,
      message: 'Dosya sunucuda bulunamadı. Sunucu yeniden başlatıldığında eski dosyalar silinmiş olabilir.'
    });
  }
  const gercekYol = await fs.realpath(abs);
  if (!kokIcindemi(await fs.realpath(base), gercekYol)) {
    return res.status(403).json({ success: false, message: 'Yetkisiz dosya erişimi.' });
  }
  return res.download(gercekYol, gorunenAd);
}

uyarUcucuDepolama();

// ────────── Cloudinary adresinden dosya indirme ──────────
//
// 'auto' ile yüklenen PDF'ler Cloudinary'de 'image' türünde saklanıyor ve hesap ayarı PDF teslimatını
// kısıtladığı için DOĞRUDAN adres 401 dönüyor. Adres nodemailer'a `path` olarak verilince tüm mail
// gönderimi düşüyordu (müşteri, İşlem & Evrak: "Mail gönderilemedi. Lütfen SMTP ayarlarını ..." —
// sebep SMTP değil, ekti). Önce yetkili indirme API'si, sonra imzalı adres, en son ham adres denenir.

// "https://res.cloudinary.com/<bulut>/<tür>/<teslim>/[s--imza--/][v123/]<public_id>[.<uzantı>]"
function cloudinaryUrlCoz(url) {
  const m = String(url || '').match(/^https?:\/\/res\.cloudinary\.com\/[^/]+\/(image|raw|video)\/(upload|private|authenticated)\/(.+)$/);
  if (!m) return null;
  const [, resourceType, deliveryType, kalan] = m;
  let parcalar = kalan.split('?')[0].split('/').filter(Boolean);
  if (parcalar[0] && parcalar[0].startsWith('s--')) parcalar = parcalar.slice(1);
  const surum = parcalar.findIndex((p) => /^v\d+$/.test(p));
  if (surum >= 0) parcalar = parcalar.slice(surum + 1);
  let yol = parcalar.join('/');
  try { yol = decodeURIComponent(yol); } catch (_) { /* kodlanmamış adres */ }
  if (!yol) return null;
  // raw dosyada uzantı public_id'nin parçası; image/video'da biçimdir
  if (resourceType === 'raw') return { resourceType, deliveryType, publicId: yol, format: '' };
  const nokta = yol.lastIndexOf('.');
  if (nokta > yol.lastIndexOf('/') + 1) {
    return { resourceType, deliveryType, publicId: yol.slice(0, nokta), format: yol.slice(nokta + 1) };
  }
  return { resourceType, deliveryType, publicId: yol, format: '' };
}

/** Cloudinary adresindeki dosyayı indirir → { buffer, contentType } | null (sebep loglanır). */
async function bulutDosyasiniIndir(url, mimeType = '') {
  if (!isCloudinaryUrl(url)) return null;
  const kimlik = cloudinaryUrlCoz(url);
  ensureCloudinaryInit();
  // Parçalı (10 MiB üstü) dosya: adres manifesti gösteriyor, parçalar birleştirilir
  if (parcaliDosya.manifestMi(url)) {
    const birlesik = await parcaliDosya.indir(kimlik?.publicId, url);
    return birlesik ? { buffer: birlesik.buffer, contentType: mimeType || birlesik.contentType } : null;
  }
  const adaylar = [];
  if (kimlik) {
    const secenek = { resource_type: kimlik.resourceType, type: kimlik.deliveryType };
    try { adaylar.push(cloudinary.utils.private_download_url(kimlik.publicId, kimlik.format, secenek)); } catch (_) { /* yoksay */ }
    try { adaylar.push(cloudinary.url(kimlik.publicId, { ...secenek, format: kimlik.format || undefined, secure: true, sign_url: true })); } catch (_) { /* yoksay */ }
  }
  if (/^https?:\/\//.test(String(url || ''))) adaylar.push(url);

  const sebepler = [];
  for (const aday of adaylar) {
    try {
      const r = await cloudinaryYanitiniAl(aday);
      if (!r) { sebepler.push('gecersiz-yonlendirme'); continue; }
      if (r.ok) {
        return {
          buffer: Buffer.from(await r.arrayBuffer()),
          contentType: mimeType || r.headers.get('content-type') || 'application/octet-stream'
        };
      }
      sebepler.push(String(r.status));
    } catch (e) {
      sebepler.push(e && e.message ? e.message.slice(0, 60) : 'fetch-hatasi');
    }
  }
  console.error('🚨 [storageService] bulut dosyası alınamadı:', sebepler.join(' | ') || 'aday-yok');
  return null;
}

async function cloudinaryYanitiniAl(adres) {
  let sonraki = String(adres);
  for (let i = 0; i < 5; i += 1) {
    const url = new URL(sonraki);
    if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password
      || !['res.cloudinary.com', 'api.cloudinary.com'].includes(url.hostname)) return null;
    const yanit = await fetch(url.href, { redirect: 'manual', signal: AbortSignal.timeout(25000) });
    if (![301, 302, 303, 307, 308].includes(yanit.status)) return yanit;
    const konum = yanit.headers.get('location');
    if (!konum) return null;
    sonraki = new URL(konum, url).href;
    await yanit.body?.cancel();
  }
  return null;
}

module.exports = {
  publicIdKur, PUBLIC_ID_SINIRI,
  uyarUcucuDepolama,
  BASE_DIR,
  URL_BASE,
  ROOT_LABEL,
  CERT_SUBFOLDERS,
  MACHINE_SUBFOLDERS,
  getProvider,
  isCloudinaryConfigured,
  isCloudinaryUrl,
  normalizeSegment,
  normalizeFileName,
  certificateFolderRel,
  machineListRoot,
  machineFolderName,
  machineFolderRel,
  ensureCertificateStructure,
  ensureMachineStructure,
  saveBuffer,
  deleteFile,
  serveFile,
  urlOf,
  absOf,
  cloudinaryUrlCoz,
  bulutDosyasiniIndir,
  cloudinaryKaynakTipi
};
