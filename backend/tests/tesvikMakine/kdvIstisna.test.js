const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../../models/User');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const KdvIstisna = require('../../models/KdvIstisna');
const depo = require('../../services/tesvikMakine/faturaEvrakDeposu');
const portal = require('../../services/musteriPortal/portalService');
const { envanter } = require('../../services/yedek/evrakEnvanteri');
const { KOLEKSIYONLAR } = require('../../services/yedek/veritabaniArsivi');

jest.mock('../../services/tesvikMakine/storageService', () => ({
  ...jest.requireActual('../../services/tesvikMakine/storageService'),
  isCloudinaryConfigured: () => false
}));
jest.setTimeout(60_000);

const app = express();
app.use('/api/kdv-istisna', require('../../routes/kdvIstisna'));
app.use('/api/musteri-belge', require('../../routes/musteriPortal'));
const id = new mongoose.Types.ObjectId();
const diger = new mongoose.Types.ObjectId();
const pasif = new mongoose.Types.ObjectId();
const adres = (sistem = 'eski', belge = id) => '/api/kdv-istisna/' + sistem + '/' + belge;
const belge = adres();
const pdf = Buffer.from('%PDF-1.4\nTest\n%%EOF\n');
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const jpg = Buffer.from('ffd8ffe000104a4649460001ffd9', 'hex');
const kullanicilar = {};
let mongo;

beforeAll(async () => {
  process.env.JWT_SECRET = 'kdv-test';
  const args = process.platform === 'darwin' && !process.env.MONGOMS_SYSTEM_BINARY ? ['--nounixsocket'] : [];
  mongo = await MongoMemoryServer.create({ instance: { args } });
  await mongoose.connect(mongo.getUri());
  for (const rol of ['admin', 'kullanici', 'readonly']) {
    const _id = new mongoose.Types.ObjectId();
    await User.collection.insertOne({ _id, rol, aktif: true, email: rol + '@example.test' });
    kullanicilar[rol] = jwt.sign({ id: String(_id) }, process.env.JWT_SECRET);
  }
  await Tesvik.collection.insertMany([{ _id: id }, { _id: diger }, { _id: pasif, aktif: false }]);
  await YeniTesvik.collection.insertOne({ _id: id });
});
afterEach(async () => {
  jest.restoreAllMocks();
  if (!mongoose.connection.readyState) return;
  const kayitlar = await KdvIstisna.find({}).select('+dosyalar.depo');
  for (const kayit of kayitlar) {
    for (const d of kayit.dosyalar) await depo.sil(d.depo);
  }
  await KdvIstisna.deleteMany({});
});
afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

const oku = (url = belge, rol = 'readonly') => request(app).get(url).auth(kullanicilar[rol], { type: 'bearer' });
const yukle = (url = belge, kategori = 'bildirim', tarih = '2026-12-27', rol = 'kullanici') =>
  request(app).post(url + '/yazi').auth(kullanicilar[rol], { type: 'bearer' }).field('kategori', kategori).field('tarih', tarih);
const bilgi = (rol = 'admin') => request(app).post(belge + '/bilgi')
  .auth(kullanicilar[rol], { type: 'bearer' }).field('kategori', 'gecici_37');

async function firmaAdresi(model = 'Tesvik', belgeId = id) {
  const { link } = await portal.linkUret(model, belgeId, {
    yenile: true, baslangicTarihi: '2000-01-01', bitisTarihi: '2099-12-31'
  });
  return '/api/musteri-belge/' + link.split('/belge/')[1] + '/kdv-istisna';
}
const firmaYukle = url => request(app).post(url + '/yazi')
  .field('kategori', 'bildirim').field('tarih', '2026-12-27').attach('dosyalar', pdf, 'firma.pdf');

test('personel adresi oturum gerektirir, salt okunur hesap yükleyemez, aktif bir belge gerekir', async () => {
  await request(app).get(belge).expect(401);
  await request(app).get(belge + '/bilgi/gecici_37').expect(401);
  await yukle(belge, 'bildirim', '2026-01-01', 'readonly').attach('dosyalar', pdf, 'test.pdf').expect(403);
  await bilgi('kullanici').attach('dosya', pdf, 'bilgi.pdf').expect(403);
  await oku(adres('eski', pasif)).expect(404);
  await oku(adres('yeni', diger)).expect(404);
  await oku(adres('eski', 'gecersiz')).expect(404);
  await oku(adres('farkli')).expect(400);
  const yanit = await oku().expect(200);
  expect(yanit.body.data).toEqual({ yazilar: [], bilgiler: [], yazabilir: false, bilgiYukleyebilir: false });
});

