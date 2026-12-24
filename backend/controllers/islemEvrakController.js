// 🧩 İŞLEM VE EVRAK YÖNETİMİ CONTROLLER
// Admin/danışman tarafı: işlem türü tanımları + firma bazlı evrak talepleri.

const mongoose = require('mongoose');
const IslemTuru = require('../models/IslemTuru');
const Notification = require('../models/Notification');
const IslemTalebi = require('../models/IslemTalebi');
const Firma = require('../models/Firma');
const svc = require('../services/islemEvrak/islemEvrakService');
const storageService = require('../services/tesvikMakine/storageService');
const mailService = require('../services/tesvikMakine/mailService');
const { dosyaAdiDuzelt } = require('../utils/dosyaAdiKodlama');
const { htmlMi, htmlTemizle } = require('../utils/mailHtml');

// Mongoose doğrulama hatasını okunur tek cümleye çevirir.
// Ham hâli kullanıcıya "IslemTalebi validation failed: istenenEvraklar.1.aciklama:
// Path `aciklama` (`...500 karakterlik metnin tamamı...`) is longer than the maximum
// allowed length (500)." diye görünüyordu: hangi satır olduğu, ne yapılacağı belirsiz.
function dogrulamaMesaji(err) {
  const alanlar = Object.values(err.errors || {}).map((h) => {
    const yol = String(h.path || '');
    // "istenenEvraklar.1.aciklama" → kullanıcının gördüğü satır numarası (1'den başlar)
    const m = String(h.properties?.path ? h.path : yol).match(/istenenEvraklar\.(\d+)\.(\w+)/)
      || String(h.path || '').match(/istenenEvraklar\.(\d+)\.(\w+)/);
    const sira = m ? `${Number(m[1]) + 1}. evrak` : yol;
    if (h.kind === 'maxlength') {
      const sinir = h.properties?.maxlength;
      const uzunluk = String(h.value || '').length;
      return `${sira} — ${m ? m[2] : yol} çok uzun (${uzunluk} karakter, en fazla ${sinir})`;
    }
    if (h.kind === 'required') return `${sira} — ${m ? m[2] : yol} zorunlu`;
    return `${sira} — ${h.message}`;
  });
  return alanlar.length ? `Kaydedilemedi: ${alanlar.join(' · ')}` : (err.message || 'Kaydedilemedi.');
}

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => {
  // Doğrulama hatası kullanıcı girdisidir → 400, sunucu hatası değil
  if (err && err.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: dogrulamaMesaji(err), code: 'BAD_INPUT' });
  }
  const kod = err.code || '';
  const durum = err.status || (['DocumentNotFoundError', 'VersionError'].includes(err.name) ? 409 : ['FIRMA_NOT_FOUND', 'TUR_NOT_FOUND', 'TALEP_NOT_FOUND'].includes(kod) ? 404
    : kod === 'ORNEK_KAYIT_CAKISMASI' ? 409
      : ['NO_RECIPIENT', 'EMPTY_CONTENT', 'BAD_INPUT'].includes(kod) ? 400 : 500);
  if (durum === 500) console.error('🚨 [islemEvrak]', err && (err.stack || err.message));
  res.status(durum).json({ success: false, message: err.message || 'İşlem başarısız', code: kod });
});

async function talepBul(id, { pasifDahil = false } = {}) {
  const talep = await IslemTalebi.findById(id);
  if (!talep || !talep.aktif) { const e = new Error('Talep bulunamadı.'); e.code = 'TALEP_NOT_FOUND'; throw e; }
  if (!pasifDahil && talep.evrakTalepSistemi && talep.evrakTalepPasif) {
    throw Object.assign(new Error('Evrak talebi pasif. İşlem yapmak için talebi yeniden aktifleştirin.'), { status: 409 });
  }
  return talep;
}

// ───────── İŞLEM TÜRLERİ ─────────

exports.turListe = wrap(async (req, res) => {
  const filtre = req.query.hepsi === '1' ? {} : { aktif: true };
  const data = await IslemTuru.find(filtre).sort({ siraNo: 1, ad: 1 }).lean();
  res.json({ success: true, data });
});

exports.turDetay = wrap(async (req, res) => {
  const tur = await IslemTuru.findById(req.params.id).lean();
  if (!tur) { const e = new Error('İşlem türü bulunamadı.'); e.code = 'TUR_NOT_FOUND'; throw e; }
  res.json({ success: true, data: tur });
});

exports.turKaydet = wrap(async (req, res) => {
  const { kod, ad, aciklama, mailKonusu, mailGovdesi, googleFormUrl, googleFormAlanlari,
    istenenEvraklar, sorular, varyantlar, aktif, siraNo } = req.body || {};
  if (!ad || !String(ad).trim()) { const e = new Error('İşlem adı zorunludur.'); e.code = 'BAD_INPUT'; throw e; }

  const govde = {
    ad: String(ad).trim(),
    aciklama: aciklama || '',
    mailKonusu: mailKonusu || '',
    mailGovdesi: mailGovdesi || '',
    // Google Form ön-dolgusu: anahtarı boş kalan eşleme link üretiminde işe yaramaz, elenir
    googleFormUrl: String(googleFormUrl || '').trim(),
    googleFormAlanlari: Array.isArray(googleFormAlanlari)
      ? googleFormAlanlari.filter((a) => a && String(a.entryId || '').trim())
      : [],
    istenenEvraklar: Array.isArray(istenenEvraklar) ? istenenEvraklar : [],
    // Metni boş bırakılmış soru koşulları bozar (evrak hiç görünmez hale gelir) → elenir
    sorular: Array.isArray(sorular)
      ? sorular.filter((x) => x && x.id && String(x.metin || '').trim())
      : [],
    varyantlar: Array.isArray(varyantlar) ? varyantlar : [],
    aktif: aktif !== false,
    siraNo: Number(siraNo) || 0
  };

  if (req.params.id) {
    // ⚠️ runValidators olmadan findByIdAndUpdate şema sınırlarını HİÇ kontrol etmez.
    // Üretimde tam olarak bu yaşandı: 500 karakteri aşan bir evrak açıklaması şablona
    // sessizce yazıldı, hata ancak günler sonra talep açılırken (IslemTalebi.create
    // doğrulama yapar) ortaya çıktı ve modül tamamen kullanılamaz oldu.
    // Artık hata girildiği yerde, anlaşılır biçimde veriliyor.
    const tur = await IslemTuru.findByIdAndUpdate(
      req.params.id, { $set: govde }, { new: true, runValidators: true }
    );
    if (!tur) { const e = new Error('İşlem türü bulunamadı.'); e.code = 'TUR_NOT_FOUND'; throw e; }
    return res.json({ success: true, data: tur, message: 'İşlem türü güncellendi' });
  }

  // Kod verilmediyse addan türet (benzersizlik için zaman eki)
  const slug = String(kod || ad).toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
    .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'islem';
  const tur = await IslemTuru.create({
    ...govde,
    kod: kod ? slug : `${slug}_${Date.now().toString(36)}`,
    olusturanKullanici: req.user?._id
  });
  res.json({ success: true, data: tur, message: 'İşlem türü oluşturuldu' });
});

