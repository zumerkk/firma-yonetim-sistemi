// 🧩 İŞLEM VE EVRAK YÖNETİMİ SERVİSİ
// Mevcut teşvik-makine altyapısını yeniden kullanır: upload token, dosya deposu, SMTP.
// Buradaki fark: kapsam BELGE değil, FİRMA + İŞLEM TÜRÜ (ör. ETUYS yetkilendirme).

const path = require('path');
const fs = require('fs');
const IslemTalebi = require('../../models/IslemTalebi');
const IslemTuru = require('../../models/IslemTuru');
const Firma = require('../../models/Firma');
const tokenService = require('../tesvikMakine/uploadTokenService');
const storageService = require('../tesvikMakine/storageService');
const { dosyaAdiDuzelt } = require('../../utils/dosyaAdiKodlama');
const mailService = require('../tesvikMakine/mailService');
const { mailIcerigi, htmlMi, htmlTemizle } = require('../../utils/mailHtml');
const { ornekDosyalari, ornekDosyayiSec } = require('../../utils/islemEvrakOrnekleri');
const engine = require('../tesvikMakine/mailTemplateEngine');
const { DEFAULT_SIGNATURE } = require('../../constants/tesvikMakineMail');
const { gonderimiYurut, smtpSonucu, ozet } = require('../mailGonderimKaydi');

const KLASOR_KOKU = 'Islem_Evrak';

function getSignature() {
  const s = process.env.MAIL_SIGNATURE;
  if (s && s.trim()) return s.replace(/\\n/g, '\n');
  return DEFAULT_SIGNATURE;
}

// Talebin evrak klasörü: Islem_Evrak/<Firma>/<İşlem>-<talepId>
function talepKlasoru(talep) {
  const firma = storageService.normalizeSegment(talep.firmaAdi || 'Firma');
  const islem = storageService.normalizeSegment(talep.islemTuruAdi || 'Islem');
  return [KLASOR_KOKU, firma, `${islem}-${String(talep._id).slice(-6)}`].join('/');
}

// Şablon (işlem türü) örnek dosyalarının klasörü: Islem_Evrak/_Sablonlar/<İşlem>
// Talep klasöründen AYRI: bu dosyalar tek bir talebe değil türe ait, her yeni
// talebe kopyalanıp firmaya gönderiliyorlar.
function sablonKlasoru(turAd) {
  return [KLASOR_KOKU, '_Sablonlar', storageService.normalizeSegment(turAd || 'Islem')].join('/');
}

// 🔗 Public yükleme linki — makine/ara-kontrol ile aynı biçim ("<önek>-<kısa kod>")
// Bu modülün firma sayfası /evrak/:token (AppRouter). Teşvik-makine'nin /upload/tesvik
// yolu kullanılırsa firma yanlış sayfaya düşer ve "Bağlantı geçersiz" hatası alır.
const PUBLIC_ROUTE = '/evrak';

async function ensureUploadLink(talep, { days } = {}) {
  const onek = storageService.normalizeSegment(talep.islemTuruAdi || 'islem').slice(0, 12);
  // Geçerli token aynen kullanılır: işlem türü adı sonradan düzenlense de gitmiş link yaşamalı.
  if (tokenService.korunmaliMi(talep.uploadToken, talep.uploadTokenExpiresAt)) {
    return tokenService.buildUploadLink(talep.uploadToken, PUBLIC_ROUTE);
  }
  talep.uploadToken = tokenService.generateToken(onek);
  talep.uploadTokenExpiresAt = tokenService.computeExpiry(days);
  await talep.save();
  return tokenService.buildUploadLink(talep.uploadToken, PUBLIC_ROUTE);
}

// Evrak adı karşılaştırma anahtarı: büyük/küçük harf, boşluk ve noktalama farkını yok sayar
// ("İmza Sirküleri" ≡ "imza sirkuleri"). Varyant/şablon değişiminde aynı evrakı tanımak için.
const evrakAnahtari = (ad) => String(ad || '')
  .toLocaleUpperCase('tr-TR')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Z0-9]/g, '');

/**
 * 🔔 Firmadan evrak gelince kime haber verilecek?
 *
 * Müşteri (29.09.2026): "Takibi yapan'a düşürtebilir miyiz? Takibi yapan atanmamışsa,
 * maili kim gönderdi ise ona düşsün." Eskiden tek bir ortak adrese (UPLOAD_NOTIFY_EMAIL,
 * bilgi@gmplanlama.com) gidiyordu; kimse sahiplenmiyordu.
 *
 * Sıra: Belge Takip'teki takibi yapan → maili gönderen → talebi açan → (hiçbiri yoksa) ortak adres.
 * @returns {Promise<{ kullaniciIdleri: string[], adresler: string[] }>}
 */
async function yuklemeBildirimAlicilari(talep) {
  const DosyaTakip = require('../../models/DosyaTakip');
  const User = require('../../models/User');
  const kimlik = (v) => (v ? String(v._id || v) : '');
  let hedefIdler = [];

  // Takibi yapan birden fazla kişi olabilir (müşteri, 13.10.2026) — hepsine haber gider
  if (talep.dosyaTakip) {
    const takip = await DosyaTakip.findById(talep.dosyaTakip)
      .select('muraacatSonrasi.takibiYapanPersonel muraacatSonrasi.ekTakipEdenler').lean();
    hedefIdler = require('../dosyaTakip/takipEdenler').takipEdenIdleri(takip);
  }
  if (!hedefIdler.length && kimlik(talep.sonMailGonderen)) hedefIdler = [kimlik(talep.sonMailGonderen)];
  if (!hedefIdler.length && kimlik(talep.olusturanKullanici)) hedefIdler = [kimlik(talep.olusturanKullanici)];

  const kullaniciIdleri = hedefIdler;
  let adresler = [];
  if (hedefIdler.length) {
    const kisiler = await User.find({ _id: { $in: hedefIdler } }).select('email').lean();
    adresler = kisiler.map((k) => k.email).filter(Boolean);
  }
  if (!adresler.length) {
    const ortak = process.env.UPLOAD_NOTIFY_EMAIL || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
    if (ortak) adresler = [ortak];
  }
  return { kullaniciIdleri, adresler };
}

