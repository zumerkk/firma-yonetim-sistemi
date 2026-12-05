// 📋 Dosya İş Akış Takip Sistemi - MongoDB Model
// Her belge talebi için iş akışı takibi

const mongoose = require('mongoose');

// ============================================================================
// 📌 TALEP TÜRLERİ (71 adet - CSV'den)
// ============================================================================
const TALEP_TURLERI = [
  'Belge Başvuru Talebi',
  'Belge Devir Talebi',
  'Belge İthal Makine Devir Vazgeç Revize Talebi',
  'Belge Kapatma Revize Talebi',
  'Belge Yerli Makine Devir Vazgeç Revize Talebi',
  'Birleştirme/Bölünme Yoluyla Belge Devir Talebi',
  'Destek Unsuru Revize Talebi',
  'Devir Öncesi Fatura Açma Revize Talebi',
  'Elektrik Gücü Revize Talebi',
  'Enerji Desteği Belge Talebi',
  'Enerji Desteği Ekspertiz Başvuru Talebi',
  'Enerji Desteği Fatura Ödeme Talebi',
  'Enerji Desteği Revize Talebi',
  'Eski Belgeden Devir İşlemi',
  'Eski Belgeden Devir İşlemi İthal Revize',
  'Faiz Desteği Başvuru Talebi',
  'Faiz Desteği İptal',
  'Faiz Yatırım Gerçekleşme Tespit Talebi',
  'Fatura Aktif Hale Getirme Talebi',
  'Finansal Kiralama Revize Talebi',
  'Firma Başvuru Talebi',
  'Gümrük Gerçekleşme Ek Süre Revize Talebi',
  'Harcama Belgesi Aktif Hale Getirme Talebi',
  'İthal Finansal Kiralama Vazgeçme',
  'İthal Liste Finansal Kiralama',
  'İhraç İthal İzin Revize Talebi',
  'İhraç İzin Revize Talebi',
  'İhraç Yerli İzin Revize Talebi',
  'İptal Belge Aktifleştirme Revize Talebi',
  'İstihdam Revize Talebi',
  'İthal Makine Revize Talebi',
  'İthal Sat Geri Kirala',
  'İthal Satış Vazgeçme Revize Talebi',
  'İthal Teçhizat Devir Revize Talebi',
  'Kapalı Belge Açma Revize Talebi',
  'Kapalı Belge Fatura Girişi',
  'Kapalı Belge Fatura Revize Talebi',
  'Kapalı Belge İşlem Talebi',
  'Kapasite Revize Talebi',
  'Kiralama İzin Revize Talebi',
  'Makine Kiralama İthal İzin Talebi',
  'Makine Kiralama Yerli İzin Talebi',
  'Nitelikli Gerçekleşen Harcama Tespiti',
  'Nitelikli Personel Başvuru Talebi',
  'Nitelikli Personel Destek Ödemesi Talebi',
  'Özel Şart Revize Talebi',
  'Resen Belge İptal Revize Talebi',
  'Resen Belge Kapatma Revize Talebi',
  'Resen Belge Kapatma Talebi',
  'Resen Enerji Desteği Talebi',
  'Resen Enerji Tüketim Bilgileri Talebi',
  'Resen İptal Başvurusu',
  'Resen İşlem Başvuru Talebi',
  'Resen Müeyyide İşlemi',
  'Resen Nitelikli Ödeme Düzeltme',
  'Resen Nitelikli Personel Yararlanıcı Talebi',
  'Sabit Yatırım Finansman Revize Talebi',
  'Satış İzin Revize Talebi',
  'Satış İthal İzin Revize Talebi',
  'Satış Yerli İzin Revize Talebi',
  'Süre Revize Talebi',
  'Teminatlı İthalatı Belgeye Dönüştürme Başvuru Talebi',
  'Yatırım Cinsi Revize Talebi',
  'Yatırım Finansman Revize Talebi',
  'Yatırım Yeri Revize Talebi',
  'Yerli Finansal Kiralama Vazgeçme',
  'Yerli Liste Finansal Kiralama',
  'Yerli Makine Revize Talebi',
  'Yerli Sat Geri Kirala',
  'Yerli Satış Vazgeçme Revize Talebi',
  'Yerli Teçhizat Devir Revize Talebi'
];