exports.turSil = wrap(async (req, res) => {
  // Kullanımdaki türü silmek yerine pasifleştir (geçmiş talepler bozulmasın)
  const kullanim = await IslemTalebi.countDocuments({ islemTuru: req.params.id });
  if (kullanim > 0) {
    await IslemTuru.findByIdAndUpdate(req.params.id, { $set: { aktif: false } });
    return res.json({ success: true, message: `Bu tür ${kullanim} talepte kullanıldığı için pasifleştirildi.` });
  }
  await IslemTuru.findByIdAndDelete(req.params.id);
  res.json({ success: true, message: 'İşlem türü silindi' });
});

// 📎 Şablon örnek dosyası yükle — işlem türü düzenleme ekranından.
//
// Müşteri: "örnekleri de işlem türleri kısmından yükleyip kaydedebilelim."
// Daha önce örnek dosya yalnızca talep ekranından yüklenebiliyordu, yani aynı
// boş formu her talepte yeniden yüklemek gerekiyordu.
//
// Uç bilinçli olarak TÜRE BAĞLI DEĞİL: dosyayı depoya koyar ve künyesini döner.
// Arayüz künyeyi düzenlediği satıra yazar, "Kaydet"e basınca normal tür
// güncellemesiyle kalıcılaşır. Nedeni: satır sırası değişebilir, tür henüz hiç
// kaydedilmemiş olabilir — indekse bağlı bir uç ikisinde de yanlış satırı vurur.
exports.turOrnekDosyaYukle = wrap(async (req, res) => {
  const files = req.uploadedFiles || [];
  if (!files.length) { const e = new Error('Dosya seçilmedi.'); e.code = 'BAD_INPUT'; throw e; }
  const ornekDosya = await svc.sablonDosyaKaydet(req.body?.turAd || '', files[0]);
  res.json({ success: true, data: ornekDosya, message: 'Örnek dosya yüklendi' });
});

// 📥 Şablon örnek dosyasını indir — hangi satırın örneği olduğunu SUNUCU çözer.
// Dosya yolunu istemciden almak dizin dışına çıkma denemelerine kapı açardı;
// bunun yerine kayıtlı türden okunur.
exports.turOrnekDosyaIndir = wrap(async (req, res) => {
  const tur = await IslemTuru.findById(req.params.id).lean();
  if (!tur) { const e = new Error('İşlem türü bulunamadı.'); e.code = 'TUR_NOT_FOUND'; throw e; }

  const varyantKod = String(req.query.varyant || '').trim();
  const liste = varyantKod
    ? ((tur.varyantlar || []).find((v) => v.kod === varyantKod) || {}).istenenEvraklar
    : tur.istenenEvraklar;
  const evrak = (liste || [])[Number(req.query.i)];
  const ornek = svc.ornekDosyayiSec(evrak, req.query?.ornek ?? 0);
  if (!ornek || !(ornek.fileUrl || ornek.filePath)) {
    const e = new Error('Bu satıra örnek dosya yüklenmemiş.'); e.code = 'BAD_INPUT'; throw e;
  }

  return storageService.serveFile({
    fileUrl: ornek.fileUrl,
    filePath: ornek.filePath,
    originalName: ornek.dosyaAdi,
    fileName: ornek.dosyaAdi
  }, res);
});

// ───────── TALEPLER ─────────

exports.talepListe = wrap(async (req, res) => {
  const { q, durum, islemTuru, firma, dosyaTakip, sayfa = 1, limit = 50 } = req.query;
  const filtre = { aktif: true, evrakTalepSistemi: { $ne: true } };
  if (durum) filtre.durum = durum;
  if (islemTuru) filtre.islemTuru = islemTuru;
  if (firma) filtre.firma = firma;
  // Belge Takip › Firma Maili sekmesi: o talepten açılan evrak talepleri
  if (dosyaTakip) {
    if (!mongoose.isValidObjectId(dosyaTakip)) return res.json({ success: true, data: [], pagination: { sayfa: 1, limit: 0, toplam: 0 } });
    filtre.dosyaTakip = dosyaTakip;
  }
  if (q && q.trim()) {
    const rx = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filtre.$or = [{ firmaAdi: rx }, { islemTuruAdi: rx }];
  }

  const sayfaNo = Math.max(1, parseInt(sayfa) || 1);
  const adet = Math.min(200, Math.max(1, parseInt(limit) || 50));
  const [kayitlar, toplam] = await Promise.all([
    IslemTalebi.find(filtre).sort({ createdAt: -1 }).skip((sayfaNo - 1) * adet).limit(adet).lean(),
    IslemTalebi.countDocuments(filtre)
  ]);

  // Liste için özet: kaç evrak istendi / kaçı geldi.
  // Müşteri (21.09.2026): "'3/35' gibi tüm listenin oranı yazıyor. Bunun yerine sadece mailde
  // istediğimiz evrakları baz alsa ve örneğin '3/6' gibi gösterse daha net olur." Payda yalnız
  // "Mailde iste" işaretli evraklar; pay da onların içinden gelenler.
  const data = kayitlar.map((t) => {
    const istenenler = svc.maildeIstenenler(t.istenenEvraklar);
    return {
      ...t,
      istenenSayisi: istenenler.length,
      gelenSayisi: istenenler.filter((e) => e.geldiMi).length,
      tanimliEvrakSayisi: (t.istenenEvraklar || []).length,
      yuklenenSayisi: (t.yuklenenEvraklar || []).length
    };
  });
  res.json({ success: true, data, pagination: { sayfa: sayfaNo, limit: adet, toplam } });
});

exports.talepDetay = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  const uploadLink = talep.uploadToken ? require('../services/tesvikMakine/uploadTokenService').buildUploadLink(talep.uploadToken) : '';
  // Belge Takip'ten açıldıysa hangi talepten (başlıkta gösterilir, oraya dönülebilir)
  const dosyaTakipOzet = talep.dosyaTakip
    ? await require('../models/DosyaTakip').findById(talep.dosyaTakip).select('takipId talepTuru ytbNo').lean()
    : null;
  res.json({ success: true, data: { ...talep.toObject(), uploadLink, smtpConfigured: mailService.isConfigured(), dosyaTakipOzet } });
});

// Eski normal liste ve Firma Maili sihirbazı aynı HTTP girişini kullanır.
// Ortak oluşturma servisi yeni Evrak Talep sistemi tarafından kullanılmaya devam eder.
exports.talepOlustur = (_req, res) => res.status(410).json({
  success: false, code: 'LEGACY_CREATION_DISABLED',
  message: 'İşlem & Evrak üzerinden yeni talep açılması kapatıldı. Yeni evrak taleplerini Talep Takip > Evrak Talep bölümünden oluşturun.'
});

