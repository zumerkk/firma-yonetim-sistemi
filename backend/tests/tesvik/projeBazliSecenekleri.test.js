const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

require('../../models/User');
const Firma = require('../../models/Firma');
const YeniTesvik = require('../../models/YeniTesvik');
const DestekSinifi = require('../../models/DestekSinifi');
const ctrl = require('../../controllers/yeniTesvikController');
const { validateCreateTesvik, validateUpdateTesvik } = require('../../middleware/validation');

jest.setTimeout(60000);

let mem;
let firma;
let sira = 0;
const kullanici = { _id: new mongoose.Types.ObjectId(), adSoyad: 'Test Uzman', email: 'uzman@example.test', rol: 'admin' };
const app = express();
app.use(express.json());
app.use((req, _res, next) => { req.user = kullanici; next(); });
app.get('/templates', ctrl.getTesvikFormTemplate);
app.get('/options/:type', ctrl.getOptionsForType);
app.post('/tesvikler', validateCreateTesvik, ctrl.createTesvik);
app.put('/tesvikler/:id', validateUpdateTesvik, ctrl.updateTesvik);

beforeAll(async () => {
  mem = await MongoMemoryServer.create();
  await mongoose.connect(mem.getUri());
  firma = new mongoose.Types.ObjectId();
  await Firma.collection.insertOne({
    _id: firma, firmaId: 'A000001', tamUnvan: 'PROJE TEST A.Ş.', vergiNoTC: '1234567890', aktif: true
  });
});

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  await mongoose.disconnect();
  if (mem) await mem.stop();
});

const normalSiniflar = [
  { kod: 'GENEL', aciklama: 'GENEL', kategori: 'Genel' },
  { kod: 'BOLGESEL', aciklama: 'BÖLGESEL', kategori: 'Bölgesel' }
];

const belgeVerisi = (projeBazli = true) => ({
  gmId: `GM-PROJE-${++sira}`,
  firma: String(firma),
  yatirimciUnvan: 'PROJE TEST A.Ş.',
  belgeYonetimi: {
    belgeId: `PROJE-${sira}`, belgeNo: String(sira), belgeTarihi: '2026-12-16',
    dayandigiKanun: projeBazli ? '2016/9495' : '2012/3305'
  },
  yatirimBilgileri: {
    yatirimKonusu: '3512', destekSinifi: projeBazli ? 'PROJE_BAZLI' : 'GENEL', yerinIl: 'ANKARA', yerinIlce: 'ÇANKAYA'
  }
});

const projeDegerleriniDogrula = async (id) => {
  const belge = await YeniTesvik.findById(id).lean();
  expect(belge.belgeYonetimi.dayandigiKanun).toBe('2016/9495');
  expect(belge.yatirimBilgileri.destekSinifi).toBe('PROJE_BAZLI');
};

test('form şablonu mevcut seçeneklerin sırasını koruyarak proje bazlı sınıfı ve kararnamesini sunar', async () => {
  jest.spyOn(DestekSinifi, 'getAktifDestekSiniflari').mockResolvedValue(normalSiniflar);
  const res = await request(app).get('/templates');
  expect(res.status).toBe(200);
  expect(res.body.data.destekSiniflari.map(option => option.value)).toEqual(['GENEL', 'BOLGESEL', 'PROJE_BAZLI']);
  expect(res.body.data.destekSiniflari.at(-1)).toMatchObject({ value: 'PROJE_BAZLI', label: 'PROJE BAZLI' });
  expect(res.body.data.dayandigiKanunlar).toEqual(expect.arrayContaining([expect.objectContaining({ value: '2016/9495' })]));
});

test('seçenek endpoint’i beklenen gerçek diziyi ve doğru sayıyı döndürür', async () => {
  jest.spyOn(DestekSinifi, 'getAktifDestekSiniflari').mockResolvedValue(normalSiniflar);
  const res = await request(app).get('/options/destekSiniflari');
  expect(res.status).toBe(200);
  expect(res.body.data.map(option => option.value)).toEqual(['GENEL', 'BOLGESEL', 'PROJE_BAZLI']);
  expect(res.body.count).toBe(3);
});

test.each([
  ['canonical kod', 'PROJE_BAZLI', 'PROJE BAZLI'],
  ['eşdeğer eski etiket', 'ESKI_PROJE', 'Proje bazlı']
])('mevcut %s aynı konumda tutulur ve ikinci seçenek eklenmez', async (_ad, kod, aciklama) => {
  jest.spyOn(DestekSinifi, 'getAktifDestekSiniflari').mockResolvedValue([
    normalSiniflar[0], { kod, aciklama, kategori: 'Mevcut kategori' }, normalSiniflar[1]
  ]);
  const res = await request(app).get('/options/destekSiniflari');
  expect(res.status).toBe(200);
  expect(res.body.data.map(option => option.value)).toEqual(['GENEL', 'PROJE_BAZLI', 'BOLGESEL']);
  expect(res.body.data[1]).toMatchObject({ label: 'PROJE BAZLI', kategori: 'Mevcut kategori' });
  expect(res.body.count).toBe(3);
});

test('destek sınıfı kaynağı hata verdiğinde fallback içinde de proje bazlı seçenek bulunur', async () => {
  jest.spyOn(DestekSinifi, 'getAktifDestekSiniflari').mockRejectedValue(new Error('Test kaynak hatası'));
  const res = await request(app).get('/templates');
  expect(res.status).toBe(200);
  const siniflar = res.body.data.destekSiniflari;
  expect(siniflar.filter(option => option.value === 'PROJE_BAZLI')).toEqual([
    expect.objectContaining({ label: 'PROJE BAZLI' })
  ]);
  expect(siniflar[0].value).toBe('GENEL');
});

test('yeni belge oluşturma doğrulamasından geçen iki proje bazlı değer veritabanında saklanır', async () => {
  const res = await request(app).post('/tesvikler').send(belgeVerisi());
  expect(res.status).toBe(201);
  await projeDegerleriniDogrula(res.body.data._id);
});

test('mevcut belge proje bazlı olarak güncellenir ve başka alan kaydedildiğinde değerler korunur', async () => {
  const data = belgeVerisi(false);
  const created = await request(app).post('/tesvikler').send(data);
  expect(created.status).toBe(201);
  const id = created.body.data._id;
  const updated = await request(app).put(`/tesvikler/${id}`).send({
    belgeYonetimi: { ...data.belgeYonetimi, dayandigiKanun: '2016/9495' },
    yatirimBilgileri: { ...data.yatirimBilgileri, destekSinifi: 'PROJE_BAZLI' }
  });
  expect(updated.status).toBe(200);
  await projeDegerleriniDogrula(id);
  const unrelated = await request(app).put(`/tesvikler/${id}`).send({ yatirimciUnvan: 'PROJE TEST GÜNCEL A.Ş.' });
  expect(unrelated.status).toBe(200);
  await projeDegerleriniDogrula(id);
});
