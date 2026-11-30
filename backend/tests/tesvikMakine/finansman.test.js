const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const AdmZip = require('adm-zip');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const User = require('../../models/User');
const FinansmanKalemi = require('../../models/FinansmanKalemi');
const portal = require('../../services/musteriPortal/portalService');
const depo = require('../../services/tesvikMakine/faturaEvrakDeposu');
jest.mock('../../services/tesvikMakine/storageService', () => ({ ...jest.requireActual('../../services/tesvikMakine/storageService'), isCloudinaryConfigured: () => false }));
jest.setTimeout(60000);
const app = express(); app.use(express.json());
app.use('/api/tesvik-makine', require('../../routes/tesvikMakine'));
app.use('/api/musteri-belge', require('../../routes/musteriPortal'));
const belgeId = new mongoose.Types.ObjectId(), farkliBelge = new mongoose.Types.ObjectId(), staffId = new mongoose.Types.ObjectId();
const pdf = Buffer.from('%PDF-1.4\nSentetik itfa plani\n%%EOF');
const xls = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.from('sentetik XLS')]);
const zip = new AdmZip(); zip.addFile('[Content_Types].xml', Buffer.from('<Types/>')); zip.addFile('xl/workbook.xml', Buffer.from('<workbook/>')); const xlsx = zip.toBuffer();
const veri = { krediTuru: 'kredi', bankaAdi: 'Test Bankası', kullanimTarihi: '2026-11-30', kullanimMiktari: 12500.25, dovizCinsi: 'TRY', krediKaynagi: 'ic' };
const staffUrl = (model = 'Tesvik', id = belgeId) => `/api/tesvik-makine/certificates/${model}/${id}/finansman`;
const firmaUrl = (t) => `/api/musteri-belge/${t}/finansman`;
const planlar = [{ bytes: pdf, name: 'plan.pdf', mime: 'application/pdf' }, { bytes: xls, name: 'eski.xls', mime: 'application/vnd.ms-excel' }, { bytes: xlsx, name: 'yeni.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }];
let mongo, editor, readonly, token, yeniToken, storage, counter;
function ekle(url = staffUrl(), govde = {}, files = [planlar[0]], actor = editor) {
  let r = request(app).post(url); if (actor) r = r.auth(actor, { type: 'bearer' });
  r = r.field('veri', JSON.stringify({ ...veri, istekId: `finance-${new mongoose.Types.ObjectId()}`, ...govde }));
  for (const f of files) r = r.attach('itfaPlani', f.bytes, { filename: f.name, contentType: f.mime }); return r;
}
beforeAll(async () => {
  process.env.JWT_SECRET = 'finansman-fixture-test-secret'; mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  const readId = new mongoose.Types.ObjectId();
  await User.collection.insertMany([{ _id: staffId, email: 'finance-staff@example.test', adSoyad: 'Özel Personel', aktif: true, rol: 'kullanici' }, { _id: readId, email: 'finance-readonly@example.test', adSoyad: 'Okuyucu', aktif: true, rol: 'readonly' }]);
  editor = jwt.sign({ id: String(staffId) }, process.env.JWT_SECRET); readonly = jwt.sign({ id: String(readId) }, process.env.JWT_SECRET);
});
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });
beforeEach(async () => {
  await Promise.all([Tesvik.deleteMany({}), YeniTesvik.deleteMany({}), FinansmanKalemi.deleteMany({})]);
  await Tesvik.collection.insertMany([{ _id: belgeId }, { _id: farkliBelge }]); await YeniTesvik.collection.insertOne({ _id: belgeId });
  [token, yeniToken] = (await Promise.all(['Tesvik', 'YeniTesvik'].map((m) => portal.linkUret(m, belgeId, { baslangicTarihi: '2000-01-01', bitisTarihi: '2099-12-31' })))).map((x) => x.link.split('/belge/')[1]);
  storage = new Map(); counter = 0;
  jest.spyOn(depo, 'kaydet').mockImplementation(async ({ buffer, mimeType }) => { const dosyaYolu = `private-plan-${++counter}`; storage.set(dosyaYolu, buffer); return { provider: 'local', dosyaYolu, mimeType }; });
  jest.spyOn(depo, 'oku').mockImplementation(async (ref) => { if (!storage.has(ref.dosyaYolu)) throw Object.assign(new Error('Yok'), { status: 404 }); return storage.get(ref.dosyaYolu); });
  jest.spyOn(depo, 'sil').mockImplementation(async (ref) => { storage.delete(ref.dosyaYolu); });
});
afterEach(() => jest.restoreAllMocks());