// ============================================================================
// 📌 DURUM KODLARİ (İş Akışı State Machine)
// ============================================================================
const DURUM_KODLARI = [
  // 1- MÜRACAAT ÖNCESİ
  '2.1.1_GORUSULUYOR',
  '2.1.2_BEKLE_EVRAK_TAMAM_FIYAT',
  '2.1.3_FIYAT_TAMAM_EVRAK_BEKLE',
  '2.1.4_MURACAAT_HAZIRLANIYOR',
  '2.1.5_BAKANLIK_ODEMESI_BEKLENIYOR', // müşteri: Müracaat Öncesi en alta "Bakanlık Ödemesi Bekleniyor"
  // 2- KURUM DEĞERLENDİRME (müşteri: yeni iş akışı — Başvuru Yapıldı eklendi;
  // irtibat alt-durumları ve GM iptal eski kayıtlar bozulmasın diye enumda tutulur, UI'da gösterilmez)
  '2.2.0_BASVURU_YAPILDI',
  '2.2.1_KURUM_DEGERLENDIRME',
  '2.2.1.1_KURUM_BEKLENIYOR',
  '2.2.1.1.1_KURUM_IRTIBAT_SAGLANDI',
  '2.2.1.1.2_KURUM_IRTIBAT_SAGLANAMADI',
  '2.2.1.1.3_KURUM_KENDI_HALINDE',
  '2.2.3_KURUM_EKSIK',
  '2.2.3.1_EKSIK_FIRMADAN_BEKLENIYOR',
  '2.2.3.2_EKSIK_BIZDEN_BEKLENIYOR',
  '2.2.3.3_EKSIK_HEM_FIRMA_HEM_BIZDEN',
  // 2.3 KURUM SONUÇLANMA
  '2.3.1_SONUC_FIRMAYA_ILETILDI',
  '2.3.2_SONUC_BEKLETILECEK',
  '2.3.3_TALEP_FIRMA_IPTAL',
  '2.3.4_TALEP_GM_IPTAL',
  '2.3.5_SONUCLANDI', // müşteri: 4d- Sonuçlandı
  '2.3.6_BELGEYE_YANSITILDI' // müşteri: Sonuçlandı'nın altına "Belgeye Yansıtıldı"
];

// Ana Aşamalar (müşteri: 4 ana aşama — Kurum Eksik ana aşama oldu;
// MURACAAT_SONRASI eski kayıtlar için enumda tutulur)
const ANA_ASAMALAR = [
  'MURACAAT_ONCESI',
  'KURUM_DEGERLENDIRME',
  'KURUM_EKSIK',
  'MURACAAT_SONRASI',
  'KURUM_SONUCLANMA',
  'TAMAMLANDI'
];

// 📁 Dosya Türleri (yüklemeden önce seçilir — müşteri talebi)
const DOSYA_TURLERI = [
  'ETUYS Talep Görüntüsü', // müşteri: eski adı "ETUYS Sistem Görüntüsü" idi
  'ETUYS Eksik Görüntüsü', // müşteri: talep ve sonuç görüntüsünün arasında yer alsın
  'ETUYS Sonuç Görüntüsü', // müşteri: bu yüklenmeden talep "Sonuçlandı"ya alınamaz
  'Görüşme Sırası Talep Dosyaları',
  'Eksik Tamamlama Evrakları', // müşteri: eski adı "Eksik Bildirimleri" idi
  // müşteri (Ödemeler modülü): "Birde bunlara yine notlu dosya ekleyebilelim."
  // Dekont/fatura gibi ödeme evrakları bu türle yüklenir; dosya şemasındaki
  // `aciklama` alanı zaten not yazmaya izin veriyor.
  'Ödeme Belgesi'
];

// Kullanımdan kalkan tür adları — eski kayıtlar validasyondan geçsin diye enum'da tutulur,
// arayüzde gösterilmez. Sunucu açılışında yeni ada taşınır (server.js migrasyonu).
const ESKI_DOSYA_TURLERI = ['ETUYS Sistem Görüntüsü', 'Eksik Bildirimleri'];
const DOSYA_TURU_ESLESTIRME = {
  'ETUYS Sistem Görüntüsü': 'ETUYS Talep Görüntüsü',
  'Eksik Bildirimleri': 'Eksik Tamamlama Evrakları'
};

// Talebin "Sonuçlandı" durumuna geçebilmesi için zorunlu dosya türü
const SONUC_ZORUNLU_DOSYA_TURU = 'ETUYS Sonuç Görüntüsü';

// 📦 KAPAMA TALEPLERİ — müşteri (21.09.2026): "Kapama taleplerini arşiv kısmının sol tarafına
// alabilir miyiz ayrı olarak? Çok işlem yapılmıyor kapama taleplerinde arşiv gibi ayrı görünsün."
// Canlıda (21.09.2026) aktif 112 talebin 65'i "Belge Kapatma Revize Talebi" idi; ana listeyi
// kalabalıklaştıran bunlar. "Kapalı Belge ..." türleri kapanmış belge üzerindeki işlemler, kapama
// talebi değil — bilerek dışarıda.
const KAPAMA_TALEP_TURLERI = [
  'Belge Kapatma Revize Talebi',
  'Resen Belge Kapatma Revize Talebi',
  'Resen Belge Kapatma Talebi'
];

// Talebi "sonuçlandı" sayan durumlar: sonuclanmaTarihi bunlara ilk geçişte damgalanır
const SONUC_DURUMLARI = ['2.3.5_SONUCLANDI', '2.3.6_BELGEYE_YANSITILDI'];

// E-TUYS takip kutusu yalnız bu aşamalarda (MURACAAT_SONRASI: migrasyon öncesi eski ad)
const ETUYS_TAKIP_ASAMALARI = ['KURUM_DEGERLENDIRME', 'MURACAAT_SONRASI'];