test('yazı ve ekleri tarihleriyle görünür, depo bilgileri gizlenir, belge ve sistem kapsamı aşılmaz', async () => {
  await yukle().attach('dosyalar', pdf, 'yazı.pdf').attach('dosyalar', png, 'ek.png').expect(201);
  await yukle(belge, 'resmi_muhurlu', '2026-01-01').attach('dosyalar', pdf, 'ilk.pdf').expect(201);
  await yukle(adres('yeni'), 'vergi_dairesi').attach('dosyalar', jpg, 'ekran.jpg').expect(201);
  await yukle(adres('eski', diger), 'gecici_37').attach('dosyalar', pdf, 'insaat.pdf').expect(201);
  const { body } = await oku(belge, 'kullanici').expect(200);
  expect(body.data).toMatchObject({ yazabilir: true, bilgiYukleyebilir: false });
  expect(body.data.yazilar.map(y => y.tarih)).toEqual(['2026-12-27', '2026-01-01']);
  expect(JSON.stringify(body)).not.toMatch(/depo|dosyaYolu|olusturanKullanici/);
  const dosyalar = body.data.yazilar[0].dosyalar;
  expect(dosyalar.map(d => d.dosyaAdi)).toEqual(['yazı.pdf', 'ek.png']);
  const yol = '/dosya/' + dosyalar[0]._id;
  const acilan = await oku(belge + yol).expect(200);
  expect(acilan.headers['content-disposition']).toMatch(/^inline/);
  expect(acilan.headers['cache-control']).toMatch(/no-store/);
  expect(acilan.body).toEqual(pdf);
  expect((await oku(belge + '/dosya/' + dosyalar[1]._id)).body).toEqual(png);
  await oku(adres('eski', diger) + yol).expect(404);
  await oku(adres('yeni') + yol).expect(404);
  const yeni = (await oku(adres('yeni'))).body.data.yazilar;
  expect(yeni).toHaveLength(1);
  expect((await oku(adres('yeni') + '/dosya/' + yeni[0].dosyalar[0]._id)).body).toEqual(jpg);
});

test('ortak PDF sürümleri saklanır, en yenisi açılır ve belgeler özel dosya yedeğine dahil edilir', async () => {
  await bilgi().attach('dosya', pdf, 'eski.pdf').expect(201);
  const yeniPdf = Buffer.from('%PDF-1.7\nSon\n%%EOF\n');
  await bilgi().attach('dosya', yeniPdf, 'guncel.pdf').expect(201);
  const { body } = await oku(adres('yeni'), 'admin').expect(200);
  expect(body.data).toEqual({
    yazilar: [], bilgiler: [{ kategori: 'gecici_37', dosyaAdi: 'guncel.pdf' }],
    yazabilir: true, bilgiYukleyebilir: true
  });
  expect((await oku(adres('yeni') + '/bilgi/gecici_37')).body).toEqual(yeniPdf);
  await oku(belge + '/bilgi/bildirim').expect(404);
  await yukle().attach('dosyalar', pdf, 'yazi.pdf').expect(201);
  expect(KOLEKSIYONLAR).toContainEqual(expect.objectContaining({ model: KdvIstisna, gizliAlanlariAl: true }));
  const dosyalar = (await envanter()).filter(e => e.kaynak === 'kdvIstisna');
  expect(dosyalar.map(d => d.ad).sort()).toEqual(['eski.pdf', 'guncel.pdf', 'yazi.pdf']);
});

test('hatalı tarih, tür, içerik, eksik ve çok sayıda dosya depoya ulaşmadan reddedilir', async () => {
  const yaz = jest.spyOn(depo, 'kaydet');
  await yukle(belge, 'bildirim', '2026-02-30').attach('dosyalar', pdf, 'a.pdf').expect(400);
  await yukle(belge, 'abc').attach('dosyalar', pdf, 'a.pdf').expect(400);
  await yukle().attach('dosyalar', png, 'a.pdf').expect(400);
  await yukle().attach('dosyalar', pdf, 'a.html').expect(400);
  await yukle().expect(400);
  await bilgi().attach('dosya', jpg, 'ekran.jpg').expect(400);
  const cok = yukle();
  for (let i = 0; i < 7; i++) cok.attach('dosyalar', pdf, 'a.pdf');
  await cok.expect(400);
  expect(yaz).not.toHaveBeenCalled();
});

