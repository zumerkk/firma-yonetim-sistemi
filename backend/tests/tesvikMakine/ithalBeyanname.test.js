// 🧪 Ekipman Takip — ithal makineler: toplu beyanname maili (ekli, KDV linkisiz)
//
// Müşteri (22.09.2026, ekipman takip): "İthal Makine Gümrük Beyannameleri ve Yevmiye Fişleri Hk. ... Maili böyle
// düzenleyebiliriz, toplu mail atacağız yerli makineler gibi tek tek beyanname seçip göndermeyeceğiz genelde.
// Ek yükleyebilirsek yeter. KDV Muafiyet yazısı linkine de gerek yok, örnek yükledim eki yine Gümrük
// Beyannameler.xls" · "Birde ithal makineler görünmüyor ama sadece yerli makineler görünüyor"

const os = require('os');
const path = require('path');
const fs = require('fs-extra');

const TMP = path.join(os.tmpdir(), 'ithal-beyanname-jest-' + Date.now());
process.env.TESVIK_UPLOAD_DIR = TMP;
delete process.env.SMTP_HOST;
delete process.env.SMTP_USER;
delete process.env.CLOUDINARY_STORAGE_ENABLED;

const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { ObjectId } = mongoose.Types;

const mps = require('../../services/tesvikMakine/machineProcessService');
const mailService = require('../../services/tesvikMakine/mailService');
const ctrl = require('../../controllers/tesvikMakineController');
const { uploadMultiple, ALLOWED_EXT } = require('../../middleware/tesvikUpload');
const kalemKaydiYukleme = require('../../middleware/kalemKaydiYukleme');
const { MAIL_TEMPLATE_CODE } = require('../../constants/tesvikMakineMail');
const MachineProcess = require('../../models/MachineProcess');
const MailLog = require('../../models/MailLog');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');

jest.setTimeout(60000);

let mem;
let app;
const tesvikId = new ObjectId();
const user = { _id: new ObjectId(), adSoyad: 'Test Danışman', email: 't@t.com', rol: 'admin' };
const hedef = (rowId, listType) => ({ tesvikModel: 'Tesvik', tesvikId, listType, rowId });
const ithal = (rowId, siraNo, adi) => ({
  rowId, siraNo, makineId: '', gtipKodu: '847989979019', adiVeOzelligi: adi, miktar: 1, birim: 'ADET',
  gumrukDovizKodu: 'EUR', birimFiyatiFob: 165000, toplamTutarFobUsd: 179000, kdvMuafiyeti: 'EVET'
});

beforeAll(async () => {
  mem = await MongoMemoryServer.create();
  await mongoose.connect(mem.getUri());
  await mongoose.connection.collection('tesviks').insertOne({
    _id: tesvikId, tesvikId: 'TES-568289', gmId: 'GM1', firmaId: 'F1', yatirimciUnvan: 'SABUN SANAYİ A.Ş.',
    belgeYonetimi: { belgeNo: '568289', belgeId: '1047603', belgeTarihi: new Date('2022-05-26') },
    // Geçerli bir KDV muafiyet yazısı var — arşivlendikten sonra yeni maillere eklenmemeli
    kdvMuafiyetYazisi: { dosyaYolu: 'kdv/yazi.pdf', dosyaAdi: 'yazi.pdf', indirmeToken: 'kdv-token-1' },
    makineListeleri: {
      yerli: [{ rowId: 'y1', siraNo: 5, makineId: '2339380', gtipKodu: '842290900011', adiVeOzelligi: 'SU ARITMA', miktar: 1, birim: 'ADET', birimFiyatiTl: 50000, toplamTutariTl: 50000, kdvIstisnasi: 'EVET' }],
      ithal: [ithal('i1', 1, 'SABUN ÜRETİM HATTI'), ithal('i2', 2, 'KUTULAMA MAKİNASI')]
    }
  });

  app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = user; next(); });
  app.post('/bulk/mail/preview', ctrl.bulkMailPreview);
  app.post('/bulk/mail/send', uploadMultiple('ekler'), ctrl.bulkMailSend);
  app.post('/process', ctrl.ensureProcess);
  app.get('/process/:id', ctrl.getProcess);
  app.post('/process/:id/fatura-kalemleri', kalemKaydiYukleme, ctrl.faturaKalemiEkle);
  app.patch('/process/:id/fatura-kalemleri/:kalemId', kalemKaydiYukleme, ctrl.faturaKalemiGuncelle);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mem) await mem.stop();
  await fs.remove(TMP);
});