// 📄 Belge Durumları (belgeden gelir/seçilir — müşteri talebi)
const BELGE_DURUMLARI = [
  'TASLAK',
  'AÇIK',
  'KAPALI',
  'İPTAL',
  'KAPATMA TALEPLİ',
  'SÜRESİ BİTMİŞ'
];

// ============================================================================
// 📌 TARIHLI NOT SCHEMA
// ============================================================================
const tarihliNotSchema = new mongoose.Schema({
  metin: { type: String, required: true },
  tarih: { type: Date, default: Date.now },
  yazan: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  yazanAdi: { type: String },
  // Müşteri (30.09.2026): "Bildirim gönderince kime gönderdiğimiz görünmüyor ama bu en son kısmı
  // Genel not - tarih - >> bildirim gönderdiğimiz kişi gibi yapabilir miyiz."
  // Not bildirim olarak gönderildiyse alıcıların adı burada saklanır ve kartta gösterilir.
  bildirilenler: { type: [String], default: [] }
}, { _id: true, timestamps: false });

// ============================================================================
// 📌 DOSYA SCHEMA
// ============================================================================
const dosyaSchema = new mongoose.Schema({
  dosyaAdi: { type: String, required: true },
  dosyaYolu: { type: String, required: true },
  dosyaTipi: { type: String },          // mimetype
  // enum'a eski adlar da dahil: geçmiş kayıtlar migration öncesinde de kaydedilebilsin
  kategori: { type: String, enum: [...DOSYA_TURLERI, ...ESKI_DOSYA_TURLERI, ''], default: '' },
  // 📝 Serbest açıklama — müşteri: "dosyanın ne olduğunun anlaşılması için açıklama yazmak"
  // (yüklenen dosya adları çoğu zaman anlamsız geliyor: tarama çıktısı, WhatsApp adı vb.)
  aciklama: { type: String, trim: true, maxlength: 300, default: '' },
  dosyaBoyutu: { type: Number },
  cloudinaryPublicId: { type: String }, // silme için (controller zaten yazıyordu)
  // Firma, maildeki yükleme bağlantısından gönderdi (müşteri: "firma maili - gelen")
  firmaYukledi: { type: Boolean, default: false },
  yukleyenKisi: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  yukleyenAdi: { type: String },
  yuklemeTarihi: { type: Date, default: Date.now }
}, { _id: true, timestamps: false });