// "Eksik / hatalı — tekrar iste" işareti yalnız kendi ucundan değişir; liste kayıtları onu sunucudaki
// kayıttan taşır (bkz. talepEvrakSchema.tekrarIstemeTarihi)
const tekrarIstemeAlanlari = (e) => (e?.tekrarIstemeTarihi
  ? { tekrarIstemeTarihi: e.tekrarIstemeTarihi, tekrarIstemeNotu: e.tekrarIstemeNotu || '', tekrarIsteyenAdi: e.tekrarIsteyenAdi || '' }
  : { tekrarIstemeTarihi: undefined, tekrarIstemeNotu: '', tekrarIsteyenAdi: '' });

// İstenen evrak listesi + notlar + varyant güncelleme (serbest düzenleme)
exports.talepGuncelle = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  if (talep.evrakTalepSistemi && (req.body?.istenenEvraklar !== undefined || req.body?.mailGovdesi !== undefined)) talep.evrakTalepYayinda = false;
  const { istenenEvraklar, notlar, mailAlicilar, mailCc, varyantKod, varyantAd,
    mailKonusu, mailGovdesi, talepMetni } = req.body || {};

  if (Array.isArray(istenenEvraklar)) {
    if (talep.evrakTalepSistemi) await require('../services/islemEvrak/evrakTalepService').ornekleriDogrula(istenenEvraklar, talep.istenenEvraklar || []);
    // Yeni eklenen satırlara "kim istedi" damgası vur
    const mevcutEvraklar = new Map(talep.istenenEvraklar.map(e => [String(e._id), e]));
    talep.istenenEvraklar = istenenEvraklar.map((e) => ({
      ...e,
      // Boş dizi de kullanıcının seçimidir. İlk örneği tutan eski alanı eşitle.
      ...(Array.isArray(e.ornekDosyalar) ? { ornekDosya: svc.ornekDosyalari(e)[0] } : {}),
      // Firmadan gelen yanıtı ve "tekrar istendi" işaretini eski bir düzenleme ekranının kaydıyla silme —
      // bu alanlar yalnız kendi uçlarından değişir.
      ...tekrarIstemeAlanlari(mevcutEvraklar.get(String(e._id))),
      yuklenememeNedeni: mevcutEvraklar.get(String(e._id))?.yuklenememeNedeni || '',
      nedenBildirimTarihi: mevcutEvraklar.get(String(e._id))?.nedenBildirimTarihi,
      isteyenKullanici: e.isteyenKullanici || req.user?._id,
      isteyenAdi: e.isteyenAdi || req.user?.adSoyad || '',
      istenmeTarihi: e.istenmeTarihi || new Date()
    }));
  }
  if (talepMetni !== undefined) {
    if (typeof talepMetni !== 'string' || talepMetni.length > 3000) { const e = new Error('Talep metni en fazla 3000 karakter olabilir.'); e.code = 'BAD_INPUT'; throw e; }
    talep.talepMetni = talepMetni;
  }
  if (typeof notlar === 'string') talep.notlar = notlar;
  if (Array.isArray(mailAlicilar)) talep.mailAlicilar = mailAlicilar;
  if (Array.isArray(mailCc)) talep.mailCc = mailCc;
  // Müşteri (gm modüller): "Maili istediğimiz gibi düzenleyip/kaydedip/silebilelim"
  // Boş string = taslağı sil → mail önizlemesi tekrar şablondan üretilir (talepMailOnizle
  // `talep.mailKonusu || konu` mantığıyla çalışır).
  if (typeof mailKonusu === 'string') talep.mailKonusu = mailKonusu;
  // Editörde biçimlendirilen taslak HTML olarak saklanır (sunucu tarafında da süzülür)
  if (typeof mailGovdesi === 'string') talep.mailGovdesi = htmlMi(mailGovdesi) ? htmlTemizle(mailGovdesi) : mailGovdesi;
  if (typeof varyantKod === 'string') talep.varyantKod = varyantKod;
  if (typeof varyantAd === 'string') talep.varyantAd = varyantAd;

  talep.sonGuncelleyen = req.user?._id;
  talep.durumTazele();
  await talep.save();
  res.json({ success: true, data: talep, message: 'Talep güncellendi' });
});

// Varyant değişince şablonu yeniden uygula (evrak listesi + mail metni tazelensin)
exports.talepVaryantUygula = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  if (talep.evrakTalepSistemi) talep.evrakTalepYayinda = false;
  const { varyantKod } = req.body || {};
  const tur = await IslemTuru.findById(talep.islemTuru);
  if (!tur) { const e = new Error('İşlem türü bulunamadı.'); e.code = 'TUR_NOT_FOUND'; throw e; }

  const sablon = tur.varyantCoz(varyantKod);
  talep.varyantKod = sablon.kod || '';
  talep.varyantAd = sablon.ad || '';
  // Varyant değişince liste yeniden kurulur; talepteki cevaplarla AYNI süzgeçten geçer,
  // yoksa sihirbazda elenen 55 kalem varyant değiştirir değiştirmez geri gelirdi.
  //
  // Müşteri (23.09.2026): "gelen evrakların kaybolmaması gerekiyor."
  // Aynı adla devam eden satırın KİMLİĞİ korunur: firmanın yüklediği dosyalar
  // `yuklenenEvraklar[].istenenEvrakId` ile bu kimliğe bağlı — yeni kimlik üretilirse
  // gelen evrak eşleşmesini kaybediyor ve satır "gelmedi" görünüyordu.
  const oncekiler = new Map((talep.istenenEvraklar || []).map((e) => [svc.evrakAnahtari(e.ad), e]));
  talep.istenenEvraklar = svc.kosullaSuz(sablon.istenenEvraklar, talep.cevaplar).map((e) => {
    const onceki = oncekiler.get(svc.evrakAnahtari(e.ad));
    return {
      ...(onceki ? { _id: onceki._id, geldiMi: onceki.geldiMi, gelisTarihi: onceki.gelisTarihi, yuklenememeNedeni: onceki.yuklenememeNedeni, nedenBildirimTarihi: onceki.nedenBildirimTarihi, ...tekrarIstemeAlanlari(onceki) } : {}),
      ad: e.ad, aciklama: e.aciklama || '', zorunlu: e.zorunlu !== false,
      ornekDosya: e.ornekDosya || undefined,
      ornekDosyalar: svc.ornekDosyalari(e),
      isteyenKullanici: onceki?.isteyenKullanici || req.user?._id,
      isteyenAdi: onceki?.isteyenAdi || req.user?.adSoyad || '',
      istenmeTarihi: onceki?.istenmeTarihi || new Date()
    };
  });
  talep.durumTazele();
  await talep.save();
  res.json({ success: true, data: talep, message: `${sablon.ad || 'Varsayılan'} şablonu uygulandı` });
});