beforeEach(async () => {
  await Promise.all([MachineProcess.deleteMany({}), MailLog.deleteMany({})]);
  jest.restoreAllMocks();
});

const pdf = Buffer.from('%PDF-1.4\nSentetik test\n%%EOF\n');
const xml = Buffer.from('<?xml version="1.0"?><Invoice><ID>TEST</ID></Invoice>');
const kalemiEkle = (adres, veri, listType = 'import') => {
  const istek = request(app).post(adres).field('veri', JSON.stringify({ istekId: `fixture-${new ObjectId()}`, ...veri }));
  if (listType === 'import') istek.attach('beyannamePdf', pdf, 'beyanname.pdf').attach('yurtdisiFaturaPdf', pdf, 'fatura.pdf');
  else istek.attach('faturaPdf', pdf, 'fatura.pdf').attach('faturaXml', xml, { filename: 'fatura.xml', contentType: 'application/xml' });
  return istek.attach('yevmiyePdf', pdf, 'yevmiye.pdf');
};

test.each([['local', 'y1'], ['import', 'i1']])('%s kaleminin yevmiye bilgileri eklenir, korunur ve ayrı ayrı temizlenir', async (listType, rowId) => {
  const proc = await mps.ensureProcess(hedef(rowId, listType));
  const adres = `/process/${proc._id}/fatura-kalemleri`;
  const kalem = { no: 'K-01', tutar: 1250.25, tutarParaBirimi: 'TRY' };
  await kalemiEkle(adres, { ...kalem, yevmiyeNo: 7 }, listType).expect(400);
  await kalemiEkle(adres, { ...kalem, yevmiyeNo: 'X'.repeat(101) }, listType).expect(400);
  await kalemiEkle(adres, { ...kalem, yevmiyeTarihi: '2026-02-29' }, listType).expect(400);
  await kalemiEkle(adres, { ...kalem, yevmiyeTarihi: '2024-02-29T00:00:00Z' }, listType).expect(400);
  const { body: { data } } = await kalemiEkle(adres, { ...kalem, yevmiyeNo: '  0007  ', yevmiyeTarihi: '2024-02-29' }, listType).expect(200);
  const guncelle = (veri) => request(app).patch(`${adres}/${data.yeniKalemId}`).send(veri);
  const yevmiye = { yevmiyeNo: '0007', yevmiyeTarihi: '2024-02-29T00:00:00.000Z' };
  expect(data.faturalar).toHaveLength(1);
  expect(data.faturalar[0]).toMatchObject(yevmiye);
  await guncelle({ icerik: 'güncellenen kalem' }).expect(200);
  await guncelle({ yevmiyeTarihi: '2024-04-31' }).expect(400);
  const { body } = await request(app).get(`/process/${proc._id}`).expect(200);
  expect(body.data.process.faturalar[0]).toMatchObject({ ...yevmiye, icerik: 'güncellenen kalem' });

  const noTemiz = await guncelle({ yevmiyeNo: '' }).expect(200);
  expect(noTemiz.body.data.faturalar[0]).toMatchObject({ ...yevmiye, yevmiyeNo: null });
  const tarihTemiz = await guncelle({ yevmiyeTarihi: null }).expect(200);
  expect(tarihTemiz.body.data.faturalar[0]).toMatchObject({ yevmiyeNo: null, yevmiyeTarihi: null });
});