// 🔎 Public yükleme: token → talep
async function resolveByToken(token, { kaldirmaKayitlari = false } = {}) {
  if (!token) return null;
  const talep = await IslemTalebi.findOne({ uploadToken: token, aktif: true })
    .select(kaldirmaKayitlari ? '+evrakTalepBaglantiOzeti +musterininKaldirdigiEvraklar' : '+evrakTalepBaglantiOzeti');
  if (!talep) return null;
  if (tokenService.isExpired(talep.uploadTokenExpiresAt)) return { expired: true };
  if (talep.evrakTalepSistemi) {
    if (talep.evrakTalepPasif || !talep.evrakTalepYayinda || !talep.dosyaTakip) return null;
    const dosya = await require('../../models/DosyaTakip').findOne({
      _id: talep.dosyaTakip, firma: talep.firma, aktif: { $ne: false }, 'evrakTalepBaglantisi.aktif': true
    }).select('+evrakTalepBaglantisi.token');
    if (!dosya?.evrakTalepBaglantisi?.token) return null;
    const ozet = require('node:crypto').createHash('sha256').update(dosya.evrakTalepBaglantisi.token).digest('hex');
    if (ozet !== talep.evrakTalepBaglantiOzeti) return null;
    talep.$locals.evrakTalepPublicToken = token;
  }
  return { talep };
}

// 🔗 Firmaya özel Google Form bağlantısı
// Müşteri: "Google Forms linkini koyabilirsek ek gibi çok iyi olur ... otomatik
// olarak ilişkin firmaya ait olsun."
// Google Forms'ta firma başına ayrı form açmak yerine TEK form kullanılır ve link
// her firma için ön-doldurulmuş üretilir (Forms'un "pp_url" ön-dolgu biçimi). Böylece
// e-tabloya düşen her yanıt satırında firma bilgisi hazır gelir, elle eşleştirme
// gerekmez. Form tanımlı değilse boş string döner ve mail gövdesindeki satır düşer.
function formLinkiUret(sablon, talep, firma) {
  const temel = String(sablon?.googleFormUrl || '').trim();
  if (!temel) return '';

  const alanlar = sablon?.googleFormAlanlari || [];
  if (!alanlar.length) return temel;

  const kaynaklar = {
    firmaAdi: talep?.firmaAdi || firma?.tamUnvan || '',
    vergiNoTC: firma?.vergiNoTC || '',
    firmaEmail: talep?.firmaEmail || firma?.firmaEmail || '',
    islemAdi: talep?.islemTuruAdi || ''
  };

  const parcalar = [];
  for (const alan of alanlar) {
    const anahtar = String(alan?.entryId || '').trim();
    const deger = kaynaklar[alan?.kaynak];
    if (!anahtar || !deger) continue;
    parcalar.push(`${encodeURIComponent(anahtar)}=${encodeURIComponent(deger)}`);
  }
  if (!parcalar.length) return temel;

  // Forms paylaşım linkleri çoğu zaman ?usp=sf_link taşır. Kendi usp=pp_url'imizi
  // eklemeden önce onu ayıklıyoruz; iki usp parametresi bırakmak çalışır ama kirli.
  const [yol, sorgu = ''] = temel.split('?');
  const kalanSorgu = sorgu
    .split('&')
    .filter((p) => p && !p.startsWith('usp='))
    .join('&');
  const onek = kalanSorgu ? `${yol}?${kalanSorgu}&` : `${yol}?`;
  return `${onek}usp=pp_url&${parcalar.join('&')}`;
}

// "Mailde iste" işaretli evraklar. İşareti kaldırılan evrak firmadan İSTENMİYOR demektir: maile yazılmaz,
// örneği eklenmez, listedeki "gelen/istenen" sayacına girmez.
function maildeIstenenler(evraklar) {
  return (evraklar || []).filter((e) => e && e.zorunlu !== false);
}

// Maile eklenebilecek örnek dosyalar: yalnız mailde istenen evrakların örnekleri.
// Müşteri (21.09.2026): "Sisteme örneği yüklenmiş bir evrağı mailde istemesek bile, o örnek dosya maile
// ek olarak gitmeye devam ediyor. İstenmeyen evrakların örnekleri maile eklenmemeli."
function ekliOrnekler(evraklar) {
  return maildeIstenenler(evraklar)
    .filter((e) => ornekDosyalari(e).length);
}

// Belge Takip'ten tür seçilmeden açılan evrak talebinin türü (talepOlustur) — maili sabit düzenle üretilir.
const BELGE_TAKIP_VARSAYILAN_TURU = 'Yeni Belge Talebi';

// Belge Takip'ten açılan talepte mail gövdesi sabit düzenle mi, türün şablon metniyle mi üretilir?
// 23.09.2026 (aa5541f): Belge Takip'teki "Yeni Evrak Talebi" tür sormadan Yeni Belge Talebi ile açılıyor,
// maili "Teşvik Belgesi … Talebi ile ilgili olarak" diye başlayan sabit düzenle üretiliyordu. 28.10.2026'da
// tür seçimi geri geldi ama sabit düzen HER türe uygulanmaya devam etti. Müşteri (02.11.2026, Teşvik Kapama
// Tamamlama Vizesi şablonunun ekran görüntüsüyle): "1. deki metin nedense evrak hazırlık sırasında gelmiyor".
// Artık şablonunda mail metni olan tür kendi metniyle gelir (İşlem & Evrak sayfasındakiyle aynı). Sabit düzen
// yalnız Yeni Belge Talebi'nde (müşterinin 23.09'da istediği biçim) ve metni boş bırakılmış türlerde kalır.
function belgeTakipSabitDuzeniMi(talep, sablon) {
  if (!talep.dosyaTakip) return false;
  if (!String(sablon?.mailGovdesi || '').trim()) return true;
  return String(talep.islemTuruAdi || '').trim() === BELGE_TAKIP_VARSAYILAN_TURU;
}

