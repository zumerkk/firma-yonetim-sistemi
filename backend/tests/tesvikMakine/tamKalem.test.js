const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { randomUUID } = require('node:crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const User = require('../../models/User');
const MachineProcess = require('../../models/MachineProcess');
const HarcamaKalemi = require('../../models/HarcamaKalemi');
const mps = require('../../services/tesvikMakine/machineProcessService');
const harcama = require('../../services/tesvikMakine/harcamaService');
const portal = require('../../services/musteriPortal/portalService');
const depo = require('../../services/tesvikMakine/faturaEvrakDeposu');

jest.setTimeout(60000);
const app = express();
app.use(express.json());
app.use('/api/tesvik-makine', require('../../routes/tesvikMakine'));
app.use('/api/musteri-belge', require('../../routes/musteriPortal'));
const belgeId = new mongoose.Types.ObjectId();
const baskaId = new mongoose.Types.ObjectId();
const staffId = new mongoose.Types.ObjectId();
const personel = { _id: staffId, adSoyad: 'Test Personel' };
const veri = { tarih: '2025-11-01', no: 'FT-1', icerik: 'Harcama', tutar: 125, adet: 1, giren: 'Firma Yetkilisi', tutarParaBirimi: 'TRY', istekId: 'tam-kalem-istek-1' };
const pdf = Buffer.from('%PDF-1.4\nTest\n%%EOF');
const xml = Buffer.from('<?xml version="1.0"?><Invoice/>');
const dosyaAlanlari = (ithal) => ithal ? ['beyannamePdf', 'yurtdisiFaturaPdf', 'yevmiyePdf'] : ['faturaPdf', 'faturaXml', 'yevmiyePdf'];
let mongo;
let sunucu;
let staffToken;
let tokenler;
let kaydet;
let temizle;

beforeAll(async () => {
  process.env.JWT_SECRET = 'tam-kalem-yalniz-test';
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } });
  await mongoose.connect(mongo.getUri());
  await User.collection.insertOne({ _id: staffId, adSoyad: personel.adSoyad, rol: 'kullanici', aktif: true });
  staffToken = jwt.sign({ id: String(staffId) }, process.env.JWT_SECRET);
  await new Promise((resolve) => { sunucu = app.listen(0, resolve); });
});
afterAll(async () => {
  if (sunucu) await new Promise((resolve) => sunucu.close(resolve));
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});
beforeEach(async () => {
  await Promise.all([Tesvik.deleteMany({}), YeniTesvik.deleteMany({}), MachineProcess.deleteMany({}), HarcamaKalemi.deleteMany({})]);
  const lists = { yerli: [{ rowId: 'Y1', adiVeOzelligi: 'Pres' }], ithal: [{ rowId: 'I1', adiVeOzelligi: 'İthal Pres', gumrukDovizKodu: 'EUR' }] };
  await Promise.all([Tesvik, YeniTesvik].map((Model) => Model.collection.insertOne({ _id: belgeId, makineListeleri: lists })));
  await Tesvik.collection.insertOne({ _id: baskaId, makineListeleri: lists });
  tokenler = {};
  for (const model of ['Tesvik', 'YeniTesvik']) {
    const { link } = await portal.linkUret(model, belgeId, { baslangicTarihi: '2000-01-01', bitisTarihi: '2099-12-31' });
    tokenler[model] = link.split('/belge/')[1];
  }
  kaydet = jest.spyOn(depo, 'kaydet').mockImplementation(async ({ mimeType }) => ({ provider: 'local', dosyaYolu: `${randomUUID()}.${mimeType === 'application/xml' ? 'xml' : 'pdf'}` }));
  temizle = jest.spyOn(depo, 'sil').mockResolvedValue();
});
afterEach(() => jest.restoreAllMocks());

const publicYol = (model = 'Tesvik') => `/api/musteri-belge/${tokenler[model]}`;
const staffYol = (model = 'Tesvik') => `/api/tesvik-makine/certificates/${model}/${belgeId}/harcamalar`;
const giris = (method, yol, data, { ithal = false, alanlar = dosyaAlanlari(ithal), staff = false } = {}) => {
  const req = request(sunucu)[method](yol);
  if (staff) req.auth(staffToken, { type: 'bearer' });
  req.field('veri', JSON.stringify(data));
  for (const alan of alanlar) req.attach(alan, alan === 'faturaXml' ? xml : pdf, { filename: `${alan}.${alan === 'faturaXml' ? 'xml' : 'pdf'}`, contentType: alan === 'faturaXml' ? 'application/xml' : 'application/pdf' });
  return req;
};