test.each([
  ['Tesvik', Tesvik],
  ['YeniTesvik', YeniTesvik]
])('%s ithal mal bedelinin TL toplamı yalnız doğru ana makine satırına yansır', async (tesvikModel, Model) => {
  const belgeId = new ObjectId();
  const belgeler = Model.collection;
  await belgeler.insertOne({
    _id: belgeId, makineListeleri: {
      yerli: [{ rowId: 'Y1', gerceklesenTutar: 77 }],
      ithal: [ithal('I1', 1, 'Birinci'), { ...ithal('I2', 2, 'İkinci'), gerceklesenTutar: 99 }]
    }
  });
  const proc = await mps.ensureProcess({ tesvikModel, tesvikId: belgeId, rowId: 'I1', listType: 'import' });
  const adres = `/process/${proc._id}/fatura-kalemleri`;
  const eski = await kalemiEkle(adres, { no: 'ESKI', tutar: 100, adet: 1 }).expect(200);
  expect(eski.body.data.faturalar[0].tutarParaBirimi).toBe('EUR');

  const yeni = await kalemiEkle(adres, { no: 'YENI', tutar: 1250.25, adet: 2, tutarParaBirimi: 'TRY' }).expect(200);
  const { yeniKalemId } = yeni.body.data;
  expect(yeni.body.data.faturalar.find((k) => k._id === yeniKalemId)).toMatchObject({ tutar: 1250.25, tutarParaBirimi: 'TRY' });
  expect(yeni.body.data).toMatchObject({ invoiceRealizedValue: 1250.25, faturaTutarToplamlari: { TRY: 1250.25, EUR: 100 } });
  await request(app).patch(`${adres}/${yeniKalemId}`).send({ tutar: 1000 }).expect(400);
  await request(app).patch(`${adres}/${yeniKalemId}`).send({ tutar: 1200, tutarParaBirimi: 'TRY' }).expect(200);

  const belge = await belgeler.findOne({ _id: belgeId });
  expect(belge.makineListeleri.ithal[0]).toMatchObject({ gerceklesenTutar: 1200, gerceklesenAdet: 3, toplamTutarFobUsd: 179000 });
  expect(belge.makineListeleri.ithal[1].gerceklesenTutar).toBe(99);
  expect(belge.makineListeleri.yerli[0].gerceklesenTutar).toBe(77);
  const liste = await mps.listForCertificate({ tesvikModel, tesvikId: belgeId });
  expect(liste.rows.find((r) => r.rowId === 'I1')).toMatchObject({
    invoiceRealizedValue: 1200, invoiceRealizedQty: 3, faturaTutarToplamlari: { TRY: 1200, EUR: 100 }
  });
});

test('eski firma ve personel kalemleri personel yanıtlarında özgün dövizleriyle görünür', async () => {
  const secim = hedef('i1', 'import');
  const proc = await mps.ensureProcess(secim);
  await MachineProcess.updateOne({ _id: proc._id }, { $set: { faturalar: [
    { no: 'FIRMA-USD', kaynak: 'firma', tutar: 100 },
    { no: 'PERSONEL-EUR', kaynak: 'personel', tutar: 75 },
    { no: 'KAYITLI-GBP', kaynak: 'firma', tutar: 50, tutarParaBirimi: 'GBP' }
  ] } });
  const dogrula = ({ faturalar, faturaTutarToplamlari }) => {
    expect(faturalar.map((k) => [k.no, k.tutarParaBirimi])).toEqual([
      ['FIRMA-USD', 'USD'], ['PERSONEL-EUR', 'EUR'], ['KAYITLI-GBP', 'GBP']
    ]);
    expect(faturaTutarToplamlari).toEqual({ USD: 100, EUR: 75, GBP: 50 });
  };
  dogrula((await request(app).post('/process').send(secim).expect(200)).body.data);
  dogrula((await request(app).get(`/process/${proc._id}`).expect(200)).body.data.process);
  const kayit = await MachineProcess.findById(proc._id).lean();
  expect(kayit.faturalar.map((k) => k.tutarParaBirimi)).toEqual([undefined, undefined, 'GBP']);
});