test('personel CRUD, salt-okunur yetki ve iki belge modeli kapsamı korunur', async () => {
  await request(app).get(staffUrl()).expect(401); await ekle(staffUrl(), {}, undefined, readonly).expect(403);
  const a = (await ekle().expect(201)).body.data;
  expect(a).toMatchObject({ ...veri, kullanimTarihi: '2026-11-30T00:00:00.000Z', girenAdi: 'Özel Personel', evraklar: [expect.objectContaining({ dosyaAdi: 'plan.pdf' })] });
  expect(JSON.stringify(a)).not.toMatch(/private-plan|depo|istekId|istekOzeti|olusturanKullanici/);
  await ekle(staffUrl('YeniTesvik'), { bankaAdi: 'İkinci Banka', krediTuru: 'finansalKiralama', krediKaynagi: 'dis', dovizCinsi: 'USD' }).expect(201);
  const l = await request(app).get(staffUrl()).auth(readonly, { type: 'bearer' }).expect('Cache-Control', 'private, no-store').expect(200);
  expect(l.body.data.kalemler).toHaveLength(1); expect(l.body.data.dovizler).toEqual(expect.arrayContaining([{ kod: 'TRY', aciklama: 'Türk Lirası' }]));
  expect((await request(app).get(staffUrl('YeniTesvik')).auth(editor, { type: 'bearer' })).body.data.kalemler[0].bankaAdi).toBe('İkinci Banka');
  await request(app).patch(`${staffUrl('YeniTesvik')}/${a._id}`).auth(editor, { type: 'bearer' }).send({ bankaAdi: 'YANLIŞ' }).expect(404);
  await request(app).delete(`${staffUrl('Tesvik', farkliBelge)}/${a._id}`).auth(editor, { type: 'bearer' }).expect(404);
  await request(app).get(staffUrl('constructor')).auth(editor, { type: 'bearer' }).expect(400);
});

test('tam tarih, para, seçenek ve ISO döviz doğrulanır; sahte metadata gerekli planın yerini tutmaz', async () => {
  for (const patch of [{ krediTuru: 'x' }, { krediKaynagi: 'x' }, { bankaAdi: '' }, { bankaAdi: 'a'.repeat(201) }, { kullanimTarihi: '2026-02-30' }, { kullanimTarihi: '0000-01-01' }, { kullanimMiktari: true }, { kullanimMiktari: 0 }, { kullanimMiktari: 1.001 }, { kullanimMiktari: 'Infinity' }, { dovizCinsi: 'ZZZ' }]) await ekle(staffUrl(), patch).expect(400);
  await request(app).post(staffUrl()).auth(editor, { type: 'bearer' }).send({ ...veri, istekId: 'required-plan-fixture', evraklar: [{ dosyaAdi: 'fake.pdf' }] }).expect(400).expect(/İtfa planı/);
  expect(await FinansmanKalemi.countDocuments()).toBe(0); expect(depo.kaydet).not.toHaveBeenCalled();
  await ekle(staffUrl(), { kullanimTarihi: '2028-12-01', dovizCinsi: 'eur' }).expect(201);
});

test('PDF/XLS/XLSX gerçek baytları saklanır; yanlış imza/tür, boyut ve fazla dosya reddedilir', async () => {
  const a = (await ekle(staffUrl(), {}, planlar).expect(201)).body.data;
  expect(a.evraklar.map((e) => e.dosyaAdi)).toEqual(['plan.pdf', 'eski.xls', 'yeni.xlsx']);
  for (const file of [{ bytes: pdf, name: 'fake.xlsx', mime: planlar[2].mime }, { bytes: Buffer.from('fake'), name: 'fake.xls', mime: planlar[1].mime }, { bytes: pdf, name: 'file.pdf', mime: 'text/html' }, { bytes: Buffer.alloc(10 * 1024 * 1024 + 1), name: 'large.pdf', mime: 'application/pdf' }]) await ekle(staffUrl(), {}, [file]).expect(400);
  await ekle(staffUrl(), {}, Array.from({ length: 7 }, () => planlar[0])).expect(400); expect(await FinansmanKalemi.countDocuments()).toBe(1);
  for (let i = 0; i < 3; i++) {
    const r = await request(app).get(`${staffUrl()}/${a._id}/evrak/${a.evraklar[i]._id}`).auth(readonly, { type: 'bearer' }).buffer(true).parse((res, done) => { const chunks = []; res.on('data', (chunk) => chunks.push(chunk)); res.on('end', () => done(null, Buffer.concat(chunks))); }).expect(200).expect('Content-Disposition', /attachment/).expect('X-Content-Type-Options', 'nosniff').expect('Cache-Control', 'private, no-store');
    expect(r.body).toEqual(planlar[i].bytes);
  }
});