// ============================================================================
// 📌 ANA MODEL: DosyaTakip
// ============================================================================
const dosyaTakipSchema = new mongoose.Schema({
  // --- KİMLİK BİLGİLERİ ---
  takipId: {
    type: String,
    unique: true,
    index: true
  },
  gmId: { type: String, trim: true },
  
  // --- FİRMA BİLGİLERİ ---
  firma: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Firma',
    required: [true, 'Firma seçimi zorunludur']
  },
  firmaId: { type: String, trim: true },
  firmaUnvan: { type: String, trim: true },

  // --- BELGE BİLGİLERİ (Belgeden Getir) ---
  belge: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: 'belgeSistemi'
  },
  belgeSistemi: {
    type: String,
    enum: ['Tesvik', 'YeniTesvik'],
    default: 'Tesvik'
  },
  belgeId: { type: String, trim: true },
  ytbNo: { type: String, trim: true },
  // Sparse unique: yeni eşzamanlı istekleri atomik engeller; geçmişteki mükerrer kayıtlar silinmez.
  acikTalepAnahtari: { type: String, select: false },
  // İçerik silinse de son değişiklik anı Dashboard'da kaybolmaz.
  sonDegisiklikler: { durum: Date, not: Date, dosya: Date },
  ytbBaslamaTarihi: { type: Date },
  ytbBitisTarihi: { type: Date },
  belgeTuru: { type: String, trim: true },
  sektorKonu: { type: String, trim: true },
  belgeGoruntulemeLinki: { type: String, trim: true },
  belgeDurumu: { type: String, trim: true },

  // --- TALEP BİLGİLERİ ---
  talepTuru: {
    type: String,
    enum: TALEP_TURLERI,
    required: [true, 'Talep türü seçimi zorunludur']
  },

  // --- ZAMANLAMA (müşteri: belge takipte "Zamanlama" sekmesi — sadece tarih tutulur) ---
  // NOT: "Sonuçlanma Tarihi" ayrı alan olarak burada tekrarlanmaz; aşağıdaki kök
  // `sonuclanmaTarihi` alanı kullanılır (liste/arşiv ekranları zaten onu okuyor).
  zamanlama: {
    resmiMuracaatEksikSonGun: { type: Date }, // talep listesinde de kolon olarak gösterilir
    eksikBildirimTarihi: { type: Date },
    dosyaHazirlamaSonGun: { type: Date }
  },

  // --- ÖDEMELER (müşteri: "Ödemeler modülü birde zamanlama kısmının sağ tarafına") ---
  //
  // Müşterinin amacı raporlama: "ileride hangilerinin harcını ödemişiz faturasını
  // ödemiş mi ödememiş mi görebilelim." Bu yüzden iki alan da SÜZÜLEBİLİR
  // (bkz. talepListe'deki faturaDurumu / harciOdeyen parametreleri).
  //
  // Fatura durumu müşteri isteğiyle "kesildi / kesilmedi / avans" oldu (15.09.2026);
  // eski değerler açılışta FATURA_DURUMU_ESLESTIRME ile taşınıyor (server.js).
  //
  // Tutar, tarih, banka ve dekont burada DEĞİL: firmanın cari defterinde tutuluyor
  // (models/CariHareket.js, `dosyaTakip` bağıyla) — aynı ödeme iki yere yazılmasın.
  odeme: {
    faturaDurumu: {
      type: String,
      enum: ['', 'kesildi', 'kesilmedi', 'avans'],
      default: ''
    },
    harciOdeyen: {
      type: String,
      enum: ['', 'firma', 'biz'],
      default: ''
    },
    // Müşteri (27.10.2026): "ödeme kısmına cari açık/kapalı seçeneğinin soluna, cari yazıldı / cari
    // kesildi diye iki seçenekli bir sekme daha" — arşivde de görünür. Cari açık/kapandı FİRMA
    // bazındadır (Firma.cariDurumu); bu ise talebin kendi carisinin işlenip işlenmediği. Boş =
    // henüz seçilmedi (eski talepler yanlışlıkla "yazıldı" sayılmasın).
    cariKaydi: {
      type: String,
      enum: ['', 'yazildi', 'kesildi'],
      default: ''
    },
    cariKaydiTarihi: { type: Date },
    cariKaydiDegistirenAdi: { type: String, trim: true, default: '' },
    // "Cari açık / Cari kapandı" TALEP bazında. Müşteri (03.11.2026, acil): "Belge takip ekranında cari
    // kapandı seçince o firmanın tüm işlemlerini kapatıyor" — 17.10'dan beri firmada (Firma.cariDurumu)
    // tutuluyordu. Firma alanı yalnız Cari / Ödeme Takip'teki firma listesinde kaldı. Alanı olmayan
    // eski talep "açık" sayılır; varsayılan bilerek yok (eski taleplere toplu yazılmasın).
    cariDurumu: { type: String, enum: ['acik', 'kapandi'] },
    cariDurumuTarihi: { type: Date },
    cariDurumuDegistirenAdi: { type: String, trim: true, default: '' },
    notlar: { type: String, trim: true, maxlength: 1000, default: '' },
    guncellemeTarihi: { type: Date }
  },

  // --- FİRMAYA GÖNDERİLEN MAİLLER (müşteri: "o firmaya mail göndermek için bir kutu") ---
  // Yalnızca İZ KAYDI. Gönderilen metni saklıyoruz ki "firmaya ne yazmıştık,
  // ne zaman" sorusu sonradan cevaplanabilsin — mail kutusuna bakmak gerekmesin.
  // Ekler yalnızca ADIYLA tutuluyor: dosyanın kendisi zaten `dosyalar` içinde.
  firmaMailleri: [new mongoose.Schema({
    alicilar: [{ type: String, trim: true }],
    cc: [{ type: String, trim: true }],
    reddedilenler: [{ type: String, trim: true }],
    konu: { type: String, trim: true, maxlength: 300 },
    govde: { type: String, maxlength: 8000 },
    ekDosyaAdlari: [{ type: String, trim: true }],
    gonderenAdi: { type: String, trim: true },
    gonderen: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    tarih: { type: Date, default: Date.now },
    smtpYaniti: { type: String, trim: true, default: '' } // mail sunucusunun kabul cevabı (bkz. mailService)
  }, { _id: true, timestamps: false })],

  // --- FİRMA YÜKLEME BAĞLANTISI (müşteri, 15.09.2026: "firma mailine yükleme linki koyabilir miyiz") ---
  // Talep başına tek bağlantı; ilk firma maili taslağında üretilir (services/dosyaTakip/firmaYukleme.js).
  // Firmanın gönderdiği dosyalar `dosyalar` içinde `firmaYukledi: true` ile durur.
  firmaYukleme: {
    token: { type: String, trim: true },
    olusturmaTarihi: { type: Date },
    sonKullanma: { type: Date } // boşsa süresiz (UPLOAD_TOKEN_DAYS)
  },
  evrakTalepSayac: { type: Number, default: 0 },
  evrakTalepBaglantisi: {
    token: { type: String, select: false },
    aktif: { type: Boolean, default: false },
    olusturmaTarihi: Date,
    ilkTarih: Date, sonTarih: Date,
    sayac: { type: Number, default: 0 },
    sonIp: { type: String, maxlength: 100 }
  },

  // --- DURUM YÖNETİMİ (State Machine) ---
  anaAsama: {
    type: String,
    enum: ANA_ASAMALAR,
    default: 'MURACAAT_ONCESI'
  },
  durum: {
    type: String,
    enum: DURUM_KODLARI,
    default: '2.1.1_GORUSULUYOR'
  },
  durumAciklamasi: { type: String, trim: true },
  durumAciklamasiTarihi: { type: Date }, // müşteri: notun yanında ne zaman yazıldığı görünsün
  // müşteri: sonuçlananlarda sonuçlanma / son işlem tarihi listede görünsün
  sonuclanmaTarihi: { type: Date },

  // --- E-TUYS TAKİP (müşteri, 21.09.2026) ---
  // "Dosyanın içine girmeden, sağ taraftaki sekmeden bu kutuyu işaretlediğimizde o anın tarih ve
  // saatini sisteme kaydetsin - Son işlem tarihi/Son kontrol tarihi gibi. Farklı kullanıcılar da
  // aynı alan üzerinden işaretleme/güncelleme yapabilsin ... Bu onay kutusu sadece '2. Kurum
  // Değerlendirme' aşamasındaki taleplerde görünsün."
  // İşaret kaldırılınca son kontrol tarihi SİLİNMEZ: en son ne zaman bakıldığı bilgisi kaybolmasın.
  etuysTakip: {
    isaretli: { type: Boolean, default: false },
    kontrolTarihi: { type: Date },
    kontrolEden: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    kontrolEdenAdi: { type: String, trim: true }
  },
  durumRengi: {
    type: String,
    enum: ['mavi', 'sari', 'turuncu', 'kirmizi', 'yesil', 'gri', 'mor'],
    default: 'mavi'
  },

  // ============================================================================
  // 2.1 MÜRACAAT ÖNCESİ
  // ============================================================================
  muraacatOncesi: {
    // 2.1.1 - 2.1.3 Görüşülüyor
    gorusmeYapan: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    gorusmeYapanAdi: { type: String },
    gorusmeNotlari: [tarihliNotSchema],
    gorusmeEvraklari: [dosyaSchema],
    sozlesmeNotlari: { type: String, trim: true },

    // 2.1.4 Müracaat Hazırlanıyor
    muraacatHazirlayanPersonel: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    muraacatHazirlayanAdi: { type: String },
    muraacatGorusmeNotlari: [tarihliNotSchema],
    eksikEvraklar: [tarihliNotSchema],
    muraacatKlasor: [dosyaSchema]
  },

  // ============================================================================
  // 2.2 MÜRACAAT SONRASI
  // ============================================================================
  muraacatSonrasi: {
    takibiYapanPersonel: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    takibiYapanAdi: { type: String },
    // Müşteri (13.10.2026): "takibi yapan kısmına birden fazla kişi atayabilelim" — birincil yukarıda,
    // diğerleri burada (bkz. services/dosyaTakip/takipEdenler.js)
    ekTakipEdenler: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },

    // 2.2.1 Kurum Değerlendirme
    kurumDegerlendirme: {
      kurumDaire: { type: String, trim: true },
      daireUzman: { type: String, trim: true },
      
      // 2.2.1.1 Kurum Bekleniyor
      gorusmeNotlari: [tarihliNotSchema],
      kurumIrtibatDurumu: {
        type: String,
        enum: ['bekleniyor', 'saglandi', 'saglanamadi', 'kendiHalinde', ''],
        default: ''
      }
    },

    // 2.2.3 Kurum Eksik
    kurumEksik: {
      eksikKaynak: {
        type: String,
        enum: ['firma', 'biz', 'herIkisi', ''],
        default: ''
      },

      // 2.2.3.1 Eksik Firmadan Bekleniyor
      firmadanBeklenen: {
        firmaYetkilisi: { type: String, trim: true },
        beklenenEksikler: [tarihliNotSchema],
        gelenBelgeler: [dosyaSchema]
      },

      // 2.2.3.2 Eksik Bizden Bekleniyor
      bizdenBeklenen: {
        personel: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        personelAdi: { type: String },
        beklenenEksikler: [tarihliNotSchema],
        gelenBelgeler: [dosyaSchema]
      },

      // 2.2.3.3 Eksik Hem Firma Hem Bizden
      herIkisindenBeklenen: {
        personelBitti: { type: Boolean, default: false },
        firmaBitti: { type: Boolean, default: false },
        firmaYetkilisi: { type: String, trim: true },
        personel: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        personelAdi: { type: String },
        beklenenEksikler: [tarihliNotSchema],
        gelenBelgeler: [dosyaSchema]
      }
    }
  },

  // ============================================================================
  // 2.3 KURUM SONUÇLANMA
  // ============================================================================
  kurumSonuclanma: {
    sonuc: {
      type: String,
      enum: ['firmaIletildi', 'bekletilecek', 'firmaIptal', 'gmIptal', ''],
      default: ''
    },
    personel: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    personelAdi: { type: String },
    mailDusuruldu: { type: Boolean, default: false },
    sonucNotlari: [tarihliNotSchema]
  },

  // ============================================================================
  // GENEL ALANLAR
  // ============================================================================
  genelNotlar: [tarihliNotSchema],
  sozlesmeNotlari: [tarihliNotSchema], // müşteri: notlarda sözleşme notları tipli olsun
  dosyalar: [dosyaSchema],

  // Durum Geçmişi
  durumGecmisi: [{
    oncekiDurum: String,
    yeniDurum: String,
    oncekiAnaAsama: String,
    yeniAnaAsama: String,
    degistiren: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    degistirenAdi: String,
    aciklama: String,
    tarih: { type: Date, default: Date.now },
    // Müşteri (21.09.2026): "Bu durum geçmişindeki tarihleri istediğimiz gibi revize edebilme şansımız
    // var mıdır?" — geriye dönük veri girişinde değişiklik bugünün tarihiyle düşüyordu. Tarih
    // düzeltilebilir; sistemin ilk yazdığı zaman ve düzelten kişi iz olarak saklanır.
    ilkTarih: Date,
    tarihDuzenleyen: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    tarihDuzenleyenAdi: String,
    tarihDuzenlemeTarihi: Date
  }],

  // Oluşturan / Güncelleyen
  olusturanKullanici: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  olusturanAdi: { type: String },
  sonGuncelleyen: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  sonGuncelleyenAdi: { type: String },

  aktif: { type: Boolean, default: true }

}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// ============================================================================
// INDEX'LER
// ============================================================================
// 🔎 MÜKERRER AÇIK TALEP ARAMA
//
// Müşteri (Yiğit, revize listesi): "Belge Takipde aynı talep ve aynı belge no'su
// olan işlemden 1 tane açabilelim, halihazırda açık olan talebi unutup yeni
// sıfırdan açabiliyoruz bazen."
//
// Ölçüldü (8 Eylül 2026): 241 talebin 19 grubu mükerrer, 20 gereksiz açık talep
// (%8,3). Örnek: A001014 / "Yerli Makine Revize Talebi" / belge 578589 için
// DT20260031 ve DT20260161 aynı anda açık.
//
// Açık kayıt ikinci kez açılamaz; sonuçlanmış talepler bu kontrolün dışındadır.
//
// Belge no'su BOŞ olan talepte kural uygulanmaz (28 kayıt böyle) — neyin
// mükerrer olduğunu söyleyecek bir anahtar yok.
dosyaTakipSchema.statics.acikMukerrerBul = function ({ firma, talepTuru, ytbNo, belgeId, haricId }) {
  const belgeNo = String(ytbNo || belgeId || '').trim();
  if (!firma || !talepTuru || !belgeNo) return null;   // kural uygulanamaz

  // Sonuçlanmış talep "açık" sayılmaz.
  // Müşteri (29.09.2026): "'daha önce sonuçlanan ve belgeye yansıtılan talep için açık talep var'
  // diyor. Bu aynı talep uyarısına, sonuçlanma kısmına alınmış talepleri dahil etmeyelim."
  // "Sonuçlanma" (2.3.x) aşamasındaki her şey kapalıdır — tek istisna bilerek park edilmiş
  // "Sonuç Bekletilecek". Canlı ölçüm (29.09.2026): 302 talebin 156'sı bu durumda, yani uyarı
  // neredeyse her yeni kayıtta boşuna çıkıyordu.
  const KAPALI_DURUMLAR = DURUM_KODLARI.filter((d) => d.startsWith('2.3') && d !== '2.3.2_SONUC_BEKLETILECEK');

  const sorgu = {
    firma,
    talepTuru,
    aktif: { $ne: false },
    anaAsama: { $ne: 'TAMAMLANDI' },
    durum: { $nin: KAPALI_DURUMLAR },
    $or: [{ ytbNo: belgeNo }, { belgeId: belgeNo }]
  };
  if (haricId) sorgu._id = { $ne: haricId };           // güncellemede kendini sayma

  return this.findOne(sorgu)
    .select('takipId talepTuru ytbNo belgeId anaAsama durum firmaUnvan createdAt')
    .sort({ createdAt: 1 })
    .lean();
};

