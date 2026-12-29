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
const veri = { krediTuru: 'kredi', bankaAdi: 'Test Bankası', kullanimTarihi: '2026-11-30', kullanimMiktariTl: 12500.25, dovizCinsi: null, dovizTutari: null, krediKaynagi: 'ic' };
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
  await ekle(staffUrl('YeniTesvik'), { bankaAdi: 'İkinci Banka', krediTuru: 'finansalKiralama', krediKaynagi: 'dis', dovizCinsi: 'USD', dovizTutari: 400 }).expect(201);
  const l = await request(app).get(staffUrl()).auth(readonly, { type: 'bearer' }).expect('Cache-Control', 'private, no-store').expect(200);
  expect(l.body.data.kalemler).toHaveLength(1); expect(l.body.data.dovizler).toEqual(expect.arrayContaining([{ kod: 'USD', aciklama: 'ABD Doları' }]));
  expect((await request(app).get(staffUrl('YeniTesvik')).auth(editor, { type: 'bearer' })).body.data.kalemler[0].bankaAdi).toBe('İkinci Banka');
  await request(app).patch(`${staffUrl('YeniTesvik')}/${a._id}`).auth(editor, { type: 'bearer' }).send({ bankaAdi: 'YANLIŞ' }).expect(404);
  await request(app).delete(`${staffUrl('Tesvik', farkliBelge)}/${a._id}`).auth(editor, { type: 'bearer' }).expect(404);
  await request(app).get(staffUrl('constructor')).auth(editor, { type: 'bearer' }).expect(400);
});