// "Talep metni" (evrak listesinin altındaki serbest metin) hitap satırının ("Sayın … Yetkilisi,") hemen
// altına girer; şablon hitapla başlamıyorsa en üste. Eskiden hep en üste, hitabın ÖNÜNE yazılıyordu.
function talepMetniniEkle(govde, talepMetni) {
  const ek = String(talepMetni || '').trim();
  const metin = String(govde || '');
  if (!ek) return metin;
  if (!/^\s*say[ıi]n\b/i.test(metin)) return `${ek}\n\n${metin}`;
  const satirSonu = metin.indexOf('\n');
  if (satirSonu === -1) return `${metin}\n\n${ek}`;
  // Hitaptan sonraki boş satırlar atılır, metnin kendi girintisi korunur
  const kalan = metin.slice(satirSonu).replace(/^\s*\n/, '');
  return `${metin.slice(0, satirSonu)}\n\n${ek}\n\n${kalan}`;
}

// ✉️ Mail metnini işlem türü/varyant şablonundan üret (placeholder'lar doldurulur)
function mailOlustur({ talep, sablon, uploadLink, firma, dosyaTakip }) {
  // Müşteri: "tikleri kaldırınca mailde otomatik silinsin, (opsiyonel) yazmak yerine."
  // İşareti kaldırılan evrak firmadan İSTENMİYOR demektir; maile hiç yazılmaz.
  const secililer = maildeIstenenler(talep.istenenEvraklar);
  const evrakListesi = secililer.length
    ? secililer
      .map((e, i) => `${i + 1}. ${e.ad}${e.aciklama ? ` — ${e.aciklama}` : ''}`)
      .join('\n')
    // Boş liste sessizce gitmesin: maili düzenleyen kişi durumu görsün
    : '(İşaretli evrak yok — evrak listesinden istenecekleri işaretleyin.)';

  const data = {
    firmaAdi: talep.firmaAdi || '',
    islemAdi: talep.islemTuruAdi || '',
    varyant: talep.varyantAd || '',
    evrakListesi,
    uploadLink: uploadLink || '',
    formLink: formLinkiUret(sablon, talep, firma),
    imza: getSignature(),
    tarih: new Date().toLocaleDateString('tr-TR'),
    // Belge Takip'ten açılan talepte firmaya giden belge no (ytbNo). DT… takip no iç kimlik: müşteri
    // (15.09.2026) "firmanın görmesine gerek yok" dediği için yer tutucusu yok.
    belgeNo: String(dosyaTakip?.ytbNo || '').trim()
  };

  const konu = konuyuIsle(sablon.mailKonusu || '{islemAdi} — Evrak Talebi ({firmaAdi})', data);
  if (belgeTakipSabitDuzeniMi(talep, sablon)) {
    const referans = [dosyaTakip?.ytbNo, dosyaTakip?.takipId].filter(Boolean).join(' / ');
    const govde = [
      `Sayın ${talep.firmaAdi || ''} Yetkilisi,`,
      `Teşvik Belgesi${referans ? ` ${referans}` : ''} Talebi ile ilgili olarak talep edilen evraklar aşağıdaki gibidir.`,
      talep.talepMetni || '',
      'Hazırlanan evrakların taramalarını aşağıdaki bağlantı üzerinden (farklı zamanlarda yükleme yapabilirsiniz) tarafımıza iletmenizi rica ederiz:',
      uploadLink || '', evrakListesi, 'İyi çalışmalar dileriz.',
      GM_IMZA
    ].filter(Boolean).join('\n\n');
    return { konu, govde, data };
  }
  const sablonMetni = String(sablon.mailGovdesi || '').trim() ? sablon.mailGovdesi : VARSAYILAN_GOVDE;
  const govde = talepMetniniEkle(sablonMetniniIsle(sablonMetni, data), talep.talepMetni);
  return { konu, govde, data };
}

// 🔁 Devam maili — müşteri (09.10.2026): "Firmaya mail gönderdiğimiz maili aynı link üzerinden 2. bir
// şekilde devam maili gibi devam edebileceğimiz bir sistem ... Firma evrak gönderince eksik veya yanlış
// yüklese de işlem tamamlanıyor, biz aynı maili tekrar revize edip aynı link üzerinden gönderebilirsek."
// Yalnız henüz gelmemiş evraklar (personelin "eksik/hatalı" işaretledikleri notlarıyla birlikte) yazılır;
// bağlantı ilk maildekiyle aynıdır (token asla yenilenmez). Metin gönderilmeden önce düzenlenebilir.
const GM_IMZA = 'Genel Müşavirlik ve İşletmecilik Ltd. Şti.\nGM Planlama Yatırım Danışmanlık San. ve Tic. Ltd. Şti.';

function bekleyenEvraklar(talep) {
  return maildeIstenenler(talep.istenenEvraklar).filter((e) => !e.geldiMi);
}

function devamMailiOlustur({ talep, sablon = {}, uploadLink }) {
  const bekleyenler = bekleyenEvraklar(talep);
  const evrakListesi = bekleyenler.length
    ? bekleyenler.map((e, i) => {
      const not = e.tekrarIstemeTarihi && e.tekrarIstemeNotu ? ` — ${e.tekrarIstemeNotu}` : '';
      const durum = e.tekrarIstemeTarihi ? ' (eksik / hatalı iletildi)' : '';
      return `${i + 1}. ${e.ad}${durum}${not}`;
    }).join('\n')
    : '(Bekleyen evrak yok — gelen evraklarda "Eksik / Hatalı" işaretleyin ya da evrak listesine yeni satır ekleyin.)';

  const ilkMail = (talep.mailGecmisi || []).find((m) => m.tur === 'ilk');
  const ilkKonu = ilkMail?.konu || talep.mailKonusu
    || konuyuIsle(sablon.mailKonusu || '{islemAdi} — Evrak Talebi ({firmaAdi})', {
      islemAdi: talep.islemTuruAdi || '', firmaAdi: talep.firmaAdi || '', varyant: talep.varyantAd || ''
    });
  const ilkTarih = (ilkMail?.tarih || talep.sonMailTarihi) ? new Date(ilkMail?.tarih || talep.sonMailTarihi).toLocaleDateString('tr-TR') : '';
  const konu = `${String(ilkKonu).replace(/\s*—\s*Eksik \/ Hatalı Evraklar$/, '')} — Eksik / Hatalı Evraklar`;
  const govde = [
    `Sayın ${talep.firmaAdi || ''} Yetkilisi,`,
    `${ilkTarih ? `${ilkTarih} tarihli mailimizle` : 'Daha önce'} talep ettiğimiz evraklardan aşağıdakiler henüz iletilmemiş ya da eksik / hatalı iletilmiştir:`,
    evrakListesi,
    'Evrakları daha önce paylaştığımız AYNI bağlantı üzerinden yükleyebilirsiniz:',
    uploadLink || '',
    'İyi çalışmalar dileriz.',
    talep.dosyaTakip ? GM_IMZA : getSignature()
  ].filter(Boolean).join('\n\n');
  return { konu, govde, bekleyenSayisi: bekleyenler.length };
}