dosyaTakipSchema.index({ firma: 1, durum: 1 });
dosyaTakipSchema.index({ acikTalepAnahtari: 1 }, { unique: true, sparse: true });
dosyaTakipSchema.index({ talepTuru: 1 });
dosyaTakipSchema.index({ anaAsama: 1 });
dosyaTakipSchema.index({ createdAt: -1 });
dosyaTakipSchema.index({ ytbNo: 1 });
// Talep listesindeki personel filtreleri (müşteri: isim isim filtreleme)
dosyaTakipSchema.index({ 'muraacatOncesi.muraacatHazirlayanPersonel': 1 });
dosyaTakipSchema.index({ 'muraacatSonrasi.takibiYapanPersonel': 1 });
dosyaTakipSchema.index({ 'muraacatSonrasi.ekTakipEdenler': 1 });
// Firmanın açtığı yükleme sayfası talebi bu alanla bulur (herkese açık uç koleksiyon taramasın)
dosyaTakipSchema.index({ 'firmaYukleme.token': 1 }, { sparse: true });
dosyaTakipSchema.index({ 'evrakTalepBaglantisi.token': 1 }, { sparse: true, unique: true });
dosyaTakipSchema.index({ firmaUnvan: 'text', takipId: 'text', ytbNo: 'text' });