test.each(['Tesvik', 'YeniTesvik'])('%s: beş giriş türü evraklarıyla atomik kaydolur, müşteri siler ve silme tekrarı güvenlidir', async (model) => {
  for (const [kategori, altKategori] of [['diger', 'montaj'], ['bina', 'anaBina'], ['arazi', 'arazi']]) {
    for (const staff of [false, true]) {
      const yol = staff ? staffYol(model) : `${publicYol(model)}/harcamalar`;
      const kayit = await giris('post', yol, { ...veri, kategori, altKategori, istekId: `${kategori}-${staff}-istek` }, { staff }).expect(staff ? 201 : 200);
      const id = kayit.body.data._id;
      expect(kayit.body.data.evraklar).toHaveLength(3);
      const sonuc = await request(sunucu).delete(`${publicYol(model)}/harcamalar/${id}`).expect(200);
      expect(sonuc.body.data._id).toBe(id);
      await request(sunucu).delete(`${publicYol(model)}/harcamalar/${id}`).expect(200);
      expect((await request(sunucu).get(`${publicYol(model)}/harcamalar`).expect(200)).body.data.kalemler).toHaveLength(0);
    }
  }
  for (const listType of ['local', 'import']) {
    const rowId = listType === 'local' ? 'Y1' : 'I1';
    for (const staff of [false, true]) {
      const proc = await mps.ensureProcess({ tesvikModel: model, tesvikId: belgeId, rowId, listType });
      const yol = staff ? `/api/tesvik-makine/process/${proc.id}/fatura-kalemleri` : `${publicYol(model)}/fatura-kalemi`;
      const kayit = await giris('post', yol, { ...veri, rowId, listType, istekId: `${listType}-${staff}-istek` }, { staff, ithal: listType === 'import' }).expect(200);
      const id = kayit.body.data.yeniKalemId;
      const sil = () => request(sunucu).delete(`${publicYol(model)}/fatura-kalemi/${id}`).send({ rowId, listType });
      expect((await sil().expect(200)).body.data.kalemler).toHaveLength(0);
      expect((await sil().expect(200)).body.data.kalemler).toHaveLength(0);
    }
  }
  expect((await request(sunucu).get(`${publicYol(model)}/gerceklesme`).expect(200)).body.data.toplam).toBe(0);
  expect(temizle).toHaveBeenCalledTimes(30);
});

test('eksik türler açık adlarıyla bildirilir ve hiçbir eksik kayıt tutarlara eklenmez', async () => {
  const yerli = await giris('post', `${publicYol()}/fatura-kalemi`, { ...veri, rowId: 'Y1', listType: 'local' }, { alanlar: ['faturaPdf'] }).expect(400);
  expect(yerli.body.eksikEvraklar.map((e) => e.etiket)).toEqual(['Fatura XML', 'Yevmiye Kaydı PDF']);
  const ithal = await giris('post', `${publicYol()}/fatura-kalemi`, { ...veri, rowId: 'I1', listType: 'import' }, { alanlar: [] }).expect(400);
  expect(ithal.body.message).toMatch(/Beyanname PDF.*Yurt Dışı Fatura PDF.*Yevmiye Kaydı PDF/);
  const gider = await giris('post', `${publicYol()}/harcamalar`, { ...veri, kategori: 'bina', altKategori: 'anaBina' }, { alanlar: [] }).expect(400);
  expect(gider.body.message).toMatch(/Fatura PDF.*Fatura XML.*Yevmiye Kaydı PDF/);
  expect(await HarcamaKalemi.countDocuments()).toBe(0);
  expect((await MachineProcess.find()).every((p) => p.faturalar.length === 0)).toBe(true);
  expect(kaydet).not.toHaveBeenCalled();
});