test('istek tekrarları çift kayıt/dosya oluşturmaz; kısmi düzenleme önceki alanları ve planı korur', async () => {
  const girdi = { istekId: 'finance-idempotent-fixture' }; const a = (await ekle(staffUrl(), girdi).expect(201)).body.data;
  expect((await ekle(staffUrl(), girdi).expect(201)).body.data._id).toBe(a._id); expect(storage.size).toBe(1);
  await ekle(staffUrl(), { ...girdi, kullanimMiktari: 55 }).expect(409);
  const g = await request(app).patch(`${staffUrl()}/${a._id}`).auth(editor, { type: 'bearer' }).send({ kullanimMiktari: 2500.5 }).expect(200);
  expect(g.body.data).toMatchObject({ bankaAdi: veri.bankaAdi, kullanimMiktari: 2500.5, krediTuru: 'kredi', evraklar: a.evraklar });
  const upload = () => request(app).patch(`${staffUrl()}/${a._id}`).auth(editor, { type: 'bearer' }).field('veri', JSON.stringify({ bankaAdi: 'Yeni Banka', istekId: 'finance-update-files' })).attach('itfaPlani', pdf, 'ikinci.pdf');
  expect((await upload().expect(200)).body.data.evraklar).toHaveLength(2); expect((await upload().expect(200)).body.data.evraklar).toHaveLength(2); expect(storage.size).toBe(2);
});

test('firma personel kayıtlarını da düzenler/siler, yabancı belgeye erişemez; finansman gerçekleşmeye eklenmez', async () => {
  const a = (await ekle().expect(201)).body.data;
  const f = (await ekle(firmaUrl(token), { giren: 'Firma Yetkilisi', kaynak: 'personel', tesvikModel: 'YeniTesvik', tesvikId: farkliBelge, olusturanKullanici: staffId }, undefined, null).expect(200)).body.data;
  expect(f).toMatchObject({ kaynak: 'firma', girenAdi: 'Firma Yetkilisi', duzenlenebilir: true, silinebilir: true });
  const l = await request(app).get(firmaUrl(token)).expect(200); expect(l.body.data.kalemler).toHaveLength(2); expect(l.body.data.kalemler[0]).toMatchObject({ kaynak: 'personel', girenAdi: '', duzenlenebilir: true });
  expect(l.text).not.toMatch(/Özel Personel|tesvikId|tesvikModel|olusturanKullanici|sonGuncelleyen|sonFirmaDuzenlemesi|private-plan|istekId|istekOzeti|depo/);
  await request(app).patch(`${firmaUrl(token)}/${a._id}`).send({ krediKaynagi: 'dis', giren: '' }).expect(200);
  await request(app).delete(`${firmaUrl(yeniToken)}/${a._id}`).expect(404); expect((await request(app).get(firmaUrl(yeniToken))).body.data.kalemler).toEqual([]);
  expect((await portal.firmaGerceklesmesi(token)).toplam).toBe(0);
  await request(app).delete(`${firmaUrl(token)}/${a._id}`).expect(200); await request(app).delete(`${firmaUrl(token)}/${a._id}`).expect(200);
  expect((await request(app).get(firmaUrl(token))).body.data.kalemler.map((k) => k._id)).toEqual([f._id]);
});

test('indirme belge/model/token kapsamında kalır; yenilenen ve süresi dolan linkler reddedilir', async () => {
  const a = (await ekle().expect(201)).body.data, e = a.evraklar[0];
  await request(app).get(`${firmaUrl(token)}/${a._id}/evrak/${e._id}`).expect(200);
  await request(app).get(`${firmaUrl(yeniToken)}/${a._id}/evrak/${e._id}`).expect(404);
  await request(app).get(`${staffUrl('YeniTesvik')}/${a._id}/evrak/${e._id}`).auth(editor, { type: 'bearer' }).expect(404);
  const next = (await portal.linkUret('Tesvik', belgeId, { yenile: true })).link.split('/belge/')[1];
  await request(app).get(`${firmaUrl(token)}/${a._id}/evrak/${e._id}`).expect(404); await request(app).get(`${firmaUrl(next)}/${a._id}/evrak/${e._id}`).expect(200);
  await Tesvik.updateOne({ _id: belgeId }, { $set: { 'musteriPortal.bitisTarihi': new Date('2001-01-01') } });
  await request(app).get(firmaUrl(next)).expect(404); await ekle(firmaUrl(next), { giren: 'Test' }, undefined, null).expect(404);
});