test('KDV yazısındaki ZIP ve RAR indirilebilir, bilgilendirme yalnızca PDF kabul eder', async () => {
  const url = await firmaAdresi();
  const rar = Buffer.from('526172211a0700cf907300000d00000000000000c43d7b00400700', 'hex');
  const zip = Buffer.from('504b0506' + '00'.repeat(18), 'hex');
  await bilgi().attach('dosya', rar, 'bilgi.rar').expect(400);
  await yukle().attach('dosyalar', pdf, 'sahte.zip').expect(400);
  await request(app).post(url + '/yazi').field('kategori', 'bildirim').field('tarih', '2026-12-29')
    .attach('dosyalar', zip, { filename: 'ek.zip', contentType: 'application/x-zip' })
    .attach('dosyalar', rar, { filename: 'ek.RAR', contentType: 'application/rar' }).expect(201);
  const dosyalar = (await oku()).body.data.yazilar[0].dosyalar;
  expect(dosyalar.map(d => d.mimeType)).toEqual(['application/zip', 'application/vnd.rar']);
  for (const ek of dosyalar) {
    await request(app).get(url + '/dosya/' + ek._id).expect(200)
      .expect('Content-Type', ek.mimeType).expect('Content-Disposition', /^attachment/);
  }
});

test('ikinci ek yüklenemezse ilki geri alınır, yarım kayıt oluşmaz', async () => {
  const sil = jest.spyOn(depo, 'sil');
  const kaydet = depo.kaydet;
  jest.spyOn(depo, 'kaydet').mockImplementationOnce(kaydet).mockRejectedValueOnce(new Error('dosya hatası'));
  await yukle().attach('dosyalar', pdf, 'a.pdf').attach('dosyalar', pdf, 'b.pdf').expect(500);
  expect(sil).toHaveBeenCalledTimes(1);
  expect(await KdvIstisna.countDocuments()).toBe(0);
});

test('kayıt yazıldıktan sonra bağlantı kesilirse dosya silinmez ve mevcut kayıt döner', async () => {
  const sil = jest.spyOn(depo, 'sil');
  const olustur = KdvIstisna.create.bind(KdvIstisna);
  jest.spyOn(KdvIstisna, 'create').mockImplementationOnce(async veri => {
    await olustur(veri);
    throw new Error('Yanıt kesildi');
  });
  const yanit = await yukle().attach('dosyalar', pdf, 'yazi.pdf').expect(201);
  expect(sil).not.toHaveBeenCalled();
  const liste = (await oku()).body.data.yazilar;
  expect(liste).toHaveLength(1);
  expect(liste[0]._id).toEqual(yanit.body.data._id);
  expect((await oku(belge + '/dosya/' + liste[0].dosyalar[0]._id)).body).toEqual(pdf);
});

test('müşteri ortak PDF’yi okuyabilir, yönetici oturumuyla bile müşteri yolundan değiştiremez', async () => {
  const url = await firmaAdresi();
  const ortak = (await bilgi().attach('dosya', pdf, 'ortak.pdf').expect(201)).body.data;
  const { body, headers } = await request(app).get(url).expect(200);
  expect(headers['cache-control']).toMatch(/no-store/);
  expect(body.data).toEqual({
    yazilar: [], bilgiler: [{ kategori: 'gecici_37', dosyaAdi: 'ortak.pdf' }],
    yazabilir: true, bilgiYukleyebilir: false
  });
  const yaz = jest.spyOn(depo, 'kaydet');
  await request(app).post(url + '/bilgi').auth(kullanicilar.admin, { type: 'bearer' })
    .field('kategori', 'gecici_37').attach('dosya', pdf, 'degistir.pdf').expect(403);
  await request(app).delete(url + '/yazi/' + ortak._id).expect(404);
  expect(yaz).not.toHaveBeenCalled();
  expect((await request(app).get(url + '/bilgi/gecici_37').expect(200)).body).toEqual(pdf);
});

