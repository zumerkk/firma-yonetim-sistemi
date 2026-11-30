// 🧪 Otomatik yedek — veritabanı + evraklar Google Drive'a
//
// Müşteri (25.09.2026): "verilerimizin yedeklenmesi ile ilgili nasıl tedbir alabiliriz,
// oto yedekleme vs gibi ne yapabiliriz?"
//
// Drive'a gerçekten bağlanılmaz: istemci taklit edilir. Burada kanıtlanan şeyler,
// yedeğin SESSİZCE bozulabileceği yerler: eksik dosya, iki kez yükleme, bütçe aşımı,
// saklama süresi ve "yedek hiç çalışmadı" durumunun kayda geçmesi.

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const AdmZip = require('adm-zip');
const { ObjectId } = mongoose.Types;

const yedekIsi = require('../../services/yedek/yedekIsi');
const { envanter } = require('../../services/yedek/evrakEnvanteri');
const YedekDosya = require('../../models/YedekDosya');
const YedekCalismasi = require('../../models/YedekCalismasi');
const DosyaTakip = require('../../models/DosyaTakip');
const UploadedDocument = require('../../models/UploadedDocument');
const BelgeOzelNot = require('../../models/BelgeOzelNot');
const CariHareket = require('../../models/CariHareket');
const HarcamaKalemi = require('../../models/HarcamaKalemi');
const FinansmanKalemi = require('../../models/FinansmanKalemi');
const MachineProcess = require('../../models/MachineProcess');
const faturaEvrakDeposu = require('../../services/tesvikMakine/faturaEvrakDeposu');

jest.setTimeout(60000);

let mem;
const sessiz = () => {};
const firma = new ObjectId();
const kullanici = new ObjectId();

// ── Drive taklidi: yüklenenleri bellekte tutar
function sahteDrive({ yapilandirildi = true, yuklemeHatasi = null } = {}) {
  const yuklenenler = [];
  const klasorler = {};
  return {
    yuklenenler,
    klasorler,
    yapilandirildiMi: () => yapilandirildi,
    kimlikYolu: () => 'oauth',
    klasorSagla: async (ad, ust) => { klasorler[ad] = `id-${ad}-${ust}`; return klasorler[ad]; },
    dosyaYukle: async ({ ad, mimeType, akis, klasorId }) => {
      if (yuklemeHatasi) throw new Error(yuklemeHatasi);
      const parcalar = [];
      for await (const p of akis) parcalar.push(Buffer.from(p));
      const icerik = Buffer.concat(parcalar);
      const kayit = { id: `drive-${yuklenenler.length + 1}`, name: ad, size: icerik.length, mimeType, klasorId, icerik };
      yuklenenler.push(kayit);
      return kayit;
    },
    listele: async () => [],
    sil: async () => {}
  };
}

beforeAll(async () => {
  mem = await MongoMemoryServer.create();
  await mongoose.connect(mem.getUri());
  process.env.YEDEK_DRIVE_KLASOR_ID = 'kok-klasor';
});
afterAll(async () => { await mongoose.disconnect(); if (mem) await mem.stop(); delete process.env.YEDEK_DRIVE_KLASOR_ID; });
beforeEach(async () => {
  await Promise.all([YedekDosya.deleteMany({}), YedekCalismasi.deleteMany({}), DosyaTakip.deleteMany({}), UploadedDocument.deleteMany({}), BelgeOzelNot.deleteMany({}), CariHareket.deleteMany({}), HarcamaKalemi.deleteMany({}), FinansmanKalemi.deleteMany({}), MachineProcess.deleteMany({})]);
});

