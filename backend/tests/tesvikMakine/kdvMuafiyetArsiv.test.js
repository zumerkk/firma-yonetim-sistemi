const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const AdmZip = require('adm-zip');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../../models/User');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const eski = require('../../services/tesvikMakine/kdvMuafiyetService');
const app = express();
app.use('/arsiv', require('../../routes/kdvMuafiyetArsiv'));
app.use('/makine', require('../../routes/tesvikMakine'));
const token = {};
let db;
const belge = new mongoose.Types.ObjectId();
const k = { orijinalAd: '../a.pdf', indirmeToken: 'gizli', dosyaYolu: 'ozel/klasor', boyut: 4 };
const zipYolu = '/arsiv/arsiv.zip';
jest.setTimeout(60000);

beforeAll(async () => {
  process.env.JWT_SECRET = 'arsiv-test';
  const args = process.platform === 'darwin' && !process.env.MONGOMS_SYSTEM_BINARY ? ['--nounixsocket'] : [];
  db = await MongoMemoryServer.create({ instance: { args } });
  await mongoose.connect(db.getUri());
  for (const rol of ['admin','kullanici','readonly']) {
    const { insertedId } = await User.collection.insertOne({ rol, aktif: true, email: rol + '@example.test' });
    token[rol] = jwt.sign({ id: String(insertedId) }, process.env.JWT_SECRET);
  }
  const row = { _id: belge, yatirimciUnvan: '=2+2', belgeYonetimi: { belgeNo: '123' }, kdvMuafiyetYazisi: k };
  await Tesvik.collection.insertMany([row, { _id: new mongoose.Types.ObjectId() }]);
  await YeniTesvik.collection.insertOne({ ...row, aktif: false });
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await mongoose.disconnect();
  if (db) await db.stop();
});

const indir = () => request(app).get(zipYolu).auth(token.admin, { type: 'bearer' }).buffer(true)
  .parse((res, cb) => {
    const parcalar = [];
    res.on('data', d => parcalar.push(d));
    res.on('end', () => cb(null, Buffer.concat(parcalar)));
  });
test('yalnızca yöneticiler arşivi alabilir', async () => {
  await request(app).get(zipYolu).expect(401);
  for (const rol of ['readonly','kullanici']) await request(app).get(zipYolu).auth(token[rol], { type: 'bearer' }).expect(403);
});
test('iki sistemde de aynı numaralı yazılar ezilmez, bağlantı ve depolama bilgisi çıkmaz', async () => {
  jest.spyOn(eski, 'fetchBuffer').mockResolvedValue({ buffer: Buffer.from('test') });
  const { body } = await indir().expect(200).expect('Cache-Control', /no-store/);
  const zip = new AdmZip(body);
  expect(zip.getEntries().map(e => e.entryName).sort()).toEqual([
    '0001_Eski_123/_a.pdf', '0002_Yeni_123/_a.pdf', 'KDV_kayitlari.json', 'KDV_listesi.csv'
  ]);
  expect(zip.readAsText('0002_Yeni_123/_a.pdf')).toBe('test');
  expect(zip.readAsText('KDV_kayitlari.json')).not.toMatch(/gizli|ozel\/klasor/);
  expect(zip.readAsText('KDV_listesi.csv')).toContain("\"'=2+2\"");
});
test('indirilemeyenler açıkça raporlanır, kayıtlar korunur', async () => {
  jest.spyOn(eski, 'fetchBuffer').mockRejectedValueOnce(new Error('depo')).mockResolvedValue({ buffer: Buffer.from('test') });
  const { body } = await indir().expect(200);
  const zip = new AdmZip(body);
  expect(zip.readAsText('EKSIK_DOSYALAR.txt')).toMatch(/^1 kayıt/);
  expect(JSON.parse(zip.readAsText('KDV_kayitlari.json')).map(x => x.Durum)).toEqual(['Alınamadı', 'Eklendi']);
  expect((await Tesvik.findById(belge).lean()).kdvMuafiyetYazisi.indirmeToken).toBe(k.indirmeToken);
});
test.each(['post','patch','delete'])('eski yönetim işlemi %s kapalı, okuma açık', async method => {
  const adres = '/makine/certificates/Tesvik/' + belge + '/kdv-muafiyet';
  await request(app)[method](adres).auth(token.admin, { type: 'bearer' }).expect(410);
  await request(app).get(adres).auth(token.admin, { type: 'bearer' }).expect(200);
  expect((await Tesvik.findById(belge).lean()).kdvMuafiyetYazisi.indirmeToken).toBe(k.indirmeToken);
});