// Mail önizleme: şablondan konu/gövde üret (link gerekiyorsa üretilir)
// ?devam=1 → yalnız bekleyen / eksik-hatalı evrakları aynı bağlantıyla isteyen devam maili
exports.talepMailOnizle = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  const tur = await IslemTuru.findById(talep.islemTuru);
  const sablon = tur ? tur.varyantCoz(talep.varyantKod) : { mailKonusu: '', mailGovdesi: '' };
  const uploadLink = await svc.ensureUploadLink(talep);
  if (String(req.query.devam) === '1') {
    const { konu, govde, bekleyenSayisi } = svc.devamMailiOlustur({ talep, sablon, uploadLink });
    return res.json({
      success: true,
      data: {
        subject: konu, body: govde, devam: true, bekleyenSayisi,
        to: talep.mailAlicilar || [], cc: talep.mailCc || [], uploadLink,
        smtpConfigured: mailService.isConfigured(),
        // Devam mailine örnek dosyalar eklenmez (firmada zaten var); istenirse ilk mail akışından eklenir
        ornekDosyalar: []
      }
    });
  }
  // Google Form bağlantısı firmaya göre ön-doldurulacağı için firma kaydı da lazım
  // (talep yalnızca ad/e-posta snapshot'ı taşıyor; vergi no firmadan geliyor).
  const firma = await Firma.findById(talep.firma).select('tamUnvan vergiNoTC firmaEmail').lean();
  const dosyaTakip = talep.dosyaTakip ? await require('../models/DosyaTakip').findById(talep.dosyaTakip).select('ytbNo takipId').lean() : null;
  const { konu, govde } = svc.mailOlustur({ talep, sablon, uploadLink, firma, dosyaTakip });
  const sablondan = String(req.query.sablon) === '1';
  res.json({
    success: true,
    data: {
      subject: (!sablondan && talep.mailKonusu) || konu,
      body: (!sablondan && talep.mailGovdesi) || govde,
      to: talep.mailAlicilar || [],
      cc: talep.mailCc || [],
      uploadLink,
      smtpConfigured: mailService.isConfigured(),
      // Maile eklenebilecek örnek dosyalar — yalnız mailde istenen evrakların (bkz. talepMailGonder)
      ornekDosyalar: svc.ekliOrnekler(talep.istenenEvraklar)
        .flatMap((e) => svc.ornekDosyalari(e).map((o, indeks) => ({ evrakId: e._id, indeks, ...(o.toObject?.() || o) })))
    }
  });
});

exports.talepMailGonder = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  if (talep.evrakTalepSistemi) throw Object.assign(new Error('Bu talep Evrak Talep Sistemi üzerinden yayımlanır.'), { status: 400 });
  const { to, cc, subject, body, istekId } = req.body || {};
  // Bu maile özel dosya eklenince istek çok parçalı gelir; dizi alanı metin (JSON) olarak taşınır
  const diziOku = (deger) => {
    if (deger === undefined) return null;
    if (typeof deger === 'string') {
      try { deger = JSON.parse(deger); } catch (_) { deger = null; }
    }
    if (Array.isArray(deger) && deger.every((item) => typeof item === 'string')) return [...new Set(deger)].sort();
    throw Object.assign(new Error('Ek dosya seçimi geçersiz.'), { code: 'BAD_INPUT' });
  };
  const secilen = diziOku(req.body?.ekEvrakIdler);
  const ekOrnekler = diziOku(req.body?.ekOrnekler);
  const parseList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[;,\s]+/))
    .map((s) => String(s).trim()).filter((s) => s.includes('@'));

  // Ekler: yalnızca seçilen istenen-evrakların örnek dosyaları (yollar kayıttan okunur).
  // Müşteri (21.09.2026): "Sisteme örneği yüklenmiş bir evrağı mailde istemesek bile, o örnek dosya
  // maile ek olarak gitmeye devam ediyor. İstenmeyen evrakların örnekleri maile eklenmemeli."
  // "Mailde iste" işareti kalkmış evrakın örneği, arayüz ne gönderirse göndersin eklenmez.
  const ekleriSec = () => {
    const evraklar = talep.istenenEvraklar || [];
    const satirDegisti = secilen?.some((id) => {
      const evrak = evraklar.find((e) => String(e._id) === id);
      return !evrak || (evrak.zorunlu !== false && !svc.ornekDosyalari(evrak).length);
    });
    const ekli = svc.ekliOrnekler(evraklar).filter((e) => !secilen || secilen.includes(String(e._id)));
    const kayitliOrnekler = [...new Set(ekli.flatMap((e) => svc.ornekDosyalari(e)
      .map((o) => JSON.stringify([String(e._id), o.fileUrl || '', o.filePath || '', o.dosyaAdi || '']))))].sort();
    if (satirDegisti || (ekOrnekler && JSON.stringify(ekOrnekler) !== JSON.stringify(kayitliOrnekler))) {
      throw Object.assign(new Error('Seçilen örneklerden biri değişmiş. Ek listesini kontrol edin. Mail gönderilmedi.'), {
        status: 409, code: 'MAIL_EK_DEGISTI'
      });
    }
    return ekli.flatMap((e) => svc.ornekDosyalari(e));
  };

  // multer Türkçe adı latin1 çözüyor — alıcıya düzgün adla gitsin
  const serbestEkler = (req.uploadedFiles || []).map((f) => ({ filename: dosyaAdiDuzelt(f.originalname), content: f.buffer }));
  const sonuc = await svc.mailGonder(talep, {
    to: parseList(to), cc: parseList(cc), subject, body, istekId, secilen, ekOrnekler, ekleriSec, serbestEkler,
    serbestDosyalar: req.uploadedFiles || [], user: req.user
  });
  const guncelTalep = await IslemTalebi.findById(talep._id).catch(() => null);
  res.json({ success: true, data: { ...sonuc, talep: guncelTalep }, message: 'SMTP maili kabul etti' });
});

// İstenen evraka örnek/şablon dosya yükle (firmaya bu dosya gönderilir)
exports.talepOrnekDosyaYukle = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  const evrak = talep.istenenEvraklar.id(req.params.evrakId);
  if (!evrak) { const e = new Error('Evrak kalemi bulunamadı.'); e.code = 'BAD_INPUT'; throw e; }
  const files = req.uploadedFiles || [];
  if (!files.length) { const e = new Error('Dosya seçilmedi.'); e.code = 'BAD_INPUT'; throw e; }

  const eklenenler = [];
  try {
  for (const file of files) {
    const kayit = await svc.dosyaKaydet(talep, file, 'Ornek_Sablonlar');
    eklenenler.push({
      dosyaAdi: kayit.orijinalAd, fileUrl: kayit.fileUrl, filePath: kayit.filePath,
      mimeType: kayit.mimeType, fileSize: kayit.fileSize
    });
  }
  // Dosya depolanırken evrak listesi değişebilir. Örnekleri güncel satırdan oku ve
  // sürüm tutuyorsa yalnız o satıra yaz. Başka bir yükleme aynı anda gelirse yeniden oku.
  for (let deneme = 0; deneme < 3; deneme += 1) {
    const guncelTalep = await talepBul(talep.id);
    const guncelEvrak = guncelTalep.istenenEvraklar.id(evrak._id);
    if (!guncelEvrak) break;
    const ornekler = [...svc.ornekDosyalari(guncelEvrak), ...eklenenler];
    const degisimTarihi = new Date();
    const guncellenen = await IslemTalebi.findOneAndUpdate({
      _id: guncelTalep._id,
      aktif: { $ne: false },
      ...(talep.evrakTalepSistemi && require('../utils/evrakTalepDurumu').evrakTalepIslemKosulu(talep)),
      'istenenEvraklar._id': guncelEvrak._id,
      __v: guncelTalep.__v ?? { $exists: false }
    }, {
      $set: { 'istenenEvraklar.$.ornekDosyalar': ornekler, 'istenenEvraklar.$.ornekDosya': ornekler[0],
        ...(guncelTalep.evrakTalepSistemi && { evrakTalepYayinda: false }) },
      $max: { 'sonDegisiklikler.not': degisimTarihi },
      $inc: { __v: 1 }
    }, { new: true });
    if (guncellenen) {
      await guncellenen.dashboardDegisiminiYansit({ not: guncellenen.sonDegisiklikler.not });
      return res.json({ success: true, data: guncellenen, message: 'Örnek dosya yüklendi' });
    }
  }
  const e = new Error('Evrak listesi değişti. Listeyi yenileyip örneği tekrar yükleyin.');
  e.code = 'ORNEK_KAYIT_CAKISMASI';
  throw e;
  } catch (error) {
    if (talep.evrakTalepSistemi) await Promise.allSettled(eklenenler.map((e) => storageService.deleteFile(e)));
    throw error;
  }
});