test('depo hatası yeni kayıt oluşturmaz, kısmi yüklemeyi temizler ve mevcut kalemi değiştirmez', async () => {
  kaydet.mockRejectedValueOnce(new Error('Depo kapalı'));
  await giris('post', `${publicYol()}/harcamalar`, { ...veri, kategori: 'bina', altKategori: 'anaBina' }).expect(500);
  expect(await HarcamaKalemi.countDocuments()).toBe(0);
  kaydet.mockImplementationOnce(async () => ({ provider: 'local', dosyaYolu: 'ilk.pdf' })).mockRejectedValueOnce(new Error('İkinci yükleme başarısız'));
  await giris('post', `${publicYol()}/fatura-kalemi`, { ...veri, rowId: 'Y1', listType: 'local' }).expect(500);
  expect(temizle).toHaveBeenCalledWith({ provider: 'local', dosyaYolu: 'ilk.pdf' });
  expect((await MachineProcess.findOne()).faturalar).toHaveLength(0);
});

test('eski eksik kayıttaki eksik türler aynı düzeltmede tamamlanır, tam kayıt yeniden dosya istemez', async () => {
  const gider = await harcama.ekle({ tesvikModel: 'Tesvik', tesvikId: belgeId }, { ...veri, kategori: 'diger', altKategori: 'montaj' }, personel);
  await request(sunucu).patch(`${publicYol()}/harcamalar/${gider.id}`).send({ tutar: 250 }).expect(400);
  await giris('patch', `${publicYol()}/harcamalar/${gider.id}`, { tutar: 250, istekId: 'tamamlama-istek-1' }).expect(200);
  const sonra = await request(sunucu).patch(`${publicYol()}/harcamalar/${gider.id}`).send({ tutar: 300 }).expect(200);
  expect(sonra.body.data).toMatchObject({ tutar: 300, kaynak: 'personel', girenAdi: '' });
  expect(sonra.body.data.evraklar).toHaveLength(3);
  const proc = await mps.ensureProcess({ tesvikModel: 'Tesvik', tesvikId: belgeId, rowId: 'I1', listType: 'import' });
  await mps.faturaKalemiEkle(proc, { ...veri, tutarParaBirimi: 'TRY' }, { user: personel });
  const id = proc.faturalar[0].id;
  kaydet.mockRejectedValueOnce(new Error('Yükleme başarısız'));
  await giris('patch', `${publicYol()}/fatura-kalemi/${id}`, { rowId: 'I1', tutar: 500 }, { ithal: true }).expect(500);
  expect((await MachineProcess.findById(proc.id)).faturalar[0].tutar).toBe(125);
  await giris('patch', `${publicYol()}/fatura-kalemi/${id}`, { rowId: 'I1', tutar: 500, istekId: 'ithal-tamam-1' }, { ithal: true }).expect(200);
  await request(sunucu).patch(`${publicYol()}/fatura-kalemi/${id}`).send({ rowId: 'I1', yevmiyeNo: '0004' }).expect(200);
});

test('aynı kayıt isteği tekrarında dosyalar çoğalmaz, farklı dosyayla aynı kimlik reddedilir', async () => {
  const data = { ...veri, rowId: 'Y1', listType: 'local' };
  const ilk = await giris('post', `${publicYol()}/fatura-kalemi`, data).expect(200);
  const tekrar = await giris('post', `${publicYol()}/fatura-kalemi`, data).expect(200);
  expect(tekrar.body.data.yeniKalemId).toBe(ilk.body.data.yeniKalemId);
  expect(tekrar.body.data.kalemler).toHaveLength(1);
  expect(tekrar.body.data.kalemler[0].evraklar).toHaveLength(3);
  await giris('post', `${publicYol()}/fatura-kalemi`, { ...data, tutar: 999 }).expect(409);
  const giderData = { ...veri, kategori: 'arazi', altKategori: 'arazi' };
  const gider = await giris('post', `${publicYol()}/harcamalar`, giderData).expect(200);
  expect((await giris('post', `${publicYol()}/harcamalar`, giderData).expect(200)).body.data._id).toBe(gider.body.data._id);
  expect(await HarcamaKalemi.countDocuments({ silinmeTarihi: null })).toBe(1);
});