/**
 * Şablon gövdesini veriyle doldurur. Belge Takip › Firma Maili de AYNI işlevi kullanır
 * (müşteri, 21.09.2026: "İki alanda da birebir aynı şablonun kullanılması isteniyor").
 *
 * Motor, değeri boş olan placeholder'ı bilerek yerinde bırakır ("{x}" görünür kalsın
 * ki eksik veri fark edilsin). Ama Google Form opsiyonel: tanımlı değilse mailde
 * "{formLink}" yazması hata gibi durur. Bu yüzden yalnız bu satırı şablondan
 * render ÖNCESİ düşürüyoruz; diğer placeholder'ların uyarı davranışı bozulmuyor.
 * KURAL: {formLink} form tanımlı değilse, o placeholder'ın GEÇTİĞİ SATIRIN TAMAMI
 * düşer — böylece "Formu doldurun: {formLink}" gibi açıklamalı satırlar da temiz
 * kaybolur. Bu yüzden {formLink} kendi satırında yazılmalı; aynı satıra {uploadLink}
 * konursa o da düşer. (Arayüzdeki yardım metni bunu söylüyor.)
 */
function sablonMetniniIsle(sablonMetni, data = {}) {
  let metin = String(sablonMetni || '');
  if (!data.formLink) {
    metin = metin
      .split('\n')
      .filter((satir) => !satir.includes('{formLink}'))
      .join('\n');
  }
  return engine
    .render(bosSecimlikleriDusur(metin, data), data)
    // Düşen satırın bıraktığı çift boşluğu topla
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Her talepte bulunmayan bilgiler: değeri boşsa "{x}" olarak kalmaz, iz bırakmadan düşer ("(…)" içindeyse
// parantezleriyle). Varyantsız türde {varyant}, Belge Takip'ten açılmamış talepte {belgeNo}. Müşterinin
// ekranında konu "…Tamamlama Vizesi{varyant}" diye çıkıyordu (02.11.2026).
const BOSSA_DUSEN_YER_TUTUCULAR = ['varyant', 'belgeNo'];
function bosSecimlikleriDusur(metin, data = {}) {
  return BOSSA_DUSEN_YER_TUTUCULAR.reduce((m, anahtar) => (engine.hasValue(data[anahtar])
    ? m
    : m.replace(new RegExp(`[ \\t]*\\(\\{${anahtar}\\}\\)`, 'g'), '').replace(new RegExp(`\\{${anahtar}\\}`, 'g'), '')),
  String(metin || ''));
}

// Konu satırı: tek satır, düşen yer tutucunun bıraktığı çift boşluk toplanır. Rozetlere art arda basınca
// yer tutucular bitişik yazılıyor ("{firmaAdi}{islemAdi}" → "…ŞİRKETİTeşvik Kapama…", 02.11.2026): araya boşluk.
function konuyuIsle(konuSablonu, data = {}) {
  return engine.render(bosSecimlikleriDusur(konuSablonu, data).replace(/\}\{/g, '} {'), data)
    .replace(/[ \t]{2,}/g, ' ').trim();
}

// İşlem türünde metin tanımlı değilse kullanılan iskelet
const VARSAYILAN_GOVDE = [
  'Sayın {firmaAdi} Yetkilisi,',
  '',
  '{islemAdi} işlemi için aşağıdaki evraklara ihtiyaç duyulmaktadır:',
  '',
  '{evrakListesi}',
  '',
  'Evrakları aşağıdaki bağlantı üzerinden tarafımıza iletmenizi rica ederiz:',
  '',
  '{uploadLink}',
  '',
  // Form tanımlı değilse bu satırın tamamı düşer (bkz. mailOlustur içindeki kural)
  'Ayrıca bilgi formumuzu doldurmanızı rica ederiz: {formLink}',
  '',
  'İyi çalışmalar dileriz.',
  '',
  '{imza}'
].join('\n');

// 📎 Mail eklerini hazırla.
//
// Bulut (Cloudinary) dosyası sunucuda indirilip İÇERİK olarak eklenir. Eskiden adres nodemailer'a
// `path` olarak veriliyordu; PDF teslimatı kısıtlı olduğundan indirme 401 dönüyor ve gönderimin
// TAMAMI "Mail gönderilemedi. Lütfen SMTP ayarlarını ..." hatasıyla düşüyordu (müşteri, 15.09.2026).
// Alınamayan ek atlanır, gönderim sürer; atlananların adı çağırana döner ki kullanıcı görsün.
async function ekleriHazirla(ekler = [], {
  buluttanIndir = storageService.bulutDosyasiniIndir,
  dosyaVarMi = fs.existsSync
} = {}) {
  const attachments = [];
  const atlananEkler = [];
  for (const e of ekler || []) {
    if (!e) continue;
    const ad = e.dosyaAdi || 'ek';
    if (storageService.isCloudinaryUrl(e.fileUrl)) {
      const icerik = await buluttanIndir(e.fileUrl, e.mimeType);
      if (icerik && icerik.buffer) {
        attachments.push({ filename: ad, content: icerik.buffer, contentType: e.mimeType || icerik.contentType });
      } else {
        console.warn(`⚠️ Örnek dosya buluttan alınamadı, ek atlandı: ${ad}`);
        atlananEkler.push(ad);
      }
      continue;
    }
    if (e.filePath) {
      const yerel = path.isAbsolute(e.filePath) ? e.filePath : path.join(storageService.BASE_DIR, e.filePath);
      // Dosya diskte yoksa (ör. geçici disk temizlenmiş) nodemailer ENOENT fırlatıp
      // TÜM gönderimi düşürüyordu. Eksik eki atla, gönderim devam etsin.
      if (!dosyaVarMi(yerel)) {
        console.warn(`⚠️ Örnek dosya bulunamadı, ek atlandı: ${yerel}`);
        atlananEkler.push(ad);
        continue;
      }
      attachments.push({ filename: ad, path: yerel });
      continue;
    }
    if (e.fileUrl) attachments.push({ filename: ad, path: e.fileUrl });
  }
  return { attachments, atlananEkler };
}

// 📦 Firmanın yüklediği evrakları ZIP olarak akıt (müşteri, 21.09.2026: "toplu indirebilme").
// Dosyalar istenen evrak adına göre klasörlenir; aynı ad çakışırsa "(2)" eklenir. Alınamayan dosya
// ZIP'i düşürmez: ALINAMAYAN_DOSYALAR.txt'ye yazılır. Buluttan indirme sırayla yapılır (bellek bir
// dosyayla sınırlı kalsın diye paralel değil).
const zipAdiTemizle = (ad, yedek) => {
  const temiz = String(ad || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return temiz || yedek;
};

async function zipDosyaIcerigi(y, { buluttanIndir = storageService.bulutDosyasiniIndir } = {}) {
  if (storageService.isCloudinaryUrl(y.fileUrl)) {
    const r = await buluttanIndir(y.fileUrl, y.mimeType);
    return r?.buffer || null;
  }
  if (!y.filePath) return null;
  const yerel = path.isAbsolute(y.filePath) ? y.filePath : path.join(storageService.BASE_DIR, y.filePath);
  if (!path.resolve(yerel).startsWith(path.resolve(storageService.BASE_DIR)) || !fs.existsSync(yerel)) return null;
  return fs.promises.readFile(yerel);
}

async function topluZipYaz(talep, res, { icerikAl = zipDosyaIcerigi } = {}) {
  const archiver = require('archiver');
  const zipAdi = `${zipAdiTemizle(talep.firmaAdi, 'Firma')} - ${zipAdiTemizle(talep.islemTuruAdi, 'Islem')} - Evraklar.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(zipAdi)}`);

  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.on('warning', (e) => console.warn('⚠️ [islemEvrak] zip uyarısı:', e && e.message));
  zip.on('error', (e) => { console.error('🚨 [islemEvrak] zip hatası:', e && e.message); res.destroy(e); });
  zip.pipe(res);

  const kullanilan = new Set();
  const alinamayan = [];
  for (const y of talep.yuklenenEvraklar || []) {
    const gorunenAd = dosyaAdiDuzelt(y.orijinalAd || y.dosyaAdi || 'dosya');
    const klasor = zipAdiTemizle(y.istenenEvrakAdi, 'Diger');
    let ad = `${klasor}/${zipAdiTemizle(gorunenAd, 'dosya')}`;
    for (let n = 2; kullanilan.has(ad.toLocaleLowerCase('tr')); n += 1) {
      const nokta = gorunenAd.lastIndexOf('.');
      const govde = nokta > 0 ? gorunenAd.slice(0, nokta) : gorunenAd;
      const uzanti = nokta > 0 ? gorunenAd.slice(nokta) : '';
      ad = `${klasor}/${zipAdiTemizle(`${govde} (${n})${uzanti}`, 'dosya')}`;
    }
    kullanilan.add(ad.toLocaleLowerCase('tr'));

    let icerik = null;
    try { icerik = await icerikAl(y); } catch (e) { console.warn('⚠️ [islemEvrak] zip dosyası alınamadı:', e && e.message); }
    if (icerik) zip.append(icerik, { name: ad, date: y.yuklemeTarihi ? new Date(y.yuklemeTarihi) : new Date() });
    else alinamayan.push(ad);
  }
  if (alinamayan.length) {
    zip.append(
      `Aşağıdaki dosyalar depodan alınamadı. Talep ekranından tek tek açmayı deneyin; açılmıyorsa firmadan yeniden isteyin.\n\n${alinamayan.join('\n')}\n`,
      { name: 'ALINAMAYAN_DOSYALAR.txt' }
    );
  }
  await zip.finalize();
  return { dosyaSayisi: (talep.yuklenenEvraklar || []).length - alinamayan.length, alinamayan };
}

// 📤 Talebi mail olarak gönder (konu/gövde dışarıdan düzenlenmiş gelebilir)
// serbestEkler: bu maile özel, saklanmayan dosyalar [{ filename, content }] (müşteri, 13.10.2026)
// serbestDosyalar: aynı dosyaların multer kayıtları — gönderimden sonra depoya konur, linkte görünür
async function mailGonder(talep, {
  to, cc = [], subject, body, ekler = [], serbestEkler = [], serbestDosyalar = [], user, istekId, secilen, ekOrnekler, ekleriSec
}) {
  if (!Array.isArray(to) || to.length === 0) {
    const e = new Error('Gönderim için alıcı e-posta adresi yok.'); e.code = 'NO_RECIPIENT'; throw e;
  }
  // Editörden gelen gövde HTML olabilir: boşluk kontrolü görünen metne göre
  const { text, html } = mailIcerigi(body);
  if (!String(subject || '').trim() || !text.trim()) {
    const e = new Error('Konu ve içerik boş olamaz.'); e.code = 'EMPTY_CONTENT'; throw e;
  }

  return gonderimiYurut({
    kapsam: 'islem-evrak', talepId: talep._id, istekId,
    icerik: {
      to, cc, subject, body, secilen, ekOrnekler,
      serbestEkler: serbestEkler.map((e) => [e.filename, ozet(e.content)])
    },
    hazirla: async () => {
      const hazir = await ekleriHazirla(ekleriSec ? ekleriSec() : ekler);
      // Bir ek açıkça seçildiyse okunamadığında kullanıcı seçimi değiştirebilsin.
      // Eski istemcilerin hiç seçim göndermediği akışta mevcut otomatik ek davranışı sürer.
      if (Array.isArray(secilen) && hazir.atlananEkler.length) {
        throw Object.assign(new Error(`Şu ek(ler) kaynaktan alınamadı, mail gönderilmedi: ${hazir.atlananEkler.join(', ')}`), { status: 502 });
      }
      hazir.attachments.push(...serbestEkler);
      return hazir;
    },
    gonder: async ({ attachments, atlananEkler }) => {
      const gonderim = await mailService.sendMail({ to, cc, subject, text, html, attachments });
      const { alicilar, cc: kabulCc, kabulEdilenler, reddedilenler } = smtpSonucu(gonderim, to, cc);
      return {
        alicilar, kabulCc, gonderim,
        sonuc: { sent: true, ekSayisi: attachments.length, atlananEkler, kabulEdilenler, reddedilenler }
      };
    },
    kaydet: async (teslim) => mailGecmisiniKaydet(talep, { subject, body, html, serbestDosyalar, user, ...teslim })
  });
}

async function mailGecmisiniKaydet(talep, { subject, body, html, serbestDosyalar, user, alicilar, kabulCc, gonderim, sonuc }) {
  // Maile özel ekler linkte de indirilebilsin diye saklanır. Mail ÖNCE gider: depolama hatası gönderimi
  // geri almaz, kullanıcıya hangi ekin linke eklenemediği söylenir.
  const yeniEkler = [];
  const linkeEklenemeyen = [];
  for (const dosya of serbestDosyalar || []) {
    try {
      const kayit = await dosyaKaydet(talep, dosya, 'Mail_Ekleri');
      yeniEkler.push({
        dosyaAdi: kayit.orijinalAd, fileUrl: kayit.fileUrl, filePath: kayit.filePath,
        mimeType: kayit.mimeType, fileSize: kayit.fileSize, tarih: new Date()
      });
    } catch (e) {
      console.error('🚨 [islemEvrak] mail eki linke kaydedilemedi:', e && e.message);
      linkeEklenemeyen.push(dosyaAdiDuzelt(dosya.originalname));
    }
  }

  const tarih = new Date();
  try {
    for (let deneme = 0; deneme < 3; deneme += 1) {
      const guncel = deneme === 0 ? talep : await IslemTalebi.findById(talep._id);
      const ekIdler = yeniEkler.map((ek) => {
        const kayit = guncel.mailEkleri.create(ek);
        guncel.mailEkleri.push(kayit);
        return kayit._id;
      });
      guncel.mailGecmisi = [...guncel.mailGecmisi, {
        tarih, tur: (guncel.mailGonderimSayisi || 0) > 0 ? 'devam' : 'ilk',
        konu: String(subject).slice(0, 300), alicilar, cc: kabulCc, reddedilenler: sonuc.reddedilenler,
        gonderenAdi: user?.adSoyad || '', smtpYaniti: String(gonderim?.response || '').slice(0, 300),
        govde: String(html || body || '').slice(0, 60000), ekIdler
      }].slice(-50);
      guncel.sonGonderilenMail = { konu: subject, govde: html || body, tarih };
      guncel.mailKonusu = subject;
      guncel.mailGovdesi = html || body;
      guncel.mailAlicilar = alicilar;
      guncel.mailCc = kabulCc;
      guncel.sonMailTarihi = tarih;
      guncel.mailGonderimSayisi = (guncel.mailGonderimSayisi || 0) + 1;
      if (user) guncel.sonGuncelleyen = guncel.sonMailGonderen = user._id;
      guncel.durumTazele();
      try {
        await guncel.save();
        return { linkeEklenemeyen };
      } catch (error) {
        if (error.name !== 'VersionError' || deneme === 2) throw error;
      }
    }
  } catch (error) {
    // Mongo yazımı onaylanmamış olabilir. Eki silmek olası bir linki kırar.
    error.linkeEklenemeyen = [...linkeEklenemeyen, ...yeniEkler.map((e) => e.dosyaAdi)];
    throw error;
  }
}

/**
 * Firma linkinde görünen gönderilmiş mailler — en yeni önce. Ekranda en yenisi açık, öncekiler kapalı.
 * İçeriği saklanmamış eski gönderimler (23.10.2026 öncesi) yalnız son mail olarak (sonGonderilenMail) gelir.
 * Alıcılar, gönderen personel ve SMTP yanıtı firmaya gösterilmez.
 */
function firmaIcinGonderilenMailler(talep) {
  const temizle = (g) => (htmlMi(g) ? htmlTemizle(g) : String(g || ''));
  const ekAdi = new Map((talep.mailEkleri || []).map((e) => [String(e._id), e]));
  const icerikli = (talep.mailGecmisi || []).filter((m) => m && m.govde);
  const liste = icerikli.map((m) => ({
    konu: m.konu || '', tarih: m.tarih, tur: m.tur || 'ilk', govde: temizle(m.govde),
    ekler: (m.ekIdler || []).map((id) => ekAdi.get(String(id))).filter(Boolean)
      .map((e) => ({ id: e._id, dosyaAdi: e.dosyaAdi || 'Ek' }))
  }));
  const son = talep.sonGonderilenMail;
  if (!liste.length && son && son.tarih) {
    liste.push({ konu: son.konu || '', tarih: son.tarih, tur: 'ilk', govde: temizle(son.govde), ekler: [] });
  }
  // Eskiden linke eklenmiş ama hiçbir maille eşleşmeyen ekler (olmamalı) en yeni mailin altında görünür
  const bagli = new Set(liste.flatMap((m) => m.ekler.map((e) => String(e.id))));
  const sahipsiz = (talep.mailEkleri || []).filter((e) => !bagli.has(String(e._id)));
  liste.sort((a, b) => new Date(b.tarih) - new Date(a.tarih));
  if (sahipsiz.length && liste.length) liste[0].ekler.push(...sahipsiz.map((e) => ({ id: e._id, dosyaAdi: e.dosyaAdi || 'Ek' })));
  return liste;
}

// 📎 Dosyayı talebin klasörüne kaydet (örnek şablon veya firma yüklemesi)
async function dosyaKaydet(talep, file, altKlasor = 'Gelen') {
  const saved = await storageService.saveBuffer({
    folderRel: talepKlasoru(talep),
    documentTypeFolder: altKlasor,
    originalName: file.originalname,
    buffer: file.buffer
  });
  return {
    dosyaAdi: saved.fileName,
    // multer adı latin1 çözüyor; listede görünen ad onarılmış hâliyle saklanır
    // (müşteri, 16.09.2026: "GÃ¼ncel Ä°mza SirkÃ¼leri.pdf") — utils/dosyaAdiKodlama.js
    orijinalAd: dosyaAdiDuzelt(file.originalname) || saved.fileName,
    fileUrl: saved.fileUrl || '',
    filePath: saved.relPath || '',
    mimeType: file.mimetype || '',
    fileSize: file.size || 0
  };
}

// 📎 Şablon örnek dosyası kaydet — TÜRE ait, henüz talep yok.
//
// Müşteri: "örnekleri de işlem türleri kısmından yükleyip kaydedebilelim".
// Eskiden örnek dosya yalnız talep ekranından yüklenebiliyordu; yani aynı örneği
// her yeni talepte tekrar yüklemek gerekiyordu.
//
// Bilinçli olarak DURUMSUZ: türü değiştirmez, sadece dosyayı depoya koyup künyeyi
// döner. Çağıran arayüz künyeyi düzenlediği satıra yazar, kaydete basınca normal
// tür güncellemesiyle kalıcılaşır. Böylece kaydedilmemiş türlerde de çalışır ve
// satır sırası değişse bile örnek doğru satırla birlikte taşınır.
// Bedeli: kullanıcı yükleyip kaydetmezse depoda sahipsiz bir dosya kalır.
async function sablonDosyaKaydet(turAd, file) {
  const saved = await storageService.saveBuffer({
    folderRel: sablonKlasoru(turAd),
    documentTypeFolder: 'Ornek_Sablonlar',
    originalName: file.originalname,
    buffer: file.buffer
  });
  return {
    dosyaAdi: dosyaAdiDuzelt(file.originalname) || saved.fileName,
    fileUrl: saved.fileUrl || '',
    filePath: saved.relPath || '',
    mimeType: file.mimetype || '',
    fileSize: file.size || 0
  };
}

/**
 * 🔀 Şablon evraklarını verilen EVET/HAYIR cevaplarına göre süzer.
 *
 * Kural: `kosulSoruId` boş olan evrak HER ZAMAN listeye girer. Doluysa, ilgili
 * sorunun cevabı `kosulDeger` ile birebir eşleşmelidir. Cevaplanmamış bir soruya
 * bağlı evrak listeye GİRMEZ — "sorulmadıysa istenmez" tarafında kalmak, yanlışlıkla
 * 55 kalemlik enerji/madencilik listesini firmaya göndermekten iyidir.
 *
 * Sorusu olmayan şablonlarda cevaplar boş gelir ve liste olduğu gibi döner:
 * özelliği kapatmanın en hafif yolu şablondan soruları silmektir.
 */
function kosullaSuz(evraklar, cevaplar = []) {
  const harita = new Map((cevaplar || []).map((c) => [String(c.soruId), String(c.deger || '').toUpperCase()]));
  return (evraklar || []).filter((e) => {
    const soruId = String(e.kosulSoruId || '').trim();
    if (!soruId) return true;
    const beklenen = String(e.kosulDeger || '').toUpperCase();
    if (!beklenen) return true;      // koşul yarım tanımlanmışsa evrakı gizleme
    return harita.get(soruId) === beklenen;
  });
}

/**
 * ☑️ Koşul süzgeci + kullanıcının talep açarken yaptığı seçimi birleştirir.
 *
 * İki aşama art arda uygulanır: önce koşullar (soru cevaplarına göre), sonra
 * işaretlenen satırlar. Sıra önemli — kullanıcı koşul yüzünden zaten elenmiş bir
 * satırı indeksle geri getiremesin.
 *
 * `secilenIndeksler` dizi DEĞİLSE seçim yapılmamış sayılır ve yalnız koşul süzgeci
 * çalışır; bu alanı göndermeyen eski çağrılar böylece aynen çalışmaya devam eder.
 * Boş dizi ise ayrı bir durumdur: kullanıcı hepsini kaldırmış demektir, sessizce
 * evraksız talep üretmek yerine hata veriyoruz (neredeyse her zaman arayüz hatası).
 *
 * İndeksler ŞABLONUN kendi dizisine göredir (IslemTuru.varyantCoz çıktısı).
 * Arayüz de aynı diziyi listelediği için numaralar örtüşür.
 */
function secimUygula(evraklar, cevaplar = [], secilenIndeksler = null) {
  const tumu = evraklar || [];
  // kosullaSuz aynı diziyi süzdüğü için nesne kimliği korunur; koşul sonucunu
  // indeksli seçimle bu sayede tek geçişte kesiştirebiliyoruz.
  const izinli = new Set(kosullaSuz(tumu, cevaplar));
  if (!Array.isArray(secilenIndeksler)) return tumu.filter((e) => izinli.has(e));

  const secilen = new Set(
    secilenIndeksler.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < tumu.length)
  );
  if (secilen.size === 0) {
    const e = new Error('En az bir evrak seçmelisiniz.'); e.code = 'BAD_INPUT'; throw e;
  }
  return tumu.filter((e, i) => izinli.has(e) && secilen.has(i));
}

// 🆕 Firma + işlem türünden talep oluştur (istenen evraklar şablondan kopyalanır)
//
// `secilenIndeksler`: şablonun istenenEvraklar dizisindeki konum numaraları.
// Müşteri: "Belge içinde İstenen evrakları seçebilelim, seçtiklerimiz maile
// eklensin — şimdilik sadece işlem türü yönetiminde görünüyor." Yani hangi
// evrakların isteneceği artık talep açarken de belirlenebiliyor.
//
// Verilmezse (undefined/null) ESKİ davranış: koşul süzgecinden geçen her evrak
// listeye girer. Böylece bu alanı göndermeyen eski çağrılar aynen çalışır.
// Firmaya en son gönderilen mailin alıcıları (Belge Takip firma mailleri + İşlem & Evrak talepleri),
// yoksa firma e-postası + yetkili kişilerin e-postaları. Belge Takip'in firma mailiyle AYNI kural
// (dosyaTakip/firmaMailMetni.alicilariOner). Eskiden yalnız firma e-postası ve yetkili kişilerde hiç
// olmayan `email` alanı okunuyordu: adresi yalnız yetkili kişilerde duran firmalarda "Kime" boş geliyordu.
async function varsayilanAlicilar(firma) {
  const DosyaTakip = require('../../models/DosyaTakip');
  const { alicilariOner } = require('../dosyaTakip/firmaMailMetni');
  const [belgeTakipMailleri, evrakTalepleri] = await Promise.all([
    DosyaTakip.find({ firma: firma._id, 'firmaMailleri.0': { $exists: true } })
      .select('firmaMailleri.alicilar firmaMailleri.cc firmaMailleri.tarih').lean(),
    IslemTalebi.find({ firma: firma._id, mailGonderimSayisi: { $gt: 0 } })
      .select('mailAlicilar mailCc sonMailTarihi').lean()
  ]);
  const gecmis = [
    ...belgeTakipMailleri.flatMap((t) => t.firmaMailleri || []),
    ...evrakTalepleri.map((t) => ({ alicilar: t.mailAlicilar, cc: t.mailCc, tarih: t.sonMailTarihi }))
  ];
  const { alici, cc } = alicilariOner({ firma, gecmis });
  const liste = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  return { alicilar: liste(alici), cc: liste(cc) };
}

async function talepOlustur({ firmaId, islemTuruId, varyantKod = '', cevaplar = [], secilenIndeksler = null, dosyaTakipId = null, user }) {
  // 📎 Belge Takip'ten açılan evrak talebi: firma, Belge Takip talebinin firmasıdır
  let dosyaTakip = null;
  if (dosyaTakipId) {
    const DosyaTakip = require('../../models/DosyaTakip');
    dosyaTakip = await DosyaTakip.findById(dosyaTakipId).select('firma').lean().catch(() => null);
    if (!dosyaTakip) { const e = new Error('Belge Takip talebi bulunamadı.'); e.code = 'TALEP_NOT_FOUND'; throw e; }
    if (!dosyaTakip.firma) { const e = new Error('Bu Belge Takip talebine bağlı firma yok.'); e.code = 'BAD_INPUT'; throw e; }
    if (firmaId && String(firmaId) !== String(dosyaTakip.firma)) {
      const e = new Error('Evrak talebinin firması Belge Takip talebinin firmasıyla aynı olmalı.'); e.code = 'BAD_INPUT'; throw e;
    }
    firmaId = dosyaTakip.firma;
  }

  if (dosyaTakipId && !islemTuruId) {
    const varsayilan = await IslemTuru.findOne({ aktif: true, ad: BELGE_TAKIP_VARSAYILAN_TURU });
    if (!varsayilan) { const e = new Error('Yeni Belge Talebi şablonu bulunamadı. İşlem türlerinden bu şablonu tanımlayın.'); e.code = 'BAD_INPUT'; throw e; }
    islemTuruId = varsayilan._id;
  }

  const [firma, tur] = await Promise.all([
    Firma.findById(firmaId).select('tamUnvan firmaEmail yetkiliKisiler').lean(),
    IslemTuru.findById(islemTuruId)
  ]);
  if (!firma) { const e = new Error('Firma bulunamadı.'); e.code = 'FIRMA_NOT_FOUND'; throw e; }
  if (!tur) { const e = new Error('İşlem türü bulunamadı.'); e.code = 'TUR_NOT_FOUND'; throw e; }

  const sablon = tur.varyantCoz(varyantKod);
  const { alicilar, cc } = await varsayilanAlicilar(firma);
  const alici = alicilar[0] || '';
  // Cevapları soru metniyle birlikte sakla: şablon sonradan değişse de talepte
  // hangi soruya ne cevap verildiği okunabilir kalsın
  const cevapKayitlari = (cevaplar || [])
    .filter((c) => c && c.soruId && ['EVET', 'HAYIR'].includes(String(c.deger || '').toUpperCase()))
    .map((c) => ({
      soruId: String(c.soruId),
      metin: (sablon.sorular || []).find((s) => s.id === c.soruId)?.metin || '',
      deger: String(c.deger).toUpperCase()
    }));

  const secilenEvraklar = secimUygula(sablon.istenenEvraklar, cevapKayitlari, secilenIndeksler);

  const talep = await IslemTalebi.create({
    firma: firma._id,
    firmaAdi: firma.tamUnvan || '',
    firmaEmail: alici,
    islemTuru: tur._id,
    islemTuruAdi: tur.ad,
    varyantKod: sablon.kod || '',
    varyantAd: sablon.ad || '',
    cevaplar: cevapKayitlari,
    // Şablondaki evraklar talebe kopyalanır → burada serbestçe düzenlenir
    istenenEvraklar: secilenEvraklar.map((e) => ({
      ad: e.ad,
      aciklama: e.aciklama || '',
      zorunlu: e.zorunlu !== false,
      ornekDosya: e.ornekDosya || undefined,
      ornekDosyalar: ornekDosyalari(e),
      isteyenKullanici: user ? user._id : undefined,
      isteyenAdi: user ? user.adSoyad : '',
      istenmeTarihi: new Date()
    })),
    mailAlicilar: alicilar,
    mailCc: cc,
    dosyaTakip: dosyaTakip ? dosyaTakip._id : null,
    olusturanKullanici: user ? user._id : undefined,
    olusturanAdi: user ? user.adSoyad : '',
    durum: 'taslak'
  });

  return talep;
}

module.exports = {
  firmaIcinGonderilenMailler,
  kosullaSuz,
  secimUygula,
  talepKlasoru,
  sablonKlasoru,
  sablonDosyaKaydet,
  sablonMetniniIsle,
  konuyuIsle,
  talepMetniniEkle,
  getSignature,
  maildeIstenenler,
  ekliOrnekler,
  ornekDosyalari,
  ornekDosyayiSec,
  topluZipYaz,
  zipDosyaIcerigi,
  ensureUploadLink,
  evrakAnahtari,
  yuklemeBildirimAlicilari,
  resolveByToken,
  mailOlustur,
  devamMailiOlustur,
  bekleyenEvraklar,
  formLinkiUret,
  mailGonder,
  ekleriHazirla,
  dosyaKaydet,
  talepOlustur,
  VARSAYILAN_GOVDE
};