/**
 * Talebin "Sonuçlandı"ya (ya da "Belgeye Yansıtıldı"ya) alındığı EN SON tarih — durum geçmişinden.
 * Liste "Sonuçlanma" sütununda, sonuclanmaTarihi boşsa kullanılır (müşteri, 21.09.2026: "Son İşlem
 * Tarihi görünmesin; sadece bizim belirlediğimiz Sonuç Tarihi ve işlemi Sonuçlandı statüsüne
 * aldığımız tarihler listelensin").
 */
dosyaTakipSchema.statics.sonucaAlinmaTarihi = function (talep) {
  const gecmis = Array.isArray(talep?.durumGecmisi) ? talep.durumGecmisi : [];
  let son = null;
  for (const g of gecmis) {
    if (!g || !SONUC_DURUMLARI.includes(g.yeniDurum) || !g.tarih) continue;
    const t = new Date(g.tarih);
    if (!Number.isNaN(t.getTime()) && (!son || t > son)) son = t;
  }
  return son;
};

// ============================================================================
// OTOMATİK TAKİP ID ÜRETİMİ (DT20260001 formatı)
// ============================================================================
dosyaTakipSchema.pre('validate', function () {
  const alanlar = ['firma', 'talepTuru', 'ytbNo', 'belgeId', 'durum', 'anaAsama', 'aktif'];
  // Eski mükerrer kayıtlar yalnız not/dosya düzenlendiğinde kilitlenmesin. Kimliği veya açık/kapalı
  // durumu değişirse yeni kurala katılır; yeni kayıtlar her zaman atomik anahtar taşır.
  if (this.isNew || this.acikTalepAnahtari || alanlar.some((a) => this.isModified(a))) {
    this.acikTalepAnahtari = require('../services/dosyaTakip/mukerrerTalep').acikTalepAnahtari(this);
  }
});