test('yanıtı kaybolan makine yazımı güncel kalem ve ekleriyle yanıtlanır, bağlı dosyalar silinmez', async () => {
  const ekle = mps.faturaKalemiEkle;
  jest.spyOn(mps, 'faturaKalemiEkle').mockImplementationOnce(async (proc, girdi, kim) => {
    const baskaNesne = await MachineProcess.findById(proc._id);
    await ekle(baskaNesne, girdi, kim);
    throw new Error('Yazımdan sonra bağlantı koptu');
  });
  const ilk = await giris('post', `${publicYol()}/fatura-kalemi`, { ...veri, rowId: 'Y1', listType: 'local' }).expect(200);
  expect(ilk.body.data.kalemler).toHaveLength(1);
  expect(ilk.body.data.kalemler[0].evraklar).toHaveLength(3);
  expect(ilk.body.data.kalemler[0].tutar).toBe(125);
  expect(temizle).not.toHaveBeenCalled();
  const guncelle = mps.faturaKalemiGuncelle;
  jest.spyOn(mps, 'faturaKalemiGuncelle').mockImplementationOnce(async (proc, id, girdi, kim) => {
    await guncelle(await MachineProcess.findById(proc._id), id, girdi, kim);
    throw new Error('Düzeltmeden sonra bağlantı koptu');
  });
  const yeni = await giris('patch', `${publicYol()}/fatura-kalemi/${ilk.body.data.yeniKalemId}`, { rowId: 'Y1', listType: 'local', tutar: 250, istekId: 'kayip-yanit-duzeltme' }).expect(200);
  expect(yeni.body.data.kalemler[0].tutar).toBe(250);
  expect(yeni.body.data.kalemler[0].evraklar).toHaveLength(6);
  expect(temizle).not.toHaveBeenCalled();
});

test('silinen kayıt aynı oluşturma isteği tekrarlandığında geri gelmez; başarısız depo temizliği silme tekrarında tamamlanır', async () => {
  const data = { ...veri, rowId: 'Y1', listType: 'local' };
  const makine = await giris('post', `${publicYol()}/fatura-kalemi`, data).expect(200);
  temizle.mockRejectedValueOnce(new Error('Geçici silme hatası'));
  const id = makine.body.data.yeniKalemId;
  const sil = () => request(sunucu).delete(`${publicYol()}/fatura-kalemi/${id}`).send({ rowId: 'Y1', listType: 'local' });
  await sil().expect(200);
  expect((await MachineProcess.findOne().select('+silinenFaturaKalemleri')).silinenFaturaKalemleri[0].depolar).toHaveLength(1);
  await sil().expect(200);
  expect((await MachineProcess.findOne().select('+silinenFaturaKalemleri')).silinenFaturaKalemleri[0].depolar).toHaveLength(0);
  await giris('post', `${publicYol()}/fatura-kalemi`, data).expect(409);
  expect((await MachineProcess.findOne()).faturalar).toHaveLength(0);
  const giderData = { ...veri, kategori: 'arazi', altKategori: 'arazi' };
  const gider = await giris('post', `${publicYol()}/harcamalar`, giderData).expect(200);
  temizle.mockRejectedValueOnce(new Error('Geçici silme hatası'));
  await request(sunucu).delete(`${publicYol()}/harcamalar/${gider.body.data._id}`).expect(200);
  expect((await HarcamaKalemi.findById(gider.body.data._id)).evraklar).toHaveLength(1);
  await request(sunucu).delete(`${publicYol()}/harcamalar/${gider.body.data._id}`).expect(200);
  expect((await HarcamaKalemi.findById(gider.body.data._id)).evraklar).toHaveLength(0);
  await giris('post', `${publicYol()}/harcamalar`, giderData).expect(409);
  expect(await HarcamaKalemi.countDocuments({ silinmeTarihi: null })).toBe(0);
});

test('silme ve yükleme aktif tokenın belge sınırlarında kalır', async () => {
  const gider = await harcama.ekle({ tesvikModel: 'YeniTesvik', tesvikId: belgeId }, { ...veri, kategori: 'arazi', altKategori: 'arazi' }, personel);
  await request(sunucu).delete(`${publicYol()}/harcamalar/${gider.id}`).expect(404);
  const proc = await mps.ensureProcess({ tesvikModel: 'Tesvik', tesvikId: baskaId, rowId: 'Y1', listType: 'local' });
  await mps.faturaKalemiEkle(proc, veri, { user: personel });
  await request(sunucu).delete(`${publicYol()}/fatura-kalemi/${proc.faturalar[0].id}`).send({ rowId: 'Y1', listType: 'local' }).expect(404);
  await portal.linkKapat('YeniTesvik', belgeId);
  await request(sunucu).delete(`${publicYol('YeniTesvik')}/harcamalar/${gider.id}`).expect(404);
  expect((await HarcamaKalemi.findById(gider.id)).tutar).toBe(125);
});