test('yükleme/DB hatasında yarım kayıt kalmaz; kaybolmuş yazım yanıtından sonra dosyalar korunur', async () => {
  depo.kaydet.mockRejectedValueOnce(new Error('depo kapalı')); await ekle().expect(500); expect(await FinansmanKalemi.countDocuments()).toBe(0); expect(storage.size).toBe(0);
  depo.kaydet.mockImplementationOnce(async ({ buffer }) => { storage.set('partial', buffer); return { provider: 'local', dosyaYolu: 'partial' }; }).mockRejectedValueOnce(new Error('ikinci dosya'));
  await ekle(staffUrl(), {}, [planlar[0], planlar[0]]).expect(500); expect(storage.size).toBe(0);
  jest.spyOn(FinansmanKalemi, 'create').mockRejectedValueOnce(new Error('DB kapalı')); await ekle().expect(500); expect(storage.size).toBe(0); FinansmanKalemi.create.mockRestore();
  const create = FinansmanKalemi.create.bind(FinansmanKalemi); jest.spyOn(FinansmanKalemi, 'create').mockImplementationOnce(async (...args) => { await create(...args); throw new Error('yanıt kayboldu'); });
  expect((await ekle().expect(201)).body.data.evraklar).toHaveLength(1); expect(storage.size).toBe(1);
});

test('firma bağlantısı yükleme esnasında kapanırsa kayıt yazılmaz; geçersiz token dosya depolamaz', async () => {
  const save = depo.kaydet.getMockImplementation(); depo.kaydet.mockImplementationOnce(async (girdi) => { const file = await save(girdi); await portal.linkKapat('Tesvik', belgeId); return file; });
  await ekle(firmaUrl(token), { giren: 'Firma Yetkilisi' }, undefined, null).expect(404); expect(await FinansmanKalemi.countDocuments()).toBe(0); expect(storage.size).toBe(0);
  depo.kaydet.mockClear(); await ekle(firmaUrl('gecersiz-token'), { giren: 'Firma' }, undefined, null).expect(404); expect(depo.kaydet).not.toHaveBeenCalled();
});

test('silinen kayıt istek tekrarıyla dirilmez; fiziksel silme hatası tekrar DELETE ile temizlenir', async () => {
  const govde = { istekId: 'finance-deleted-request' }; const a = (await ekle(staffUrl(), govde).expect(201)).body.data;
  depo.sil.mockRejectedValueOnce(new Error('geçici silme hatası')); await request(app).delete(`${staffUrl()}/${a._id}`).auth(editor, { type: 'bearer' }).expect(200); expect(storage.size).toBe(1);
  await ekle(staffUrl(), govde).expect(409); expect(await FinansmanKalemi.countDocuments()).toBe(1);
  await request(app).delete(`${staffUrl()}/${a._id}`).auth(editor, { type: 'bearer' }).expect(200); expect(storage.size).toBe(0);
  await request(app).get(`${firmaUrl(token)}/${a._id}/evrak/${a.evraklar[0]._id}`).expect(404);
});

test('ortak depo Excel uzantılarıyla gerçek yerel saklama/okuma/silme döngüsünü destekler', async () => {
  jest.restoreAllMocks();
  for (const [buffer, mimeType, ext] of [[xls, planlar[1].mime, '.xls'], [xlsx, planlar[2].mime, '.xlsx']]) {
    const ref = await depo.kaydet({ buffer, mimeType }); try { expect(ref.dosyaYolu.endsWith(ext)).toBe(true); expect(await depo.oku(ref)).toEqual(buffer); } finally { await depo.sil(ref); }
  }
  await expect(depo.kaydet({ buffer: pdf, mimeType: 'text/html' })).rejects.toMatchObject({ status: 400 });
});


test('eşzamanlı create tekrarları ve yanıtı kaybolan plan güncellemesi çift dosya bırakmaz', async () => {
  const girdi = { istekId: 'finance-parallel-create' };
  const [a, b] = await Promise.all([ekle(staffUrl(), girdi).expect(201), ekle(staffUrl(), girdi).expect(201)]);
  expect(a.body.data._id).toBe(b.body.data._id); expect(await FinansmanKalemi.countDocuments()).toBe(1); expect(storage.size).toBe(1);
  const update = FinansmanKalemi.findOneAndUpdate.bind(FinansmanKalemi);
  jest.spyOn(FinansmanKalemi, 'findOneAndUpdate').mockImplementationOnce((...args) => ({ select: async (...secim) => {
    await update(...args).select(...secim); throw new Error('güncelleme yanıtı kayboldu');
  } }));
  const patch = () => request(app).patch(`${staffUrl()}/${a.body.data._id}`).auth(editor, { type: 'bearer' })
    .field('veri', JSON.stringify({ bankaAdi: 'Yanıtı Korunan Banka', istekId: 'finance-lost-update' })).attach('itfaPlani', pdf, 'sonraki.pdf');
  expect((await patch().expect(200)).body.data.evraklar).toHaveLength(2);
  expect((await patch().expect(200)).body.data.evraklar).toHaveLength(2); expect(storage.size).toBe(2);
});