// Firma yüklemesini sil (yanlış/mükerrer dosya)
// 📥 Yüklenen dosyayı indir
// Müşteri: "Yüklediğimiz belgeler açılmıyor/indirilmiyor".
// Kök neden: kayıttaki fileUrl GÖRELİ bir yol ("/uploads/tesvik-evrak/...") ve arayüz onu
// doğrudan <a href> olarak veriyordu. Tarayıcı göreli yolu FRONTEND origin'ine göre çözüyor,
// backend'e değil; SPA catch-all index.html döndürünce dosya yerine HTML iniyordu.
// Çözüm, kardeş modüldeki (tesvikMakine) desenin aynısı: auth'lu indirme ucu + blob.
exports.talepDosyaIndir = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id, { pasifDahil: true });
  const { dosyaId } = req.params;

  // Aynı uç hem firmanın yüklediği evrakları hem de örnek/şablon dosyaları verir
  const yuklenen = talep.yuklenenEvraklar.id(dosyaId);
  if (yuklenen) {
    return storageService.serveFile({
      fileUrl: yuklenen.fileUrl,
      filePath: yuklenen.filePath,
      mimeType: yuklenen.mimeType,
      originalName: yuklenen.orijinalAd || yuklenen.dosyaAdi,
      fileName: yuklenen.dosyaAdi
    }, res);
  }

  const istenen = talep.istenenEvraklar.id(dosyaId);
  const ornek = svc.ornekDosyayiSec(istenen, req.query?.ornek ?? 0);
  if (ornek) {
    return storageService.serveFile({
      fileUrl: ornek.fileUrl, filePath: ornek.filePath, mimeType: ornek.mimeType,
      originalName: ornek.dosyaAdi, fileName: ornek.dosyaAdi
    }, res);
  }

  const e = new Error('Dosya bulunamadı.'); e.code = 'BAD_INPUT'; throw e;
});

// 📦 Firmanın yüklediği evrakların tamamı tek ZIP
// Müşteri (21.09.2026): "Yüklenen evrakları tek tek değil de toplu bir şekilde indirebilme özelliği
// ekleyebilirsek çok işimize yarar." Dosyalar istenen evrak adına göre klasörlenir. Alınamayan dosya
// ZIP'i düşürmez: adı ALINAMAYAN_DOSYALAR.txt içine yazılır (kullanıcı eksik olduğunu görsün).
exports.talepTopluIndir = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id, { pasifDahil: true });
  const dosyalar = talep.yuklenenEvraklar || [];
  if (!dosyalar.length) { const e = new Error('İndirilecek evrak yok.'); e.code = 'BAD_INPUT'; throw e; }
  await svc.topluZipYaz(talep, res);
});

exports.talepYuklenenSil = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  const dosya = talep.yuklenenEvraklar.id(req.params.dosyaId);
  if (!dosya) { const e = new Error('Dosya bulunamadı.'); e.code = 'BAD_INPUT'; throw e; }
  dosya.deleteOne();
  talep.durumTazele();
  await talep.save();
  try {
    await storageService.deleteFile({ fileUrl: dosya.fileUrl, filePath: dosya.filePath });
  } catch (err) { console.warn('⚠️ [islemEvrak] dosya silinemedi:', err && err.message); }
  res.json({ success: true, data: talep, message: 'Dosya silindi' });
});

// Personel firmanın eklediği belge satırını kaldırır (yüklenmiş dosyalar kalır, ayrıca silinebilir)
exports.talepFirmaEkiSil = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  const ek = talep.firmaEkBelgeleri.id(req.params.ekId);
  if (!ek) { const e = new Error('Belge bulunamadı.'); e.code = 'TALEP_NOT_FOUND'; throw e; }
  ek.deleteOne();
  await talep.save();
  res.json({ success: true, data: talep, message: 'Firmanın eklediği belge kaldırıldı' });
});

// Maile özel eki linkten kaldırır. Gönderilmiş mail değişmez; depodaki kopya iz olarak kalır.
exports.talepMailEkiSil = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  if (talep.evrakTalepSistemi) talep.evrakTalepYayinda = false;
  const ek = talep.mailEkleri.id(req.params.ekId);
  if (!ek) { const e = new Error('Ek bulunamadı.'); e.code = 'TALEP_NOT_FOUND'; throw e; }
  ek.deleteOne();
  await talep.save();
  res.json({ success: true, data: talep, message: 'Ek linkten kaldırıldı' });
});

exports.talepSil = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id, { pasifDahil: true });
  if (talep.evrakTalepSistemi) {
    await require('../services/islemEvrak/evrakTalepService').talepKaldir(req.params.id, req.user);
    return res.json({ success: true, message: 'Talep kaldırıldı' });
  }
  talep.aktif = false;
  await talep.save();
  res.json({ success: true, message: 'Talep kaldırıldı' });
});

// 🔁 Gelen evrak eksik / hatalı → tekrar iste. Müşteri (09.10.2026): "Firma evrak gönderince eksik veya
// yanlış yüklese de işlem tamamlanıyor, biz aynı maili tekrar revize edip aynı link üzerinden
// gönderebilirsek iyi olur." Evrak "gelmedi"ye döner (dosyalar silinmez), talep tamamlanmış olmaktan çıkar,
// firmaya yükleme sayfasında not görünür; devam maili bu evrakları notuyla listeler.
exports.talepTekrarIste = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  const evrak = talep.istenenEvraklar.id(req.params.evrakId);
  if (!evrak) { const e = new Error('İstenen evrak bulunamadı.'); e.code = 'TALEP_NOT_FOUND'; throw e; }
  const not = String(req.body?.not ?? '').trim();
  if (not.length > 1000) { const e = new Error('Not en fazla 1000 karakter olabilir.'); e.code = 'BAD_INPUT'; throw e; }
  evrak.tekrarIstemeTarihi = new Date();
  evrak.tekrarIstemeNotu = not;
  evrak.tekrarIsteyenAdi = req.user?.adSoyad || '';
  talep.sonGuncelleyen = req.user?._id;
  talep.durumTazele();
  await talep.save();
  res.json({ success: true, data: talep, message: `"${evrak.ad}" tekrar istenecek` });
});