test('tam tarih, para, seçenek ve ISO döviz doğrulanır; sahte metadata gerekli planın yerini tutmaz', async () => {
  for (const patch of [{ krediTuru: 'x' }, { krediKaynagi: 'x' }, { bankaAdi: '' }, { bankaAdi: 'a'.repeat(201) }, { kullanimTarihi: '2026-02-30' }, { kullanimTarihi: '0000-01-01' }, { kullanimMiktariTl: true }, { kullanimMiktariTl: 0 }, { kullanimMiktariTl: 1.001 }, { kullanimMiktariTl: 'Infinity' }, { dovizCinsi: 'ZZZ' }]) await ekle(staffUrl(), patch).expect(400);
  await request(app).post(staffUrl()).auth(editor, { type: 'bearer' }).send({ ...veri, istekId: 'required-plan-fixture', evraklar: [{ dosyaAdi: 'fake.pdf' }] }).expect(400).expect(/İtfa planı/);
  expect(await FinansmanKalemi.countDocuments()).toBe(0); expect(depo.kaydet).not.toHaveBeenCalled();
  await ekle(staffUrl(), { kullanimTarihi: '2028-12-01', dovizCinsi: 'eur', dovizTutari: 100 }).expect(201);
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

test('firma itfa planı olarak ZIP ve RAR yükleyebilir, yanlış arşiv imzası reddedilir', async () => {
  const arsiv = new AdmZip();
  arsiv.addFile('plan.pdf', pdf);
  const ekler = [
    { bytes: arsiv.toBuffer(), name: 'plan.ZIP', mime: 'application/x-zip' },
    { bytes: Buffer.from('526172211a070100', 'hex'), name: 'plan.rar', mime: 'application/rar' }
  ];
  const url = firmaUrl(token);
  const { body } = await ekle(url, { giren: 'Firma' }, ekler, null).expect(200);
  expect(body.data.evraklar.map(e => e.mimeType)).toEqual(['application/zip', 'application/vnd.rar']);
  const ek = body.data.evraklar[1];
  await request(app).get(`${url}/${body.data._id}/evrak/${ek._id}`).expect(200)
    .expect('Content-Type', 'application/vnd.rar').expect('Content-Disposition', /attachment/);
  await ekle(url, { giren: 'Firma' }, [{ ...ekler[0], bytes: pdf }], null).expect(400);
  expect(storage.size).toBe(2);
});

test('istek tekrarları çift kayıt/dosya oluşturmaz; kısmi düzenleme önceki alanları ve planı korur', async () => {
  const girdi = { istekId: 'finance-idempotent-fixture' }; const a = (await ekle(staffUrl(), girdi).expect(201)).body.data;
  expect((await ekle(staffUrl(), girdi).expect(201)).body.data._id).toBe(a._id); expect(storage.size).toBe(1);
  await ekle(staffUrl(), { ...girdi, kullanimMiktariTl: 55 }).expect(409);
  const g = await request(app).patch(`${staffUrl()}/${a._id}`).auth(editor, { type: 'bearer' }).send({ kullanimMiktariTl: 2500.5 }).expect(200);
  expect(g.body.data).toMatchObject({ bankaAdi: veri.bankaAdi, kullanimMiktariTl: 2500.5, krediTuru: 'kredi', evraklar: a.evraklar });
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

test('TL her yeni kayıtta zorunludur; dövizsiz personel ve firma kaydı yapılabilir', async () => {
  for (const value of [undefined, null, '', 0, -1, 1.001, true, 'Infinity']) {
    await ekle(staffUrl(), { kullanimMiktariTl: value }).expect(400).expect(/Kullanım Miktarı TL/);
  }
  expect(await FinansmanKalemi.countDocuments()).toBe(0); expect(depo.kaydet).not.toHaveBeenCalled();
  for (const [url, actor, ekstra] of [[staffUrl(), editor, {}], [firmaUrl(yeniToken), null, { giren: 'Firma Yetkilisi' }]]) {
    const r = await ekle(url, { ...ekstra, kullanimMiktariTl: 52500.75, dovizCinsi: '', dovizTutari: null }, undefined, actor).expect(actor ? 201 : 200);
    expect(r.body.data).toMatchObject({ kullanimMiktariTl: 52500.75, dovizCinsi: null, dovizTutari: null, tlEksik: false });
    expect(r.body.data).not.toHaveProperty('kullanimMiktari');
  }
  expect((await ekle(staffUrl(), { dovizCinsi: 'TRY', dovizTutari: 123 }).expect(201)).body.data).toMatchObject({ dovizCinsi: null, dovizTutari: null });
  const metadata = await request(app).get(staffUrl()).auth(editor, { type: 'bearer' }).expect(200);
  expect(metadata.body.data.dovizler.some(({ kod }) => kod === 'TRY')).toBe(false);
});

test('ayrı döviz tutarı seçilen cinste zorunludur; TL ve döviz bağımsız düzenlenir ve seçim kaldırılınca temizlenir', async () => {
  for (const value of [undefined, null, '', 0, -2, 1.001, true, 'NaN']) {
    await ekle(staffUrl(), { dovizCinsi: 'EUR', dovizTutari: value }).expect(400).expect(/Döviz Tutarı/);
  }
  const a = (await ekle(staffUrl(), { kullanimMiktariTl: 350000.25, dovizCinsi: 'EUR', dovizTutari: 10000.5 }).expect(201)).body.data;
  const edit = (body) => request(app).patch(`${staffUrl()}/${a._id}`).auth(editor, { type: 'bearer' }).send(body);
  expect((await edit({ bankaAdi: 'Yeni Ad' }).expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 350000.25, dovizCinsi: 'EUR', dovizTutari: 10000.5 });
  expect((await edit({ kullanimMiktariTl: 400000 }).expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 400000, dovizTutari: 10000.5 });
  expect((await edit({ dovizTutari: 11000.75 }).expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 400000, dovizTutari: 11000.75 });
  await edit({ dovizCinsi: 'USD' }).expect(400).expect(/Döviz Tutarı/); await edit({ dovizCinsi: 'USD', dovizTutari: 0 }).expect(400);
  expect((await edit({ dovizCinsi: 'USD', dovizTutari: 12000 }).expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 400000, dovizCinsi: 'USD', dovizTutari: 12000 });
  expect((await edit({ dovizCinsi: '', dovizTutari: 12000 }).expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 400000, dovizCinsi: null, dovizTutari: null });
  await edit({ dovizCinsi: 'EUR' }).expect(400);
  expect(await FinansmanKalemi.findById(a._id).lean()).toMatchObject({ kullanimMiktariTl: 400000, dovizCinsi: null, dovizTutari: null });
});

async function eskiKayitlar() {
  const evrak = { _id: new mongoose.Types.ObjectId(), dosyaAdi: 'eski-plan.pdf', mimeType: 'application/pdf', fileSize: pdf.length, depo: { provider: 'local', dosyaYolu: 'legacy-plan' } };
  storage.set('legacy-plan', pdf);
  const ortak = { tesvikModel: 'Tesvik', tesvikId: belgeId, krediTuru: 'kredi', bankaAdi: 'Eski Banka', kullanimTarihi: new Date('2026-11-29'), krediKaynagi: 'ic', kaynak: 'personel', evraklar: [evrak], __v: 0 };
  const tlId = new mongoose.Types.ObjectId(), fxId = new mongoose.Types.ObjectId();
  await FinansmanKalemi.collection.insertMany([{ ...ortak, _id: tlId, kullanimMiktari: 4300.25, dovizCinsi: 'TRY' }, { ...ortak, _id: fxId, kullanimMiktari: 1000.5, dovizCinsi: 'EUR' }]);
  return { tlId, fxId, evrak };
}

test('eski TRY TL olarak okunur; eski dövize TL karşılığı uydurulmaz ve veritabanı okuma sırasında değişmez', async () => {
  const { tlId, fxId } = await eskiKayitlar();
  for (const url of [staffUrl(), firmaUrl(token)]) {
    let r = request(app).get(url); if (url === staffUrl()) r = r.auth(editor, { type: 'bearer' });
    const { body: { data } } = await r.expect(200);
    expect(data.kalemler.find(({ _id }) => _id === String(tlId))).toMatchObject({ kullanimMiktariTl: 4300.25, dovizCinsi: null, dovizTutari: null, tlEksik: false });
    expect(data.kalemler.find(({ _id }) => _id === String(fxId))).toMatchObject({ kullanimMiktariTl: null, dovizCinsi: 'EUR', dovizTutari: 1000.5, tlEksik: true });
    expect(data.kalemler.every((k) => !Object.hasOwn(k, 'kullanimMiktari'))).toBe(true);
  }
  const doc = await FinansmanKalemi.collection.findOne({ _id: fxId }); expect(doc.kullanimMiktari).toBe(1000.5); expect(doc).not.toHaveProperty('kullanimMiktariTl');
});

test('eski döviz kaydı TL olmadan düzenlenmez; tamamlanınca döviz ve plan korunur, temizlenen döviz tekrar dirilmez', async () => {
  const { fxId, evrak } = await eskiKayitlar(); const url = `${firmaUrl(token)}/${fxId}`;
  await request(app).patch(url).send({ bankaAdi: 'Yeni Banka' }).expect(400).expect(/Kullanım Miktarı TL/);
  const repaired = await request(app).patch(url).send({ kullanimMiktariTl: 75000.25, bankaAdi: 'Yeni Banka' }).expect(200);
  expect(repaired.body.data).toMatchObject({ kullanimMiktariTl: 75000.25, dovizCinsi: 'EUR', dovizTutari: 1000.5, tlEksik: false, evraklar: [expect.objectContaining({ _id: String(evrak._id), dosyaAdi: evrak.dosyaAdi })] });
  expect((await request(app).patch(url).send({ dovizCinsi: null }).expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 75000.25, dovizCinsi: null, dovizTutari: null, tlEksik: false });
  const list = await request(app).get(firmaUrl(token)).expect(200);
  expect(list.body.data.kalemler.find(({ _id }) => _id === String(fxId))).toMatchObject({ kullanimMiktariTl: 75000.25, dovizCinsi: null, dovizTutari: null });
  const doc = await FinansmanKalemi.collection.findOne({ _id: fxId }); expect(doc.kullanimMiktari).toBe(1000.5); expect(doc.dovizTutari).toBeNull();
});

test('eski TRY kısmi düzenlemede kanonik TL olur; eski istemci belirsiz tutarı yazamaz', async () => {
  const { tlId } = await eskiKayitlar(); const url = `${staffUrl()}/${tlId}`;
  expect((await request(app).patch(url).auth(editor, { type: 'bearer' }).send({ bankaAdi: 'TL Bankası' }).expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 4300.25, dovizCinsi: null, dovizTutari: null });
  await request(app).patch(url).auth(editor, { type: 'bearer' }).send({ kullanimMiktari: 99 }).expect(400).expect(/Sayfayı yenileyip/);
  await ekle(staffUrl(), { kullanimMiktari: 99 }).expect(400).expect(/Sayfayı yenileyip/);
  expect((await FinansmanKalemi.findById(tlId)).kullanimMiktariTl).toBe(4300.25);
});

test('TL ve döviz değişiklikleri kayıt tekrar kimliğinde doğrulanır; tekrarlanan plan eklemesi dosya çoğaltmaz', async () => {
  const girdi = { istekId: 'finance-two-amounts-request', kullanimMiktariTl: 35000, dovizCinsi: 'USD', dovizTutari: 1000 };
  const a = (await ekle(staffUrl(), girdi).expect(201)).body.data; expect((await ekle(staffUrl(), girdi).expect(201)).body.data._id).toBe(a._id);
  await ekle(staffUrl(), { ...girdi, kullanimMiktariTl: 35001 }).expect(409); await ekle(staffUrl(), { ...girdi, dovizTutari: 1001 }).expect(409);
  const patch = () => request(app).patch(`${staffUrl()}/${a._id}`).auth(editor, { type: 'bearer' }).field('veri', JSON.stringify({ kullanimMiktariTl: 36000, dovizTutari: 1100, istekId: 'finance-two-amounts-update' })).attach('itfaPlani', pdf, 'ek-plan.pdf');
  expect((await patch().expect(200)).body.data).toMatchObject({ kullanimMiktariTl: 36000, dovizTutari: 1100 });
  expect((await patch().expect(200)).body.data.evraklar).toHaveLength(2); expect(storage.size).toBe(2);
});