describe('veritabanı yedeği', () => {
  test('ZIP üretir ve Drive\'a akıtır; içinde koleksiyon dosyaları vardır', async () => {
    await mongoose.connection.db.collection('firmas').insertOne({ tamUnvan: 'GLOBTEKS TEKSTİL A.Ş.', firmaId: 'A000001' });
    const not = await BelgeOzelNot.create({
      tesvikModel: 'YeniTesvik', tesvikId: new ObjectId(), metin: 'Yedekte korunacak özel not',
      kullanici, kullaniciAdi: 'Test Personel'
    });
    const hareket = await CariHareket.create({
      firma, tur: 'odenen', belgeAdi: 'Danışmanlık hizmeti', tutar: 12500.75, tarih: new Date('2026-10-20'),
      olusturan: kullanici, olusturanAdi: 'Test Personel'
    });
    const depo = { provider: 'cloudinary', dosyaYolu: '12345678-1234-1234-1234-123456789012.pdf' };
    const harcama = await HarcamaKalemi.create({
      tesvikModel: 'YeniTesvik', tesvikId: not.tesvikId, kategori: 'bina', altKategori: 'anaBina',
      tarih: new Date('2026-10-20'), no: 'TEST', tutar: 1150.5,
      evraklar: [{ tur: 'fatura_pdf', dosyaAdi: 'fatura.pdf', mimeType: 'application/pdf', fileSize: 100, depo }]
    });
    const makine = await MachineProcess.create({
      tesvikModel: 'YeniTesvik', tesvikId: not.tesvikId, listType: 'local', rowId: 'Y-1',
      faturalar: [{ no: 'FT-1', evraklar: [{ tur: 'fatura_pdf', dosyaAdi: 'fatura.pdf', mimeType: 'application/pdf', fileSize: 100, depo }] }]
    });
    const finansmanDeposu = { ...depo, dosyaYolu: '12345678-1234-1234-1234-123456789015.xlsx' };
    const finansman = await FinansmanKalemi.create({
      tesvikModel: 'YeniTesvik', tesvikId: not.tesvikId, krediTuru: 'finansalKiralama',
      bankaAdi: 'Test Bankası', kullanimTarihi: new Date('2026-11-30'),
      kullanimMiktariTl: 1000000.75, dovizTutari: 25000.75, dovizCinsi: 'EUR', krediKaynagi: 'dis',
      kaynak: 'personel', olusturanKullanici: kullanici,
      evraklar: [{ dosyaAdi: 'itfa.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileSize: 100, depo: finansmanDeposu }]
    });
    const eslesme = await YedekDosya.create({
      anahtar: `fatura:${depo.provider}:${depo.dosyaYolu}`, kaynak: 'harcamaTakip',
      ad: 'fatura.pdf', driveId: 'eski-drive-id', driveAd: 'harcamaTakip_fatura.pdf'
    });
    const istemci = sahteDrive();
    const sonuc = await yedekIsi.veritabaniniYedekle({ klasorId: 'vt', baslatan: 'Test', gunluk: sessiz, istemci });

    expect(sonuc.dosyaAdi).toMatch(/^GM_Veritabani_.*\.zip$/);
    expect(sonuc.driveId).toBeTruthy();
    expect(sonuc.boyut).toBeGreaterThan(0);
    const icerik = istemci.yuklenenler[0].icerik;
    expect(icerik.slice(0, 2).toString()).toBe('PK');          // geçerli ZIP
    const metin = icerik.toString('latin1');
    expect(metin).toContain('firmalar.json');                   // dosya adları ZIP'te düz durur
    expect(metin).toContain('metadata.json');
    expect(metin).toContain('dosya_takip.json');
    expect(metin).toContain('makine_revizyon_kayitlari.json');
    const zip = new AdmZip(icerik);
    const notlar = JSON.parse(zip.readAsText('belge_ozel_notlari.json'));
    expect(notlar).toEqual([expect.objectContaining({
      _id: String(not._id), tesvikModel: 'YeniTesvik', tesvikId: String(not.tesvikId),
      metin: 'Yedekte korunacak özel not', kullanici: String(kullanici), kullaniciAdi: 'Test Personel',
      createdAt: not.createdAt.toISOString()
    })]);
    expect(JSON.parse(zip.readAsText('metadata.json')).kayitSayilari['Belge Özel Notları']).toBe(1);
    expect(JSON.parse(zip.readAsText('cari_hareketler.json'))).toEqual([
      expect.objectContaining({ _id: String(hareket._id), firma: String(firma), tutar: 12500.75 })
    ]);
    expect(JSON.parse(zip.readAsText('harcama_kalemleri.json'))).toEqual([
      expect.objectContaining({ _id: String(harcama._id), tutar: 1150.5, evraklar: [expect.objectContaining({ depo })] })
    ]);
    expect(JSON.parse(zip.readAsText('makine_surecleri.json'))).toEqual([
      expect.objectContaining({ _id: String(makine._id), faturalar: [expect.objectContaining({ evraklar: [expect.objectContaining({ depo })] })] })
    ]);
    expect(JSON.parse(zip.readAsText('finansman_kalemleri.json'))).toEqual([
      expect.objectContaining({
        _id: String(finansman._id), krediTuru: 'finansalKiralama', kullanimMiktariTl: 1000000.75,
        dovizTutari: 25000.75, dovizCinsi: 'EUR', evraklar: [expect.objectContaining({ depo: finansmanDeposu })]
      })
    ]);
    expect(JSON.parse(zip.readAsText('metadata.json')).kayitSayilari['Finansman Kayıtları']).toBe(1);
    expect(JSON.parse(zip.readAsText('yedek_dosya_eslesmeleri.json'))).toEqual([
      expect.objectContaining({ anahtar: eslesme.anahtar, driveId: eslesme.driveId, driveAd: eslesme.driveAd })
    ]);
    expect(sonuc.eksikler).toEqual([]);
  });

  test('yeni eklenen koleksiyonlar da yedeğe girer (işlem talepleri, evrak künyeleri, mail geçmişi)', () => {
    const { KOLEKSIYONLAR } = require('../../services/yedek/veritabaniArsivi');
    const dosyalar = KOLEKSIYONLAR.map((k) => k.dosya);
    expect(dosyalar).toEqual(expect.arrayContaining([
      'islem_talepleri.json', 'yuklenen_evraklar.json', 'makine_surecleri.json', 'mail_gecmisi.json', 'belge_ozel_notlari.json', 'cari_hareketler.json', 'harcama_kalemleri.json', 'finansman_kalemleri.json'
    ]));
  });
});

describe('evrak yedeği (artımlı)', () => {
  const liste = () => Promise.resolve([
    { anahtar: 'https://res.cloudinary.com/x/a.pdf', kaynak: 'dosyaTakip', ad: 'a.pdf', boyut: 10, mimeType: 'application/pdf' },
    { anahtar: 'https://res.cloudinary.com/x/b.pdf', kaynak: 'dosyaTakip', ad: 'b.pdf', boyut: 20, mimeType: 'application/pdf' }
  ]);
  const indir = async () => ({ buffer: Buffer.from('dosya içeriği'), contentType: 'application/pdf' });

  test('finansman itfa planlarını özel depodan bir kez yedekler, silinen kayıtları atlar', async () => {
    const depo = { provider: 'cloudinary', dosyaYolu: '12345678-1234-1234-1234-123456789015.xlsx' };
    const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const veri = {
      tesvikModel: 'Tesvik', tesvikId: new ObjectId(), krediTuru: 'kredi', bankaAdi: 'Test Bankası',
      kullanimTarihi: new Date('2026-11-30'), kullanimMiktariTl: 5000, dovizCinsi: null, dovizTutari: null, krediKaynagi: 'ic',
      kaynak: 'personel', olusturanKullanici: kullanici,
      evraklar: [{ dosyaAdi: 'itfa.xlsx', mimeType, fileSize: 12, depo }]
    };
    await FinansmanKalemi.create(veri);
    await FinansmanKalemi.create({ ...veri, silinmeTarihi: new Date(), evraklar: [{
      dosyaAdi: 'silinen.pdf', mimeType: 'application/pdf', fileSize: 12,
      depo: { ...depo, dosyaYolu: '12345678-1234-1234-1234-123456789016.pdf' }
    }] });
    const buffer = Buffer.from('Excel yedeği');
    const ozelIndir = jest.spyOn(faturaEvrakDeposu, 'oku').mockResolvedValue(buffer);
    try {
      const istemci = sahteDrive();
      const islem = { klasorId: 'ev', gunluk: sessiz, istemci, indir: jest.fn() };
      expect(await yedekIsi.evraklariYedekle(islem)).toMatchObject({ envanter: 1, yuklenen: 1, hatali: 0 });
      expect(await yedekIsi.evraklariYedekle(islem)).toMatchObject({ envanter: 1, yedekliOnceden: 1, yuklenen: 0 });
      expect(ozelIndir).toHaveBeenCalledTimes(1);
      expect(ozelIndir).toHaveBeenCalledWith(depo);
      expect(islem.indir).not.toHaveBeenCalled();
      expect(istemci.yuklenenler).toEqual([expect.objectContaining({
        name: `finansmanTakip_${depo.dosyaYolu}`, mimeType, icerik: buffer
      })]);
    } finally { ozelIndir.mockRestore(); }
  });

  test('harcama ve makine evrakları özel depodan alınır ve adresleri paylaşılmadan bir kez yedeklenir', async () => {
    const buffer = Buffer.from('%PDF-1.4\nHarcama yedeği');
    const depo = { provider: 'cloudinary', dosyaYolu: '12345678-1234-1234-1234-123456789012.pdf' };
    const makineDeposu = { ...depo, dosyaYolu: '12345678-1234-1234-1234-123456789013.pdf' };
    const digerDepo = { ...depo, dosyaYolu: '12345678-1234-1234-1234-123456789014.pdf' };
    const ozelIndir = jest.spyOn(faturaEvrakDeposu, 'oku').mockResolvedValue(buffer);
    const genelIndir = jest.fn();
    try {
      await HarcamaKalemi.create({
        tesvikModel: 'Tesvik', tesvikId: new ObjectId(), kategori: 'arazi', altKategori: 'arazi',
        tarih: new Date(), no: 'FT-1', tutar: 1150.5,
        evraklar: [depo, digerDepo].map((konum) => ({
          tur: 'fatura_pdf', dosyaAdi: 'harcama.pdf', mimeType: 'application/pdf', fileSize: buffer.length, depo: konum
        }))
      });
      await MachineProcess.create({
        tesvikModel: 'Tesvik', tesvikId: new ObjectId(), listType: 'import', rowId: 'I-1',
        faturalar: [{ no: 'BY-1', evraklar: [{
          tur: 'beyanname_pdf', dosyaAdi: 'beyanname.pdf', mimeType: 'application/pdf', fileSize: buffer.length, depo: makineDeposu
        }] }]
      });
      const istemci = sahteDrive();
      const islem = { klasorId: 'ev', gunluk: sessiz, istemci, indir: genelIndir };
      expect(await yedekIsi.evraklariYedekle(islem)).toMatchObject({ envanter: 3, yuklenen: 3, hatali: 0 });
      expect(await yedekIsi.evraklariYedekle(islem)).toMatchObject({ envanter: 3, yedekliOnceden: 3, yuklenen: 0 });
      expect(ozelIndir).toHaveBeenCalledTimes(3);
      expect(ozelIndir).toHaveBeenCalledWith(depo);
      expect(ozelIndir).toHaveBeenCalledWith(makineDeposu);
      expect(ozelIndir).toHaveBeenCalledWith(digerDepo);
      expect(genelIndir).not.toHaveBeenCalled();
      expect(istemci.yuklenenler).toEqual([
        expect.objectContaining({ name: `harcamaTakip_${depo.dosyaYolu}`, icerik: buffer, mimeType: 'application/pdf' }),
        expect.objectContaining({ name: `harcamaTakip_${digerDepo.dosyaYolu}`, icerik: buffer, mimeType: 'application/pdf' }),
        expect.objectContaining({ name: `makineFaturasi_${makineDeposu.dosyaYolu}`, icerik: buffer, mimeType: 'application/pdf' })
      ]);
    } finally { ozelIndir.mockRestore(); }
  });

  test('eksik dosyaları kopyalar ve kaydeder', async () => {
    const istemci = sahteDrive();
    const s = await yedekIsi.evraklariYedekle({ klasorId: 'ev', gunluk: sessiz, istemci, indir, liste });
    expect(s).toMatchObject({ envanter: 2, yedekliOnceden: 0, yuklenen: 2, hatali: 0 });
    expect(await YedekDosya.countDocuments()).toBe(2);
  });

  test('ikinci turda aynı dosyalar TEKRAR yüklenmez', async () => {
    const istemci = sahteDrive();
    await yedekIsi.evraklariYedekle({ klasorId: 'ev', gunluk: sessiz, istemci, indir, liste });
    const ikinci = await yedekIsi.evraklariYedekle({ klasorId: 'ev', gunluk: sessiz, istemci, indir, liste });
    expect(ikinci).toMatchObject({ yedekliOnceden: 2, yuklenen: 0 });
    expect(istemci.yuklenenler).toHaveLength(2);
  });

  test('bir dosya indirilemezse diğerleri yedeklenmeye devam eder', async () => {
    const istemci = sahteDrive();
    const kotuIndir = async (url) => (url.endsWith('a.pdf') ? null : { buffer: Buffer.from('x'), contentType: 'application/pdf' });
    const s = await yedekIsi.evraklariYedekle({ klasorId: 'ev', gunluk: sessiz, istemci, indir: kotuIndir, liste });
    expect(s.yuklenen).toBe(1);
    expect(s.hatali).toBe(1);
    expect(s.hatalar[0]).toContain('a.pdf');
    // Hatalı dosya KAYDEDİLMEZ: ertesi gece yeniden denenir
    expect(await YedekDosya.countDocuments()).toBe(1);
  });

  test('süre bütçesi dolunca durur ve kalanı ertesi güne bırakır', async () => {
    const istemci = sahteDrive();
    let t = 0;
    const simdi = () => { t += 700 * 1000; return t; };   // her kontrolde 700 sn ilerlet
    const s = await yedekIsi.evraklariYedekle({ klasorId: 'ev', gunluk: sessiz, istemci, indir, liste, simdi });
    expect(s.sureDoldu).toBe(true);
    expect(s.yuklenen).toBeLessThan(2);
  });

  test('adet bütçesi ortam değişkeniyle sınırlanır', async () => {
    const eski = process.env.YEDEK_EVRAK_ADET;
    process.env.YEDEK_EVRAK_ADET = '1';
    try {
      const s = await yedekIsi.evraklariYedekle({ klasorId: 'ev', gunluk: sessiz, istemci: sahteDrive(), indir, liste });
      expect(s.yuklenen).toBe(1);
      expect(s.sureDoldu).toBe(true);
    } finally { if (eski === undefined) delete process.env.YEDEK_EVRAK_ADET; else process.env.YEDEK_EVRAK_ADET = eski; }
  });
});

describe('envanter', () => {
  test('bütün modüllerdeki dosyaları tek listede toplar, tekrarları ayıklar', async () => {
    const ayniAdres = 'https://res.cloudinary.com/x/ortak.pdf';
    await DosyaTakip.create({
      firma, firmaId: 'A1', firmaUnvan: 'GLOBTEKS', olusturanKullanici: kullanici, olusturanAdi: 'T',
      talepTuru: 'Belge Başvuru Talebi', ytbNo: '568289',
      dosyalar: [
        { dosyaAdi: 'vergi.pdf', dosyaYolu: ayniAdres, dosyaBoyutu: 100 },
        { dosyaAdi: 'imza.pdf', dosyaYolu: 'https://res.cloudinary.com/x/imza.pdf', dosyaBoyutu: 200 },
        { dosyaAdi: 'yerelde.pdf', dosyaYolu: '/opt/render/uploads/eski.pdf', dosyaBoyutu: 300 } // adres değil → atlanır
      ]
    });
    await UploadedDocument.create({
      tesvikModel: 'Tesvik', tesvikId: new ObjectId(), listType: 'local', rowId: 'r1',
      documentType: 'diger', fileName: 'f.pdf', originalName: 'fatura.pdf',
      fileUrl: ayniAdres, fileSize: 400   // aynı adres → tek kayıt olmalı
    });
    const cariDosyaAdresi = 'https://res.cloudinary.com/x/dekont.pdf';
    await CariHareket.create({
      firma, tur: 'odenen', belgeAdi: 'Hizmet', tutar: 100, tarih: new Date(),
      dosya: { dosyaAdi: 'dekont.pdf', dosyaYolu: cariDosyaAdresi, dosyaBoyutu: 120, dosyaTipi: 'application/pdf' }
    });
    const liste = await envanter();
    const adresler = liste.map((x) => x.anahtar);
    expect(adresler).toContain(ayniAdres);
    expect(adresler).toContain('https://res.cloudinary.com/x/imza.pdf');
    expect(liste).toContainEqual(expect.objectContaining({ anahtar: cariDosyaAdresi, kaynak: 'cariHareket' }));
    expect(adresler.filter((a) => a === ayniAdres)).toHaveLength(1);       // tekrar yok
    expect(adresler.some((a) => a.startsWith('/opt'))).toBe(false);        // yerel yol yedeklenemez
  });
});

describe('saklama ve çalışma kaydı', () => {
  test('saklama süresi dolan veritabanı yedekleri silinir, yenileri kalır', async () => {
    const eski = new Date(Date.now() - 60 * 86400000).toISOString();
    const yeni = new Date().toISOString();
    const silinenler = [];
    const istemci = {
      ...sahteDrive(),
      listele: async () => ([
        { id: '1', name: 'GM_Veritabani_eski.zip', createdTime: eski },
        { id: '2', name: 'GM_Veritabani_yeni.zip', createdTime: yeni }
      ]),
      sil: async (id) => { silinenler.push(id); }
    };
    const s = await yedekIsi.eskileriTemizle({ klasorId: 'vt', gunluk: sessiz, istemci });
    expect(s.silinen).toBe(1);
    expect(silinenler).toEqual(['1']);
  });

  test('tam tur çalışma kaydı yazar', async () => {
    const istemci = sahteDrive();
    const sonuc = await yedekIsi.calistir({ tur: 'elle', baslatan: 'Seda', istemci, gunluk: sessiz, liste: () => Promise.resolve([]) });
    expect(sonuc.basarili).toBe(true);
    const kayit = await YedekCalismasi.findOne({}).lean();
    expect(kayit.baslatan).toBe('Seda');
    expect(kayit.veritabani.driveId).toBeTruthy();
    expect(kayit.bitti).toBeTruthy();
  });

  test('yükleme arşiv yazılırken patlarsa süreç düşmez, gerçek hata yüzeye çıkar', async () => {
    // Node 15+ ile sahipsiz reddedilen söz süreci öldürür: gece işi backend'i düşürmemeli.
    const sahipsiz = [];
    const dinleyici = (e) => sahipsiz.push(e);
    process.on('unhandledRejection', dinleyici);
    try {
      const istemci = { ...sahteDrive(), dosyaYukle: async () => { throw new Error('Drive 403: kota'); } };
      await expect(yedekIsi.veritabaniniYedekle({ klasorId: 'vt', baslatan: 'T', gunluk: sessiz, istemci }))
        .rejects.toThrow('Drive 403: kota');
      await new Promise((r) => setImmediate(r));
      expect(sahipsiz).toHaveLength(0);
    } finally { process.removeListener('unhandledRejection', dinleyici); }
  });

  test('yapılandırılmamışsa anlaşılır hata verir', async () => {
    const istemci = sahteDrive({ yapilandirildi: false });
    await expect(yedekIsi.calistir({ istemci, gunluk: sessiz })).rejects.toThrow(/yapılandırılmamış/i);
  });

  test('yedek ortasında patlarsa BAŞARISIZ olarak kaydedilir (sessizce kaybolmaz)', async () => {
    const istemci = sahteDrive({ yuklemeHatasi: 'Drive kotası doldu' });
    await expect(yedekIsi.calistir({ istemci, gunluk: sessiz, liste: () => Promise.resolve([]) })).rejects.toThrow('Drive kotası doldu');
    const kayit = await YedekCalismasi.findOne({}).lean();
    expect(kayit.basarili).toBe(false);
    expect(kayit.hata).toContain('Drive kotası doldu');
  });
});