describe('toplu beyanname maili', () => {
  test('ithal seçimde müşterinin metni gelir, KDV muafiyet linki eklenmez', async () => {
    const r = await request(app).post('/bulk/mail/preview').send({
      targets: [hedef('i1', 'import'), hedef('i2', 'import')],
      templateCode: MAIL_TEMPLATE_CODE.SUPPLIER_BEYANNAME_REQUEST
    });
    expect(r.status).toBe(200);
    expect(r.body.data.subject).toBe('YTB 568289 Kapsamında İthal Makine Gümrük Beyannameleri ve Yevmiye Fişleri Hk.');
    expect(r.body.data.body).toContain('Ekte ithal makinelere ilişkin beyanname listesi paylaşılmıştır.');
    expect(r.body.data.body).not.toMatch(/KDV muafiyet/i);
    expect(r.body.data.body).not.toContain('kdv-token-1');
  });

  test('yerli fatura mailine arşivdeki KDV linki otomatik eklenmez', async () => {
    const r = await request(app).post('/bulk/mail/preview').send({
      targets: [hedef('y1', 'local')],
      templateCode: MAIL_TEMPLATE_CODE.SUPPLIER_VERIFICATION_INVOICE_INSTRUCTION
    });
    expect(r.status).toBe(200);
    expect(r.body.data.body).not.toMatch(/KDV muafiyet yazısını|kdv-token-1/);
  });

  test('ekli gönderim: dosya maile gider, adı Türkçe karakterleriyle kayda geçer', async () => {
    const gonder = jest.spyOn(mailService, 'sendMail').mockResolvedValue({ messageId: 'm1' });
    const r = await request(app).post('/bulk/mail/send')
      .field('targets', JSON.stringify([hedef('i1', 'import'), hedef('i2', 'import')]))
      .field('templateCode', MAIL_TEMPLATE_CODE.SUPPLIER_BEYANNAME_REQUEST)
      .field('to', 'ithalatci@ornek.com')
      .field('subject', 'YTB 568289 Kapsamında İthal Makine Gümrük Beyannameleri ve Yevmiye Fişleri Hk.')
      .field('body', 'Sayın İlgili,\n\nEkte ithal makinelere ilişkin beyanname listesi paylaşılmıştır.')
      .attach('ekler', Buffer.from('beyanname listesi'), { filename: 'Gümrük Beyannameler.xls', contentType: 'application/vnd.ms-excel' });
    expect(r.status).toBe(200);
    expect(gonder).toHaveBeenCalledTimes(1);
    const { attachments, to } = gonder.mock.calls[0][0];
    expect(to).toEqual(['ithalatci@ornek.com']);
    expect(attachments).toHaveLength(1);
    expect(attachments[0].filename).toBe('Gümrük Beyannameler.xls');
    expect(attachments[0].content.toString()).toBe('beyanname listesi');

    const [log] = await MailLog.find({}).lean();
    expect(log.ekDosyaAdlari).toEqual(['Gümrük Beyannameler.xls']);
    expect(log.kapsananSurecIds).toHaveLength(2);
    expect((await MachineProcess.find({}).lean()).every((p) => p.lastMailAt)).toBe(true);
  });

  test('eksiz JSON gönderim eskisi gibi çalışır', async () => {
    const gonder = jest.spyOn(mailService, 'sendMail').mockResolvedValue({ messageId: 'm2' });
    const r = await request(app).post('/bulk/mail/send').send({
      targets: [hedef('i1', 'import')], templateCode: MAIL_TEMPLATE_CODE.SUPPLIER_BEYANNAME_REQUEST,
      to: 'ithalatci@ornek.com', subject: 'Konu', body: 'Metin'
    });
    expect(r.status).toBe(200);
    expect(gonder.mock.calls[0][0].attachments).toEqual([]);
  });

  test('KDV linki kuralı', () => {
    expect(mps.kdvLinkiUygun(MAIL_TEMPLATE_CODE.SUPPLIER_BEYANNAME_REQUEST, [{ listType: 'local' }])).toBe(false);
    expect(mps.kdvLinkiUygun(MAIL_TEMPLATE_CODE.REMINDER_NO_RESPONSE, [{ listType: 'import' }])).toBe(false);
    expect(mps.kdvLinkiUygun(MAIL_TEMPLATE_CODE.SUPPLIER_VERIFICATION_INVOICE_INSTRUCTION, [{ listType: 'local' }])).toBe(true);
  });

  // Gümrükten alınan liste eski Excel biçiminde geliyor
  test('xls ve doc eki kabul edilir', () => {
    expect(ALLOWED_EXT).toEqual(expect.arrayContaining(['.xls', '.doc']));
  });
});