dosyaTakipSchema.pre('save', function () {
  if (this.isNew) return;
  const simdi = new Date();
  const notAlanlari = ['durumAciklamasi', 'muraacatOncesi.sozlesmeNotlari', 'odeme.notlar'];
  const dosyaAlanlari = [];
  this.schema.eachPath((alan, tip) => {
    if (tip.schema?.path('metin')) notAlanlari.push(alan);
    if (tip.schema?.path('dosyaAdi')) dosyaAlanlari.push(alan);
  });
  if (notAlanlari.some((a) => this.isModified(a))) this.set('sonDegisiklikler.not', simdi);
  if (dosyaAlanlari.some((a) => this.isModified(a))) this.set('sonDegisiklikler.dosya', simdi);
  if (this.isModified('durum') || this.isModified('durumGecmisi')) this.set('sonDegisiklikler.durum', simdi);
});

dosyaTakipSchema.pre('save', async function(next) {
  if (!this.takipId) {
    const year = new Date().getFullYear();
    const prefix = `DT${year}`;
    
    const lastDoc = await this.constructor.findOne(
      { takipId: new RegExp(`^${prefix}`) },
      { takipId: 1 },
      { sort: { takipId: -1 } }
    );

    let nextNum = 1;
    if (lastDoc && lastDoc.takipId) {
      const lastNum = parseInt(lastDoc.takipId.replace(prefix, ''));
      if (!isNaN(lastNum)) nextNum = lastNum + 1;
    }

    this.takipId = `${prefix}${String(nextNum).padStart(4, '0')}`;
  }
  next();
});

// ============================================================================
// VİRTUAL ALANLAR
// ============================================================================
dosyaTakipSchema.virtual('durumEtiketi').get(function() {
  const etiketler = {
    '2.1.1_GORUSULUYOR': 'Görüşülüyor',
    '2.1.2_BEKLE_EVRAK_TAMAM_FIYAT': 'Bekle - Evrak Tamam, Fiyat Bekleniyor',
    '2.1.3_FIYAT_TAMAM_EVRAK_BEKLE': 'Fiyat Tamam - Evrak Bekleniyor',
    '2.1.4_MURACAAT_HAZIRLANIYOR': 'Müracaat Hazırlanıyor',
    '2.1.5_BAKANLIK_ODEMESI_BEKLENIYOR': 'Bakanlık Ödemesi Bekleniyor',
    '2.2.0_BASVURU_YAPILDI': 'Başvuru Yapıldı',
    '2.2.1_KURUM_DEGERLENDIRME': 'Kurum Değerlendirme',
    '2.2.1.1_KURUM_BEKLENIYOR': 'Kurum Bekleniyor',
    '2.2.1.1.1_KURUM_IRTIBAT_SAGLANDI': 'Kurum İrtibat Sağlandı',
    '2.2.1.1.2_KURUM_IRTIBAT_SAGLANAMADI': 'Kurum İrtibat Sağlanamadı',
    '2.2.1.1.3_KURUM_KENDI_HALINDE': 'Kurum Kendi Halinde Kalacak',
    '2.2.3_KURUM_EKSIK': 'Kurum Eksik',
    '2.2.3.1_EKSIK_FIRMADAN_BEKLENIYOR': 'Eksik Firmadan Bekleniyor',
    '2.2.3.2_EKSIK_BIZDEN_BEKLENIYOR': 'Eksik Bizden Bekleniyor',
    '2.2.3.3_EKSIK_HEM_FIRMA_HEM_BIZDEN': 'Eksik Hem Firma Hem Bizden',
    '2.3.1_SONUC_FIRMAYA_ILETILDI': 'Sonuç Firmaya İletildi',
    '2.3.2_SONUC_BEKLETILECEK': 'Sonuç Bekletilecek',
    '2.3.3_TALEP_FIRMA_IPTAL': 'Talep Firma Tarafından İptal',
    '2.3.4_TALEP_GM_IPTAL': 'Talep GM Tarafından İptal',
    '2.3.5_SONUCLANDI': 'Sonuçlandı',
    '2.3.6_BELGEYE_YANSITILDI': 'Belgeye Yansıtıldı'
  };
  return etiketler[this.durum] || this.durum;
});