test('müşteri sadece bağlı belgeye yazabilir ve personelin o belgedeki yazısını ekleriyle kaldırabilir', async () => {
  const url = await firmaAdresi();
  const yeni = await firmaAdresi('YeniTesvik');
  const baska = await firmaAdresi('Tesvik', diger);
  await yukle().attach('dosyalar', pdf, 'tarih.pdf').attach('dosyalar', png, 'ek.png').expect(201);
  // Önceki sürümde eklenen kayıtlarda kaynak ve silinme alanı bulunmaz.
  await KdvIstisna.collection.updateOne({ tur: 'yazi' }, { $unset: { kaynak: 1, silinmeTarihi: 1 } });
  const { body } = await request(app).get(url).expect(200);
  const [yazi] = body.data.yazilar;
  expect(JSON.stringify(body)).not.toMatch(/depo|olusturanKullanici|dosyaYolu/);
  const ek = '/dosya/' + yazi.dosyalar[1]._id;
  const sil = '/yazi/' + yazi._id;
  expect((await request(app).get(url + ek).expect(200)).body).toEqual(png);
  for (const farkli of [yeni, baska]) {
    expect((await request(app).get(farkli).expect(200)).body.data.yazilar).toEqual([]);
    await request(app).get(farkli + ek).expect(404);
    await request(app).delete(farkli + sil).expect(404);
  }
  const kaldir = jest.spyOn(depo, 'sil');
  await request(app).delete(url + sil).expect(200);
  await request(app).delete(url + sil).expect(404);
  expect(kaldir).not.toHaveBeenCalled();
  const arsiv = await KdvIstisna.findById(yazi._id).lean();
  expect(arsiv).toMatchObject({ silenKaynak: 'firma', silinmeTarihi: expect.any(Date) });
  expect(arsiv.silenKullanici).toBeFalsy();
  expect((await oku()).body.data.yazilar).toEqual([]);
  expect((await request(app).get(url)).body.data.yazilar).toEqual([]);
  for (const d of yazi.dosyalar) {
    await request(app).get(url + '/dosya/' + d._id).expect(404);
    await oku(belge + '/dosya/' + d._id).expect(404);
  }
  expect((await envanter()).filter(e => e.kaynak === 'kdvIstisna')).toHaveLength(2);
});

test('müşteri yüklemesini sadece ilgili belgedeki yetkili personel silebilir, işlem sahibi kaydedilir', async () => {
  const url = await firmaAdresi('YeniTesvik');
  const { body } = await firmaYukle(url).query({ tesvikModel: 'Tesvik', tesvikId: String(diger) }).expect(201);
  const kayit = await KdvIstisna.findById(body.data._id).lean();
  expect(kayit).toMatchObject({ kaynak: 'firma', tur: 'yazi', tesvikModel: 'YeniTesvik', tesvikId: id });
  expect(kayit.olusturanKullanici).toBeFalsy();
  expect(JSON.stringify(kayit)).not.toContain(url.split('/')[3]);
  const [yazi] = (await oku(adres('yeni'))).body.data.yazilar;
  expect(yazi._id).toEqual(body.data._id);
  const sil = '/yazi/' + yazi._id;
  await request(app).delete(adres('yeni') + sil).expect(401);
  await request(app).delete(adres('yeni') + sil).auth(kullanicilar.readonly, { type: 'bearer' }).expect(403);
  await request(app).delete(belge + sil).auth(kullanicilar.admin, { type: 'bearer' }).expect(404);
  await request(app).delete(adres('yeni') + sil).auth(kullanicilar.kullanici, { type: 'bearer' }).expect(200);
  const sonuc = await KdvIstisna.findById(yazi._id).lean();
  expect(sonuc.silenKaynak).toBe('personel');
  expect(String(sonuc.silenKullanici)).toBe(jwt.decode(kullanicilar.kullanici).id);
  await request(app).get(url + '/dosya/' + yazi.dosyalar[0]._id).expect(404);
});

test('yenilenen, süresi dolan veya pasif belgeye ait bağlantı ile KDV işlemi yapılamaz', async () => {
  const eski = await firmaAdresi();
  const sureli = await firmaAdresi();
  const kapali = await firmaAdresi('Tesvik', pasif);
  await bilgi().attach('dosya', pdf, 'ortak.pdf').expect(201);
  await yukle().attach('dosyalar', pdf, 'yazi.pdf').expect(201);
  const [yazi] = (await oku()).body.data.yazilar;
  await Tesvik.updateOne({ _id: id }, { $set: { 'musteriPortal.bitisTarihi': new Date('2001-01-01') } });
  const yaz = jest.spyOn(depo, 'kaydet');
  for (const url of [eski, sureli, kapali]) {
    await request(app).get(url).expect(404);
    await request(app).get(url + '/bilgi/gecici_37').expect(404);
    await request(app).get(url + '/dosya/' + yazi.dosyalar[0]._id).expect(404);
    await firmaYukle(url).expect(404);
    await request(app).delete(url + '/yazi/' + yazi._id).expect(404);
  }
  expect(yaz).not.toHaveBeenCalled();
  expect((await oku()).body.data.yazilar).toHaveLength(1);
});

test('yükleme sırasında müşteri bağlantısı kapatılırsa yazı ve geçici ek kalmaz', async () => {
  const url = await firmaAdresi();
  const kaydet = depo.kaydet;
  const sil = jest.spyOn(depo, 'sil');
  jest.spyOn(depo, 'kaydet').mockImplementationOnce(async dosya => {
    const ref = await kaydet(dosya);
    await portal.linkKapat('Tesvik', id);
    return ref;
  });
  await firmaYukle(url).expect(404);
  expect(sil).toHaveBeenCalledTimes(1);
  expect(await KdvIstisna.countDocuments()).toBe(0);
});