// Yanlışlıkla işaretlendiyse geri al: evrak eski yüklemesiyle yeniden "geldi" sayılır
exports.talepTekrarIstemeGeriAl = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  const evrak = talep.istenenEvraklar.id(req.params.evrakId);
  if (!evrak) { const e = new Error('İstenen evrak bulunamadı.'); e.code = 'TALEP_NOT_FOUND'; throw e; }
  evrak.tekrarIstemeTarihi = undefined;
  evrak.tekrarIstemeNotu = '';
  evrak.tekrarIsteyenAdi = '';
  talep.sonGuncelleyen = req.user?._id;
  talep.durumTazele();
  await talep.save();
  res.json({ success: true, data: talep, message: `"${evrak.ad}" için tekrar isteme geri alındı` });
});

exports.talepLinkUret = wrap(async (req, res) => {
  const talep = await talepBul(req.params.id);
  if (talep.evrakTalepSistemi) throw Object.assign(new Error('Evrak Talep sekmesindeki ortak müşteri bağlantısını kullanın.'), { status: 400 });
  const uploadLink = await svc.ensureUploadLink(talep, { days: Number(req.body?.gun) || undefined });
  res.json({ success: true, data: { uploadLink, token: talep.uploadToken } });
});

// ───────── PUBLIC (token ile, AUTH YOK) ─────────

// Firmanın bir talebe ekleyebileceği belge sayısı (yükleme sayfasındaki "+ Ek belge")
const EK_BELGE_SINIRI = 20;

function publicTalepVerisi(talep) {
  const portal = talep.evrakTalepSistemi && require('../services/islemEvrak/evrakTalepService');
  const ozet = portal && require('../utils/evrakTalepDurumu').evrakTalepOzeti(talep);
  const yanitDurumlari = talep.evrakTalepSistemi ? new Map(require('../utils/evrakTalepDurumu').evrakTalepYanitlari(talep)
    .map(({ evrak, dosyaGeldi, aciklamaGecerli }) => [String(evrak._id), { dosyaGeldi, aciklamaGecerli }])) : null;
  // Eski kayıttaki mailGovdesi gönderimden sonra değişmiş bir taslak olabilir.
  // Yalnız SMTP tarafından kabul edilen gönderimin ayrı kopyası paylaşılır.
  const gonderilenMail = !talep.evrakTalepSistemi && talep.sonGonderilenMail?.tarih ? talep.sonGonderilenMail : null;
  // Alıcılar, personel notları ve SMTP kayıtları public cevaba dahil edilmez.
  return {
    firmaAdi: talep.firmaAdi,
    islemAdi: talep.islemTuruAdi,
    varyantAd: talep.varyantAd || '',
    ...(talep.evrakTalepSistemi && { evrakTalepSistemi: true, metin: htmlTemizle(talep.evrakTalepMetni || ''),
      talepNo: talep.evrakTalepNo, talepTarihi: talep.evrakTalepTarihi,
      ...ozet, yuklemeSilinebilir: portal.yuklemeSilinebilir(talep, ozet),
      yuklenenEvraklar: portal.paylasilanYuklemeler(talep).map((d) => ({
        id: d._id, istenenEvrakId: d.istenenEvrakId || null, istenenEvrakAdi: d.istenenEvrakAdi,
        dosyaAdi: d.orijinalAd || d.dosyaAdi, mimeType: d.mimeType, fileSize: d.fileSize, yuklemeTarihi: d.yuklemeTarihi
      })),
      ekler: (talep.mailEkleri || []).map((e) => ({ id: e._id, _id: e._id, dosyaAdi: e.dosyaAdi,
        aciklama: e.aciklama || '', mimeType: e.mimeType, fileSize: e.fileSize })) }),
    gonderilenMail: gonderilenMail ? {
      konu: gonderilenMail.konu || '',
      govde: htmlMi(gonderilenMail.govde) ? htmlTemizle(gonderilenMail.govde) : (gonderilenMail.govde || ''),
      tarih: gonderilenMail.tarih
    } : null,
    // Bütün gönderilmiş mailler (en yeni önce) ve her birinin linke konmuş ekleri — müşteri (23.10.2026)
    gonderilenMailler: talep.evrakTalepSistemi ? [] : svc.firmaIcinGonderilenMailler(talep),
    // Maile yazılmayan evrak firmaya da gösterilmez: aksi halde firma, mailde
    // hiç bahsedilmeyen bir belgeyi portalde görüp kafası karışıyordu.
    istenenEvraklar: (talep.istenenEvraklar || []).filter((e) => e.zorunlu !== false).map((e) => ({
      id: e._id, ad: e.ad, aciklama: e.aciklama, zorunlu: e.zorunlu, geldiMi: e.geldiMi, yuklenememeNedeni: e.yuklenememeNedeni || '',
      ...(yanitDurumlari && yanitDurumlari.get(String(e._id))),
      // Personel "eksik / hatalı" dediyse firma bunu ve notunu görür; yeni dosya gelene kadar bekler
      tekrarIstendi: !!e.tekrarIstemeTarihi && !e.geldiMi,
      tekrarIstemeNotu: e.tekrarIstemeTarihi ? (e.tekrarIstemeNotu || '') : '',
      ornekDosyaVar: svc.ornekDosyalari(e).length > 0,
      ornekDosyaAdi: svc.ornekDosyalari(e)[0]?.dosyaAdi || '',
      ornekDosyalar: svc.ornekDosyalari(e).map((o, indeks) => ({ indeks, dosyaAdi: o.dosyaAdi || 'Örnek dosya' }))
    })),
    // Firmanın kendi eklediği belgeler — yalnız bu talepte görünür
    ekBelgeler: (talep.firmaEkBelgeleri || []).map((b) => ({
      id: b._id, ad: b.ad,
      geldiMi: (talep.yuklenenEvraklar || []).some((y) => String(y.istenenEvrakId || '') === String(b._id))
    })),
    ekBelgeSiniri: EK_BELGE_SINIRI,
    maxUploadMB: Number(process.env.MAX_UPLOAD_MB) || 100
  };
}
exports.publicTalepVerisi = publicTalepVerisi;

exports.publicBilgi = async (req, res) => {
  try {
    const sonuc = await svc.resolveByToken(req.params.token);
    if (!sonuc) return res.status(404).json({ success: false, message: 'Bağlantı bulunamadı veya geçersiz.' });
    if (sonuc.expired) return res.status(410).json({ success: false, message: 'Bağlantının süresi dolmuş. Lütfen yetkiliyle iletişime geçin.' });
    const { talep } = sonuc;
    res.json({ success: true, data: publicTalepVerisi(talep) });
  } catch (err) {
    console.error('🚨 [islemEvrak] publicBilgi:', err && err.message);
    res.status(500).json({ success: false, message: 'Bilgi alınamadı.' });
  }
};