dosyaTakipSchema.virtual('anaAsamaEtiketi').get(function() {
  const etiketler = {
    'MURACAAT_ONCESI': '1. Müracaat Öncesi',
    'KURUM_DEGERLENDIRME': '2. Kurum Değerlendirme',
    'KURUM_EKSIK': '3. Kurum Eksik',
    'MURACAAT_SONRASI': '2. Kurum Değerlendirme', // eski kayıtlar (migration öncesi)
    'KURUM_SONUCLANMA': '4. Sonuçlanma',
    'TAMAMLANDI': 'Tamamlandı'
  };
  return etiketler[this.anaAsama] || this.anaAsama;
});

// ============================================================================
// STATIK EXPORTS
// ============================================================================
dosyaTakipSchema.statics.TALEP_TURLERI = TALEP_TURLERI;
dosyaTakipSchema.statics.DURUM_KODLARI = DURUM_KODLARI;
dosyaTakipSchema.statics.ANA_ASAMALAR = ANA_ASAMALAR;
dosyaTakipSchema.statics.DOSYA_TURLERI = DOSYA_TURLERI;
dosyaTakipSchema.statics.ESKI_DOSYA_TURLERI = ESKI_DOSYA_TURLERI;
dosyaTakipSchema.statics.DOSYA_TURU_ESLESTIRME = DOSYA_TURU_ESLESTIRME;
// Fatura durumu yeniden adlandırma (müşteri, 15.09.2026) — eski değer → yeni değer.
// server.js açılışta mevcut kayıtları bununla taşır; eşleşmeyen eski değer kalmamalı,
// yoksa o talep yeni enum'a takılıp hiç kaydedilemez.
dosyaTakipSchema.statics.FATURA_DURUMU_ESLESTIRME = { odendi: 'kesildi', odenmedi: 'kesilmedi', kismi_odendi: 'avans' };
// Ödemeler › "Cari yazıldı / Cari kesildi" seçimi (boş = seçilmedi)
dosyaTakipSchema.statics.CARI_KAYDI_DEGERLERI = ['yazildi', 'kesildi'];
// Ödemeler › "Cari açık / Cari kapandı" (talep bazında; alan yoksa açık)
dosyaTakipSchema.statics.CARI_DURUMU_DEGERLERI = ['acik', 'kapandi'];
dosyaTakipSchema.statics.SONUC_ZORUNLU_DOSYA_TURU = SONUC_ZORUNLU_DOSYA_TURU;
dosyaTakipSchema.statics.KAPAMA_TALEP_TURLERI = KAPAMA_TALEP_TURLERI;
dosyaTakipSchema.statics.SONUC_DURUMLARI = SONUC_DURUMLARI;
dosyaTakipSchema.statics.ETUYS_TAKIP_ASAMALARI = ETUYS_TAKIP_ASAMALARI;
dosyaTakipSchema.statics.BELGE_DURUMLARI = BELGE_DURUMLARI;

// Durum → Ana Aşama eşleştirmesi (müşteri: 4 ana aşama — Kurum Eksik ayrı aşama)
dosyaTakipSchema.statics.durumToAnaAsama = function(durum) {
  if (durum.startsWith('2.1')) return 'MURACAAT_ONCESI';
  if (durum.startsWith('2.2.3')) return 'KURUM_EKSIK';
  if (durum.startsWith('2.2')) return 'KURUM_DEGERLENDIRME';
  if (durum.startsWith('2.3')) return 'KURUM_SONUCLANMA';
  return 'TAMAMLANDI';
};

// Durum rengini belirle
dosyaTakipSchema.statics.durumRengiBelirle = function(durum) {
  if (durum.startsWith('2.1.1')) return 'mavi';
  if (durum.startsWith('2.1.2') || durum.startsWith('2.1.3')) return 'sari';
  if (durum.startsWith('2.1.4')) return 'turuncu';
  if (durum.startsWith('2.1.5')) return 'turuncu';
  if (durum.startsWith('2.2.0') || durum.startsWith('2.2.1')) return 'mor';
  if (durum.startsWith('2.2.3')) return 'kirmizi';
  if (durum === '2.3.1_SONUC_FIRMAYA_ILETILDI' || durum === '2.3.5_SONUCLANDI' || durum === '2.3.6_BELGEYE_YANSITILDI') return 'yesil';
  if (durum === '2.3.2_SONUC_BEKLETILECEK') return 'sari';
  if (durum.startsWith('2.3.3') || durum.startsWith('2.3.4')) return 'gri';
  return 'mavi';
};

module.exports = mongoose.model('DosyaTakip', dosyaTakipSchema);