test.each(['Tesvik', 'YeniTesvik'])('%s: finansal kiralamada müşteri için yalnız XML muafiyeti uygulanır, danışman için ekler isteğe bağlıdır', async (model) => {
  for (const staff of [false, true]) {
    const proc = await mps.ensureProcess({ tesvikModel: model, tesvikId: belgeId, rowId: 'Y1', listType: 'local' });
    const yol = staff ? `/api/tesvik-makine/process/${proc.id}/fatura-kalemleri` : `${publicYol(model)}/fatura-kalemi`;
    const data = { ...veri, rowId: 'Y1', listType: 'local', finansalKiralamaMi: true, istekId: `kiralama-${staff}-istek` };
    const eksik = await giris('post', yol, { ...data, istekId: 'kiralama-eksik-evrak' }, { staff, alanlar: ['faturaPdf'] }).expect(staff ? 200 : 400);
    if (!staff) expect(eksik.body.eksikEvraklar.map(({ tur }) => tur)).toEqual(['yevmiye_pdf']);
    const ilk = await giris('post', yol, data, { staff, alanlar: ['faturaPdf', 'yevmiyePdf'] }).expect(200);
    const id = ilk.body.data.yeniKalemId;
    const kayitlariAl = (cevap) => staff ? cevap.body.data.faturalar : cevap.body.data.kalemler;
    expect(kayitlariAl(ilk).find((k) => k._id === id)).toMatchObject({ finansalKiralamaMi: true });
    expect((await MachineProcess.findById(proc.id)).faturalar.id(id).finansalKiralamaMi).toBe(true);
    const duzelt = staff ? `${yol}/${id}` : `${publicYol(model)}/fatura-kalemi/${id}`;
    const patch = (govde) => { const req = request(sunucu).patch(duzelt); return (staff ? req.auth(staffToken, { type: 'bearer' }) : req).send({ rowId: 'Y1', listType: 'local', ...govde }); };
    expect(kayitlariAl(await patch({ tutar: 200 }).expect(200)).find((k) => k._id === id)).toMatchObject({ finansalKiralamaMi: true, tutar: 200 });
    const kaldir = await patch({ finansalKiralamaMi: false }).expect(staff ? 200 : 400);
    if (!staff) expect(kaldir.body.eksikEvraklar.map(({ tur }) => tur)).toEqual(['fatura_xml']);
    expect((await MachineProcess.findById(proc.id)).faturalar.id(id).finansalKiralamaMi).toBe(!staff);
    await giris('patch', duzelt, { rowId: 'Y1', listType: 'local', finansalKiralamaMi: false, istekId: `kiralama-kaldir-${staff}` }, { staff, alanlar: ['faturaXml'] }).expect(200);
    const son = (await MachineProcess.findById(proc.id)).faturalar.id(id);
    expect(son.finansalKiralamaMi).toBe(false);
    expect(son.evraklar.map(({ tur }) => tur)).toEqual(['fatura_pdf', 'yevmiye_pdf', 'fatura_xml']);
  }
});

test('finansal kiralama ithal veya harcama eklerini atlayamaz; metin onay değeri kabul edilmez', async () => {
  const yerli = { ...veri, rowId: 'Y1', listType: 'local' };
  const metin = await giris('post', `${publicYol()}/fatura-kalemi`, { ...yerli, finansalKiralamaMi: 'true' }, { alanlar: ['faturaPdf', 'yevmiyePdf'] }).expect(400);
  expect(metin.body.message).toMatch(/Finansal kiralama seçimi/);
  const ithal = await giris('post', `${publicYol()}/fatura-kalemi`, { ...veri, rowId: 'I1', listType: 'import', finansalKiralamaMi: true }, { ithal: true, alanlar: ['beyannamePdf', 'yevmiyePdf'] }).expect(400);
  expect(ithal.body.message).toMatch(/yalnız yerli fatura kaleminde/);
  const gider = await giris('post', `${publicYol()}/harcamalar`, { ...veri, kategori: 'diger', altKategori: 'montaj', finansalKiralamaMi: true }, { alanlar: ['faturaPdf', 'yevmiyePdf'] }).expect(400);
  expect(gider.body.message).toMatch(/Fatura XML/);
  expect((await MachineProcess.find()).every((p) => p.faturalar.length === 0)).toBe(true);
  expect(await HarcamaKalemi.countDocuments()).toBe(0);
  expect(kaydet).not.toHaveBeenCalled();
});