/**
 * 📎 Firmaya gönderdiğimiz örnek/şablon dosyayı yükleme sayfasından indir (token ile, AUTH YOK)
 * GET /api/islem-evrak/public/:token/ornek/:evrakId
 *
 * Müşteri (29.09.2026): "Bu belge yükleme linkinde mailde gönderdiğimiz ekleri de gösterme/gönderme
 * şansımız var mı acaba? Bazen mail gönderilmiyor yükleme linkini whatsapptan vs. yolluyoruz da o
 * linkte kompakt olarak ekler de görünse çok iyi olur."
 * Maile eklenen dosyalar zaten istenen evrak satırlarındaki örnek dosyalardır; aynı dosya burada da
 * verilir. Mailde İSTENMEYEN (zorunlu=false) satırın örneği paylaşılmaz — mail eki kuralıyla aynı.
 */
exports.publicOrnekIndir = async (req, res) => {
  try {
    const sonuc = await svc.resolveByToken(req.params.token);
    if (!sonuc) return res.status(404).json({ success: false, message: 'Bağlantı bulunamadı veya geçersiz.' });
    if (sonuc.expired) return res.status(410).json({ success: false, message: 'Bağlantının süresi dolmuş.' });

    const evrak = sonuc.talep.istenenEvraklar.id(req.params.evrakId);
    if (!evrak || evrak.zorunlu === false) {
      return res.status(404).json({ success: false, message: 'Örnek dosya bulunamadı.' });
    }
    const ornek = svc.ornekDosyayiSec(evrak, req.query?.ornek ?? 0);
    if (!ornek || !(ornek.fileUrl || ornek.filePath)) {
      return res.status(404).json({ success: false, message: 'Bu evrak için örnek dosya yok.' });
    }
    return storageService.serveFile({
      fileUrl: ornek.fileUrl, filePath: ornek.filePath,
      originalName: ornek.dosyaAdi, fileName: ornek.dosyaAdi
    }, res);
  } catch (err) {
    console.error('🚨 [islemEvrak] publicOrnekIndir:', err && err.message);
    res.status(500).json({ success: false, message: 'Örnek dosya indirilemedi.' });
  }
};

exports.publicYukle = async (req, res) => {
  const yeniKayitlar = [];
  let yeniPortal = false;
  let kaydedildi = false;
  try {
    const sonuc = await svc.resolveByToken(req.params.token);
    if (!sonuc) return res.status(404).json({ success: false, message: 'Bağlantı bulunamadı veya geçersiz.' });
    if (sonuc.expired) return res.status(410).json({ success: false, message: 'Bağlantının süresi dolmuş.' });
    const { talep } = sonuc;
    yeniPortal = talep.evrakTalepSistemi === true;

    const files = req.uploadedFiles || (req.file ? [req.file] : []);
    if (!files.length) return res.status(400).json({ success: false, message: 'Lütfen en az bir dosya seçin.' });

    const evrakId = (req.body && req.body.istenenEvrakId) || null;
    const yukleyenAdi = ((req.body && req.body.yukleyenAdi) || '').toString().slice(0, 120);
    // Hedef: personelin istediği evrak ya da firmanın kendi eklediği belge
    const istenen = evrakId ? talep.istenenEvraklar.id(evrakId) : null;
    const firmaEki = evrakId && !istenen ? talep.firmaEkBelgeleri.id(evrakId) : null;
    const hedefEvrak = istenen || firmaEki;

    if (evrakId && (!hedefEvrak || (istenen && istenen.zorunlu === false))) {
      return res.status(400).json({ success: false, message: 'İstenen evrak bulunamadı.' });
    }
    for (const file of files) {
      const kayit = await svc.dosyaKaydet(talep, file, 'Gelen');
      yeniKayitlar.push(kayit);
      talep.yuklenenEvraklar.push({
        istenenEvrakId: hedefEvrak ? hedefEvrak._id : undefined,
        istenenEvrakAdi: hedefEvrak ? hedefEvrak.ad : '',
        ...kayit,
        yukleyenAdi
      });
    }
    talep.durumTazele();
    await talep.save();
    kaydedildi = true;

    // 🔔 Sorumluya bilgilendirme — mail + sistem bildirimi (best-effort: firma bundan etkilenmez)
    //
    // Müşteri (29.09.2026): "belge yüklendi diye mail bilgi@gmplanlama.com'a düşüyor ya, onu takibi
    // yapan'a düşürtebilir miyiz? Takibi yapan atanmamışsa, maili kim gönderdi ise ona düşsün." —
    // ve bildirimler sekmesi için: "bildirim olarak da düşebilir mi?"
    try {
      const { kullaniciIdleri, adresler } = await svc.yuklemeBildirimAlicilari(talep);
      const satirlar = [
        `Firma : ${talep.firmaAdi}`,
        `İşlem : ${talep.islemTuruAdi}${talep.varyantAd ? ` (${talep.varyantAd})` : ''}`,
        `Evrak : ${hedefEvrak ? `${hedefEvrak.ad}${firmaEki ? ' (firmanın eklediği belge)' : ''}` : 'Belirtilmedi'}`,
        `Adet  : ${files.length}`,
        yukleyenAdi ? `Yükleyen: ${yukleyenAdi}` : ''
      ].filter(Boolean);

      // İki kanal bağımsızdır: SMTP kesintisi uygulama içindeki haberi engellememeli.
      const gonderimler = kullaniciIdleri.map((uid) => Notification.createNotification({
        title: `Firmadan evrak geldi — ${talep.firmaAdi}`.slice(0, 100),
        message: satirlar.join(' · ').slice(0, 500),
        type: 'info', category: 'general', priority: 'medium', userId: uid,
        actionButton: { text: 'Talebi Aç', url: `/islem-evrak/${talep._id}`, action: 'navigate' }
      }));
      if (mailService.isConfigured() && adresler.length) {
        gonderimler.push(mailService.sendMail({
          to: adresler.join(', '),
          subject: `Gmplansis Belge Takip Bildirimi — ${talep.firmaAdi} evrak yükledi`,
          text: ['İşlem ve Evrak bağlantısı üzerinden yeni evrak yüklendi:', '', ...satirlar].join('\n')
        }));
      }
      const sonuclar = await Promise.allSettled(gonderimler);
      sonuclar.filter((r) => r.status === 'rejected').forEach((r) => {
        console.error('🚨 [islemEvrak] yükleme bildirim kanalı:', r.reason?.message || r.reason);
      });
    } catch (e) { console.error('🚨 [islemEvrak] yükleme bildirimi:', e && e.message); }

    res.json({
      success: true,
      message: files.length > 1 ? `${files.length} dosyanız yüklendi. Teşekkür ederiz.` : 'Dosyanız yüklendi. Teşekkür ederiz.',
      count: files.length
    });
  } catch (err) {
    if (yeniPortal && !kaydedildi) await Promise.allSettled(yeniKayitlar.map((d) => storageService.deleteFile(d)));
    if (yeniPortal && (err.status === 409 || err.name === 'DocumentNotFoundError')) {
      return res.status(409).json({ success: false, message: 'Bağlantı veya talep değişti. Sayfayı yenileyin.' });
    }
    if (err && err.code === 'UNSUPPORTED_FILE_TYPE') return res.status(415).json({ success: false, message: err.message });
    console.error('🚨 [islemEvrak] publicYukle:', err && (err.stack || err.message));
    res.status(500).json({ success: false, message: 'Dosya yüklenemedi. Lütfen tekrar deneyin.' });
  }
};

// ➕ Firma kendi belgesini ekler (ad), sonra o satırdan yükler — bkz. IslemTalebi.firmaEkBelgeleri
exports.publicEkBelgeEkle = async (req, res) => {
  try {
    const sonuc = await svc.resolveByToken(req.params.token);
    if (!sonuc) return res.status(404).json({ success: false, message: 'Bağlantı bulunamadı veya geçersiz.' });
    if (sonuc.expired) return res.status(410).json({ success: false, message: 'Bağlantının süresi dolmuş.' });
    const { talep } = sonuc;
    const ad = String(req.body?.ad || '').replace(/\s+/g, ' ').trim();
    if (ad.length < 2 || ad.length > 200) {
      return res.status(400).json({ success: false, message: 'Belge adı 2–200 karakter olmalı.' });
    }
    const ayni = (x) => String(x || '').toLocaleLowerCase('tr') === ad.toLocaleLowerCase('tr');
    const mevcut = (talep.firmaEkBelgeleri || []).find((b) => ayni(b.ad));
    if (mevcut) return res.json({ success: true, data: { id: mevcut._id, ad: mevcut.ad }, message: 'Bu belge zaten listede.' });
    if ((talep.firmaEkBelgeleri || []).length >= EK_BELGE_SINIRI) {
      return res.status(400).json({ success: false, message: `En fazla ${EK_BELGE_SINIRI} ek belge eklenebilir.` });
    }
    talep.firmaEkBelgeleri.push({ ad, ekleyenAdi: String(req.body?.ekleyenAdi || '').trim().slice(0, 120) });
    await talep.save();
    const yeni = talep.firmaEkBelgeleri[talep.firmaEkBelgeleri.length - 1];
    return res.json({ success: true, data: { id: yeni._id, ad: yeni.ad }, message: 'Belge eklendi — şimdi dosyasını yükleyebilirsiniz.' });
  } catch (err) {
    if (err.status === 409 || ['DocumentNotFoundError', 'VersionError'].includes(err.name)) {
      return res.status(409).json({ success: false, message: 'Bağlantı veya talep değişti. Sayfayı yenileyin.' });
    }
    console.error('🚨 [islemEvrak] publicEkBelgeEkle:', err && err.message);
    return res.status(500).json({ success: false, message: 'Belge eklenemedi. Lütfen tekrar deneyin.' });
  }
};

// ➖ Firma kendi eklediği belge satırını kaldırır. Müşteri (23.10.2026): "Burada eklediklerimizi silemiyoruz".
// Satıra yüklenmiş dosyalar SİLİNMEZ — personel tarafında kalır (adı ve "Firma eki" iziyle); firmanın
// listesinden yalnız satır kalkar. Veri kaybı olmasın diye bilerek böyle.
exports.publicEkBelgeSil = async (req, res) => {
  try {
    const sonuc = await svc.resolveByToken(req.params.token);
    if (!sonuc) return res.status(404).json({ success: false, message: 'Bağlantı bulunamadı veya geçersiz.' });
    if (sonuc.expired) return res.status(410).json({ success: false, message: 'Bağlantının süresi dolmuş.' });
    const { talep } = sonuc;
    const ek = talep.firmaEkBelgeleri.id(req.params.ekId);
    if (!ek) return res.status(404).json({ success: false, message: 'Belge bulunamadı.' });
    ek.deleteOne();
    await talep.save();
    return res.json({ success: true, message: 'Belge listeden kaldırıldı.' });
  } catch (err) {
    if (err.status === 409 || ['DocumentNotFoundError', 'VersionError'].includes(err.name)) {
      return res.status(409).json({ success: false, message: 'Bağlantı veya talep değişti. Sayfayı yenileyin.' });
    }
    console.error('🚨 [islemEvrak] publicEkBelgeSil:', err && err.message);
    return res.status(500).json({ success: false, message: 'Belge kaldırılamadı. Lütfen tekrar deneyin.' });
  }
};

// 📎 Mailde gönderilen (maile özel) eki linkten indir
exports.publicMailEkiIndir = async (req, res) => {
  try {
    const sonuc = await svc.resolveByToken(req.params.token);
    if (!sonuc) return res.status(404).json({ success: false, message: 'Bağlantı bulunamadı veya geçersiz.' });
    if (sonuc.expired) return res.status(410).json({ success: false, message: 'Bağlantının süresi dolmuş.' });
    const ek = sonuc.talep.mailEkleri.id(req.params.ekId);
    if (!ek || !(ek.fileUrl || ek.filePath)) return res.status(404).json({ success: false, message: 'Ek bulunamadı.' });
    return storageService.serveFile({
      fileUrl: ek.fileUrl, filePath: ek.filePath, mimeType: ek.mimeType,
      originalName: ek.dosyaAdi, fileName: ek.dosyaAdi
    }, res);
  } catch (err) {
    console.error('🚨 [islemEvrak] publicMailEkiIndir:', err && err.message);
    return res.status(500).json({ success: false, message: 'Ek indirilemedi.' });
  }
};

// Dosya temin edilemiyorsa firma gerekçesini aynı evraka kaydeder.
exports.publicNedenKaydet = async (req, res) => {
  try {
    const sonuc = await svc.resolveByToken(req.params.token);
    if (!sonuc) return res.status(404).json({ success: false, message: 'Bağlantı bulunamadı veya geçersiz.' });
    if (sonuc.expired) return res.status(410).json({ success: false, message: 'Bağlantının süresi dolmuş.' });
    const { talep } = sonuc;
    const neden = req.body?.neden;
    if (typeof neden !== 'string' || !neden.trim() || neden.trim().length > 2000) {
      return res.status(400).json({ success: false, message: 'Lütfen 1–2000 karakter arasında bir neden yazın.' });
    }
    const evrak = talep.istenenEvraklar.find(e => String(e._id) === String(req.body?.istenenEvrakId));
    if (!evrak || evrak.zorunlu === false) return res.status(400).json({ success: false, message: 'İstenen evrak bulunamadı.' });
    evrak.yuklenememeNedeni = neden.trim();
    evrak.nedenBildirimTarihi = new Date();
    talep.durumTazele();
    await talep.save();
    return res.json({ success: true, message: 'Neden kaydedildi. Evrak yanıtlandı olarak işaretlendi.' });
  } catch (err) {
    if (err.status === 409 || ['DocumentNotFoundError', 'VersionError'].includes(err.name)) {
      return res.status(409).json({ success: false, message: 'Bağlantı veya talep değişti. Sayfayı yenileyin.' });
    }
    return res.status(500).json({ success: false, message: 'Neden kaydedilemedi. Lütfen tekrar deneyin.' });
  }
};
