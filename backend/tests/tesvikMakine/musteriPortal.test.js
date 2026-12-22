// 🧪 Müşteri belge linki — firma belgeyi görür, makinelere fatura kalemi girer.
//
// Müşteri (13.10.2026): "Müşterinin sadece burayı görebileceği bir link … Evrak listesi hariç" +
// "müşteri buradan istediği makinaya istediği kalemi girebilsin, bir kere kalemi kaydedince silemesin
// veya düzenleyemesin - 'onaylandı' olsun, biz manuel olarak onaylandıyı silip-düzenleyebilelim."

const mongoose = require('mongoose');
const express = require('express');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { ObjectId } = mongoose.Types;

const portal = require('../../services/musteriPortal/portalService');
const mps = require('../../services/tesvikMakine/machineProcessService');
const MachineProcess = require('../../models/MachineProcess');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const depo = require('../../services/tesvikMakine/faturaEvrakDeposu');
const { EVRAK_BOYUTU } = require('../../constants/faturaEvrak');
const router = require('../../routes/musteriPortal');

jest.setTimeout(60000);

let mem;
let belge;
const app = express();
app.use(express.json());
app.use('/musteri-belge', router);
const personel = { _id: new ObjectId(), adSoyad: 'Berk Acar' };
const linkTarihleri = { baslangicTarihi: '2000-01-01', bitisTarihi: '2099-12-31' };

beforeAll(async () => {
  mem = await MongoMemoryServer.create();
  await mongoose.connect(mem.getUri(), { monitorCommands: true });
});
afterAll(async () => { await mongoose.disconnect(); if (mem) await mem.stop(); });
afterEach(() => jest.restoreAllMocks());

beforeEach(async () => {
  await Promise.all([MachineProcess.deleteMany({}), Tesvik.deleteMany({})]);
  belge = await Tesvik.create({
    tesvikId: 'TES-PRT-1', gmId: 'GM1', firma: new ObjectId(), firmaId: 'A1', yatirimciUnvan: 'ANTİMA MAKİNA',
    olusturanKullanici: personel._id,
    belgeYonetimi: { belgeId: '1056449', belgeNo: '544092', belgeTarihi: new Date('2022-11-17'), uzatimTarihi: new Date('2027-05-17') },
    yatirimBilgileri: { yatirimKonusu: '2929', destekSinifi: 'BÖLGESEL', yerinIl: 'ANTALYA' },
    istihdam: { mevcutKisi: 0, ilaveKisi: 22 },
    evrakListesi: [{ id: 'E1', tip: 'GİZLİ EVRAK', aciklama: 'firmaya gitmemeli' }],
    araKontrol: { uploadToken: 'GIZLI-ARA-KONTROL-TOKEN' },
    makineListeleri: {
      yerli: [
        { rowId: 'R1', siraNo: 1, makineId: '4622586', adiVeOzelligi: 'CAD-CAM YAZILIMI', miktar: 1, birim: 'ADET', toplamTutariTl: 1000000 },
        { rowId: 'R2', siraNo: 2, makineId: '4622587', adiVeOzelligi: '3D BASKI', miktar: 1, birim: 'ADET', toplamTutariTl: 500000 }
      ],
      ithal: [{ rowId: 'I1', siraNo: 1, gtipKodu: '8477.80', adiVeOzelligi: 'ENJEKSİYON', miktar: 1, toplamTutarFobUsd: 25000 }]
    }
  });
});

const linkUret = async () => {
  const bilgi = await portal.linkUret('Tesvik', belge._id, { user: personel, ...linkTarihleri });
  return bilgi.link.split('/belge/')[1];
};

test.each(['Tesvik', 'YeniTesvik'])('%s S.Tarih girilen makine danışman ve firma listelerinde görünmez', async (tesvikModel) => {
  const Model = tesvikModel === 'Tesvik' ? Tesvik : YeniTesvik;
  const token = 'silinen-makine-portal-' + tesvikModel;
  const listeler = ['yerli', 'ithal'];
  const liste = (tip) => [16, 13, 14].map((siraNo) => ({
    rowId: tip + siraNo, siraNo, adiVeOzelligi: tip + siraNo, toplamTutariTl: 10, toplamTutarFobUsd: 20,
    ...(siraNo === 13 && { silinmeTarihi: new Date('2026-12-01') })
  }));
  const { insertedId: tesvikId } = await Model.collection.insertOne({
    musteriPortal: { token }, belgeYonetimi: { belgeNo: token },
    makineListeleri: { yerli: liste('yerli'), ithal: liste('ithal') }
  });
  try {
    const veri = await portal.portalVerisi(token);
    const personelVerisi = await mps.listForCertificate({ tesvikModel, tesvikId });
    for (const tip of listeler) {
      const listType = tip === 'yerli' ? 'local' : 'import';
      const beklenen = [tip + 14, tip + 16];
      expect(veri.belge.makineListeleri[tip].map((r) => r.rowId)).toEqual(beklenen);
      expect(veri.makineler[tip].map((r) => r.rowId)).toEqual(beklenen);
      expect(personelVerisi.rows.filter((r) => r.listType === listType).map((r) => r.rowId)).toEqual(beklenen);
      await expect(portal.firmaKalemiEkle(token, { listType, rowId: tip + 13 })).rejects.toMatchObject({ code: 'ROW_NOT_FOUND' });
    }
    const ctrl = require('../../controllers/tesvikMakineController');
    const res = { json: jest.fn() };
    await ctrl.listCertificates({ query: { belgeNo: token } }, res);
    expect(res.json.mock.calls[0][0].data[0]).toMatchObject({ localCount: 2, importCount: 2, localTotal: 20, importTotalUsd: 40 });
    const kayit = await Model.findById(tesvikId).lean();
    expect(kayit.makineListeleri.yerli.map((r) => r.siraNo)).toEqual([16, 13, 14]);
    await Model.updateOne({ _id: tesvikId }, { $set: { 'makineListeleri.yerli.1.silinmeTarihi': null } });
    expect((await portal.portalVerisi(token)).makineler.yerli.map((r) => r.siraNo)).toEqual([13, 14, 16]);
  } finally {
    await Model.collection.deleteOne({ _id: tesvikId });
  }
});

test.each(['Tesvik', 'YeniTesvik'])('%s gerçekleşen listeleri FK şirketini güncel makine satırından okur', async (model) => {
  const Model = model === 'Tesvik' ? Tesvik : YeniTesvik;
  const token = `finansal-kiralama-token-${model}`;
  const { insertedId } = await Model.collection.insertOne({
    musteriPortal: { token },
    makineListeleri: {
      yerli: [{ rowId: 'FK-Y', siraNo: 1, finansalKiralamaSirket: 'Yerli Leasing AŞ' }, { rowId: 'FK-BOS', siraNo: 2, finansalKiralamaMi: 'EVET' }],
      ithal: [{ rowId: 'FK-I', siraNo: 1, finansalKiralamaSirket: 'İthal Leasing AŞ' }]
    }
  });
  try {
    // Süreç başlatılmadan ve başladıktan sonra aynı kaynak kullanılır.
    for (const listType of ['local', 'import']) {
      await mps.ensureProcess({ tesvikModel: model, tesvikId: insertedId, listType, rowId: listType === 'local' ? 'FK-Y' : 'FK-I' });
    }
    await Model.collection.updateOne({ _id: insertedId }, { $set: { 'makineListeleri.yerli.0.finansalKiralamaSirket': 'Güncel Leasing AŞ' } });
    const { body } = await request(app).get(`/musteri-belge/${token}`).expect(200);
    expect(body.data.makineler.yerli.map((r) => r.finansalKiralamaSirket)).toEqual(['Güncel Leasing AŞ', '']);
    expect(body.data.makineler.ithal[0].finansalKiralamaSirket).toBe('İthal Leasing AŞ');
    const staff = await mps.listForCertificate({ tesvikModel: model, tesvikId: insertedId });
    expect(staff.rows.find((r) => r.rowId === 'FK-Y').finansalKiralamaSirket).toBe('Güncel Leasing AŞ');
    expect(staff.rows.find((r) => r.rowId === 'FK-I').finansalKiralamaSirket).toBe('İthal Leasing AŞ');
    expect(staff.rows.find((r) => r.rowId === 'FK-BOS').finansalKiralamaSirket).toBe('');
    const saved = await portal.firmaKalemiEkle(token, { listType: 'local', rowId: 'FK-Y', tarih: '2026-01-01', no: 'FK-FATURA', tutar: 20, giren: 'Deneme' });
    expect(saved.finansalKiralamaSirket).toBe('Güncel Leasing AŞ');
  } finally {
    await Model.collection.deleteOne({ _id: insertedId });
  }
});

test('link aynı kalır; yenilenince eskisi geçersiz olur', async () => {
  const t1 = await linkUret();
  expect(t1).toMatch(/^[A-Za-z0-9_-]{24}$/);
  expect(await linkUret()).toBe(t1);
  const yeni = await portal.linkUret('Tesvik', belge._id, { user: personel, yenile: true });
  const t2 = yeni.link.split('/belge/')[1];
  expect(t2).not.toBe(t1);
  await expect(portal.portalVerisi(t1)).rejects.toMatchObject({ status: 404 });
  expect((await portal.portalVerisi(t2)).belge.yatirimciUnvan).toBe('ANTİMA MAKİNA');
});

test('eşzamanlı ilk üretimler aynı geçerli linki döndürür', async () => {
  const sonuclar = await Promise.all(Array.from({ length: 8 }, (_, i) =>
    portal.linkUret('Tesvik', belge._id, { user: personel, istekId: `ilk-istek-${i}`, ...linkTarihleri })));
  expect(new Set(sonuclar.map((r) => r.link)).size).toBe(1);
  expect((await portal.linkGetir('Tesvik', belge._id)).link).toBe(sonuclar[0].link);
});

test('yenileme aynı istekle güvenle tekrarlanır; eski tekrar daha yeni linki veya kapatmayı ezmez', async () => {
  const ilk = await portal.linkUret('Tesvik', belge._id, linkTarihleri);
  const islem = { user: personel, yenile: true, istekId: 'yenile-istek-1', beklenenSurum: ilk.surum };
  const sonuclar = await Promise.all(Array.from({ length: 5 }, () => portal.linkUret('Tesvik', belge._id, islem)));
  const yenilenen = sonuclar[0];
  expect(new Set(sonuclar.map((r) => r.link)).size).toBe(1);
  expect(yenilenen.link).not.toBe(ilk.link);
  expect((await portal.linkUret('Tesvik', belge._id, islem)).link).toBe(yenilenen.link);
  const dahaYeni = await portal.linkUret('Tesvik', belge._id, {
    ...islem, istekId: 'yenile-istek-2', beklenenSurum: yenilenen.surum
  });
  expect(dahaYeni.link).not.toBe(yenilenen.link);
  expect((await portal.linkUret('Tesvik', belge._id, islem)).link).toBe(dahaYeni.link);
  await portal.linkKapat('Tesvik', belge._id);
  expect(await portal.linkUret('Tesvik', belge._id, islem)).toBeNull();
  expect(await portal.linkGetir('Tesvik', belge._id)).toBeNull();
});

test('ilk üretim yanıtı kaybolup link kapatılırsa aynı istek açmaz; yeni bilinçli üretim açabilir', async () => {
  const islem = { user: personel, istekId: 'ilk-istek-kayip-yanit', ...linkTarihleri };
  const ilk = await portal.linkUret('Tesvik', belge._id, islem);
  await portal.linkKapat('Tesvik', belge._id);
  expect(await portal.linkGetir('Tesvik', belge._id)).toBeNull();
  expect(await portal.linkUret('Tesvik', belge._id, islem)).toBeNull();
  const kapali = await Tesvik.findById(belge._id).select('musteriPortal').lean();
  expect(kapali.musteriPortal.istekId).toBe(islem.istekId);
  expect(kapali.musteriPortal.token).toBeUndefined();
  const yeni = await portal.linkUret('Tesvik', belge._id, { user: personel, istekId: 'yeni-bilincli-istek', ...linkTarihleri });
  expect(yeni.link).not.toBe(ilk.link);
  expect((await portal.linkGetir('Tesvik', belge._id)).link).toBe(yeni.link);
});

test.each(['Tesvik', 'YeniTesvik'])('%s: hatalı iş kodu ObjectId sanılmaz; geçerli ama eksik belge 404 olur', async (model) => {
  await expect(portal.linkGetir(model, 'TES202600001')).rejects.toMatchObject({ status: 400, code: 'BAD_CERT_ID' });
  await expect(portal.linkUret(model, { $ne: null })).rejects.toMatchObject({ status: 400, code: 'BAD_CERT_ID' });
  await expect(portal.linkKapat(model, 'undefined')).rejects.toMatchObject({ status: 400, code: 'BAD_CERT_ID' });
  await expect(portal.linkGetir(model, new ObjectId())).rejects.toMatchObject({ status: 404 });
});

test.each(['YanlisModel', 'toString', '__proto__'])('geçersiz model %s anlamlı 400 döner', async (model) => {
  await expect(portal.linkGetir(model, belge._id)).rejects.toMatchObject({ status: 400, code: 'BAD_MODEL' });
});

test('link okumak/üretmek büyük geçmişi MongoDB’den getirmez ve onu yeniden kaydetmez', async () => {
  const gecmis = Array.from({ length: 3000 }, (_, i) => ({ sira: i, snapshot: 'x'.repeat(512) }));
  await Tesvik.collection.updateOne({ _id: belge._id }, { $set: { makineRevizyonlari: gecmis } });
  const projeksiyonlar = [];
  const dinle = (olay) => {
    if (olay.commandName === 'find' && olay.command.find === Tesvik.collection.name) {
      projeksiyonlar.push(olay.command.projection);
    }
  };
  const istemci = mongoose.connection.getClient();
  istemci.on('commandStarted', dinle);
  try {
    expect(await portal.linkGetir('Tesvik', belge._id)).toBeNull();
    const uretilen = await portal.linkUret('Tesvik', belge._id, { istekId: 'buyuk-belge-istegi', ...linkTarihleri });
    expect((await portal.linkGetir('Tesvik', belge._id)).link).toBe(uretilen.link);
    expect(projeksiyonlar).toHaveLength(3);
    expect(projeksiyonlar.every((p) => p?.musteriPortal === 1 && Object.keys(p).length === 1)).toBe(true);
  } finally {
    istemci.off('commandStarted', dinle);
  }
  const saklanan = await Tesvik.collection.findOne({ _id: belge._id }, { projection: { makineRevizyonlari: 1 } });
  expect(saklanan.makineRevizyonlari).toEqual(gecmis);
});

test('firmaya evrak listesi, başka linklerin token\'ları ve iç alanlar gitmez', async () => {
  const veri = await portal.portalVerisi(await linkUret());
  const metin = JSON.stringify(veri);
  expect(metin).not.toContain('GİZLİ EVRAK');
  expect(metin).not.toContain('GIZLI-ARA-KONTROL-TOKEN');
  expect(metin).not.toContain('olusturanKullanici');
  expect(veri.belge.belgeYonetimi.belgeNo).toBe('544092');
  expect(veri.makineler.yerli.map((m) => m.makineId)).toEqual(['4622586', '4622587']);
  expect(veri.makineler.ithal[0]).toMatchObject({ gtipNo: '8477.80', toplam: 25000, paraBirimi: 'USD' });
});

test('geçersiz/bozuk token: 404, sorgu yapılmaz', async () => {
  await expect(portal.portalVerisi('kisa')).rejects.toMatchObject({ status: 404 });
  await expect(portal.portalVerisi({ $ne: null })).rejects.toMatchObject({ status: 404 });
});

test.each([['eski', Tesvik], ['yeni', YeniTesvik]])('%s belge: onaylı listeler yalnız belge tablosunun alanlarını açar', async (tur, Model) => {
  const token = `onayli-liste-test-token-${tur}`;
  const yerli = { rowId: 'Y-ONAY', siraNo: 1, makineId: 'Y-1', adiVeOzelligi: 'Yerli test makinesi', miktar: 2, birim: '142', birimAciklamasi: 'ADET', birimFiyatiTl: 25, toplamTutariTl: 50 };
  const ithal = { rowId: 'I-ONAY', siraNo: 1, makineId: 'I-1', adiVeOzelligi: 'İthal test makinesi', miktar: 1, birim: '142', gtipKodu: '8477.80', birimFiyatiFob: 180, gumrukDovizKodu: 'EUR', toplamTutarFobUsd: 200, kullanilmisMakine: '3' };
  const { insertedId } = await Model.collection.insertOne({
    musteriPortal: { token },
    makineListeleri: {
      yerli: [{ ...yerli, gerceklesenTutar: 26, notlar: 'İÇ NOT', evraklar: [{ depo: 'GİZLİ KONUM' }] }],
      ithal: [{ ...ithal, birimFiyatiTl: 998, gerceklesenTutar: 17, revizyonGecmisi: [{ not: 'İÇ GEÇMİŞ' }] }]
    }
  });
  try {
    const { body } = await request(app).get(`/musteri-belge/${token}`).expect(200);
    expect(body.data.tur).toBe(tur);
    expect(body.data.belge.makineListeleri).toEqual({ yerli: [yerli], ithal: [ithal] });
    expect(body.data.makineler.ithal[0]).toMatchObject({ rowId: 'I-ONAY', listType: 'import', kalemler: [] });
    expect(JSON.stringify(body.data)).not.toMatch(/İÇ NOT|GİZLİ KONUM|İÇ GEÇMİŞ/);
  } finally {
    await Model.collection.deleteOne({ _id: insertedId });
  }
});

test('firma kalemi girer → onaylı (firma) kalem, toplamlar ana listeye yansır', async () => {
  const token = await linkUret();
  const m = await portal.firmaKalemiEkle(token, {
    listType: 'local', rowId: 'R1', tarih: '2026-10-10', no: 'GMP2026000123', icerik: 'Lisans', tutar: 400000, adet: 1, giren: 'Ayşe Y.'
  });
  expect(m.kalemler).toHaveLength(1);
  expect(m.yeniKalemId).toBe(String(m.kalemler[0]._id));
  expect(m.kalemler[0]).toMatchObject({ kaynak: 'firma', girenAdi: 'Ayşe Y.', no: 'GMP2026000123' });
  expect(m.faturaToplami).toBe(400000);

  const sonra = await Tesvik.findById(belge._id).lean();
  expect(sonra.makineListeleri.yerli[0].gerceklesenTutar).toBe(400000);

  // personel aynı makineye ekler; firmaya personel adı gitmez
  const proc = await MachineProcess.findOne({ tesvikId: belge._id, rowId: 'R1' });
  await mps.faturaKalemiEkle(proc, { no: 'P-1', tutar: 100, adet: 0 }, { user: personel });
  const veri = await portal.portalVerisi(token);
  const personelKalemi = veri.makineler.yerli[0].kalemler.find((k) => k.no === 'P-1');
  expect(personelKalemi).toMatchObject({ kaynak: 'personel', girenAdi: '' });
});

test('firma kalem girişi doğrulanır', async () => {
  const token = await linkUret();
  const temel = { listType: 'local', rowId: 'R1', tarih: '2026-10-10', no: 'F-1', tutar: 10, giren: 'Ali' };
  await expect(portal.firmaKalemiEkle(token, { ...temel, tarih: '' })).rejects.toMatchObject({ status: 400 });
  await expect(portal.firmaKalemiEkle(token, { ...temel, no: '  ' })).rejects.toMatchObject({ status: 400 });
  await expect(portal.firmaKalemiEkle(token, { ...temel, tutar: 0 })).rejects.toMatchObject({ status: 400 });
  await expect(portal.firmaKalemiEkle(token, { ...temel, giren: '' })).rejects.toMatchObject({ status: 400 });
  await expect(portal.firmaKalemiEkle(token, { ...temel, tarih: '2099-01-01' })).rejects.toMatchObject({ status: 400 });
  await expect(portal.firmaKalemiEkle(token, { ...temel, rowId: 'BASKA-BELGENIN-SATIRI' })).rejects.toMatchObject({ status: 404 });
  expect(await MachineProcess.countDocuments({})).toBe(0);
});

test('link kapatılınca firma erişemez', async () => {
  const token = await linkUret();
  await portal.linkKapat('Tesvik', belge._id);
  await expect(portal.portalVerisi(token)).rejects.toMatchObject({ status: 404 });
  expect(await portal.linkGetir('Tesvik', belge._id)).toBeNull();
});

test('ithal birim fiyatı menşe döviziyle, toplam kayıtlı USD değeriyle görünür', async () => {
  await Tesvik.updateOne({ _id: belge._id }, { $set: {
    'makineListeleri.ithal.0.birimFiyatiFob': 165000,
    'makineListeleri.ithal.0.gumrukDovizKodu': 'EUR',
    'makineListeleri.ithal.0.toplamTutarFobUsd': 179000
  } });
  const veri = await portal.portalVerisi(await linkUret());
  expect(veri.makineler.ithal[0]).toMatchObject({
    birimFiyat: 165000, birimParaBirimi: 'EUR', toplam: 179000, paraBirimi: 'USD'
  });
});

test('eski fatura özeti açılış göçü beklemeden müşteriye görünür', async () => {
  const proc = await mps.ensureProcess({ tesvikModel: 'Tesvik', tesvikId: belge._id, listType: 'local', rowId: 'R1' });
  await MachineProcess.updateOne({ _id: proc._id }, { $set: {
    faturalar: [], invoiceRealizedValue: 1000, invoiceRealizedQty: 2,
    invoiceNo: 'ESKI-1', invoiceDate: new Date('2026-10-01')
  } });
  const veri = await portal.portalVerisi(await linkUret());
  expect(veri.makineler.yerli[0]).toMatchObject({ faturaToplami: 1000, faturaAdedi: 2 });
  expect(veri.makineler.yerli[0].kalemler[0].no).toBe('ESKI-1');
});

const pdf = Buffer.from('%PDF-1.7\nFatura evrakı');
const xml = Buffer.from('<?xml version="1.0"?>\n<?xml-stylesheet type="text/xsl" href="fatura.xsl"?>\n<Invoice xmlns="urn:fatura"><ID>F-1</ID></Invoice>');
const faturaIstegi = (token, govde) => {
  const istek = request(app).post(`/musteri-belge/${token}/fatura-kalemi`)
    .field('veri', JSON.stringify({ istekId: `fixture-${new ObjectId()}`, ...govde }));
  if (govde.listType === 'import') istek.attach('beyannamePdf', pdf, 'beyanname.pdf').attach('yurtdisiFaturaPdf', pdf, 'fatura.pdf');
  else istek.attach('faturaPdf', pdf, 'fatura.pdf').attach('faturaXml', xml, { filename: 'fatura.xml', contentType: 'application/xml' });
  return istek.attach('yevmiyePdf', pdf, 'yevmiye.pdf');
};
const faturaEkle = (token, ek = {}) => portal.firmaKalemiEkle(token, {
  listType: 'local', rowId: 'R1', tarih: '2026-10-10', no: 'F-1', tutar: 10, giren: 'Ali', ...ek
});

test.each([['local', 'yerli', 'R1'], ['import', 'ithal', 'I1']])('müşteri %s kaleminin yevmiye bilgilerini kaydedebilir ve görebilir', async (listType, liste, rowId) => {
  const token = await linkUret();
  const yol = `/musteri-belge/${token}`;
  sahteDepo();
  const govde = { listType, rowId, tarih: '2026-10-10', no: 'K-01', tutar: 10, tutarParaBirimi: 'TRY', giren: 'Ali' };
  await faturaIstegi(token, { ...govde, yevmiyeTarihi: '2026-10-32' }).expect(400);
  const { body: { data } } = await faturaIstegi(token, { ...govde, yevmiyeNo: ' 00042 ', yevmiyeTarihi: '2026-10-11' }).expect(200);
  const yevmiye = { yevmiyeNo: '00042', yevmiyeTarihi: '2026-10-11T00:00:00.000Z' };
  expect(data.kalemler).toHaveLength(1);
  expect(data.kalemler[0]).toMatchObject(yevmiye);
  const { body } = await request(app).get(yol).expect(200);
  expect(body.data.makineler[liste].find((makine) => makine.rowId === rowId).kalemler[0]).toMatchObject(yevmiye);
});

test('eski ithal firma formunun USD tutarları makinenin EUR dövizine karışmaz', async () => {
  await Tesvik.updateOne({ _id: belge._id }, { $set: { 'makineListeleri.ithal.0.gumrukDovizKodu': 'EUR' } });
  const proc = await mps.ensureProcess({ tesvikModel: 'Tesvik', tesvikId: belge._id, listType: 'import', rowId: 'I1' });
  await MachineProcess.updateOne({ _id: proc._id }, { $set: { faturalar: [
    { no: 'FIRMA-ESKI', kaynak: 'firma', tutar: 100 }, { no: 'PERSONEL-ESKI', kaynak: 'personel', tutar: 75 }
  ] } });
  const token = await linkUret();
  const hedef = { listType: 'import', rowId: 'I1' };
  const eskiForm = await faturaEkle(token, { ...hedef, no: 'FIRMA-USD', tutar: 50 });
  expect(eskiForm.kalemler.find((k) => k._id.toString() === eskiForm.yeniKalemId).tutarParaBirimi).toBe('USD');
  const yeniForm = await faturaEkle(token, { ...hedef, no: 'FIRMA-TL', tutar: 1250.25, tutarParaBirimi: 'TRY' });
  expect(yeniForm.kalemler.find((k) => k._id.toString() === yeniForm.yeniKalemId).tutarParaBirimi).toBe('TRY');

  const { makineler } = await portal.portalVerisi(token);
  const makine = makineler.ithal[0];
  expect(makine.kalemler.map((k) => [k.no, k.tutarParaBirimi])).toEqual([
    ['FIRMA-ESKI', 'USD'], ['PERSONEL-ESKI', 'EUR'], ['FIRMA-USD', 'USD'], ['FIRMA-TL', 'TRY']
  ]);
  expect(makine).toMatchObject({ faturaToplami: 1250.25, faturaTutarToplamlari: { USD: 150, EUR: 75, TRY: 1250.25 } });
});

const evrakYolu = (token, kalemId) => `/musteri-belge/${token}/fatura-kalemi/${kalemId}/evrak`;
const sahteDepo = () => {
  const sil = jest.spyOn(depo, 'sil').mockResolvedValue();
  const kaydet = jest.spyOn(depo, 'kaydet').mockImplementation(async () => ({
    provider: 'local', dosyaYolu: `ozel-depo-${kaydet.mock.calls.length}`
  }));
  return { sil, kaydet };
};

test('çoklu yerli fatura ekleri yüklenir, künye lokatörleri saklı kalır, düzenleme ekleri korur', async () => {
  const { sil, kaydet } = sahteDepo();
  const token = await linkUret();
  const { yeniKalemId } = await faturaEkle(token);
  const yol = evrakYolu(token, yeniKalemId);
  const r = await request(app).post(yol).field('rowId', 'R1').field('istekId', 'fatura-evrak-1')
    .attach('faturaPdf', pdf, 'Fatura.pdf')
    .attach('faturaPdf', pdf, 'Ek Fatura.pdf')
    .attach('faturaXml', xml, { filename: 'Fatura.xml', contentType: 'text/xml' })
    .attach('yevmiyePdf', pdf, 'Yevmiye.pdf').expect(200);
  expect(r.body.data).toMatchObject({ rowId: 'R1', faturaToplami: 10 });
  expect(r.body.data.kalemler[0].evraklar.map((e) => [e.tur, e.dosyaAdi, e.mimeType])).toEqual([
    ['fatura_pdf', 'Fatura.pdf', 'application/pdf'], ['fatura_pdf', 'Ek Fatura.pdf', 'application/pdf'],
    ['fatura_xml', 'Fatura.xml', 'application/xml'], ['yevmiye_pdf', 'Yevmiye.pdf', 'application/pdf']
  ]);
  expect(Object.keys(r.body.data.kalemler[0].evraklar[0]).sort()).toEqual(['_id', 'dosyaAdi', 'fileSize', 'mimeType', 'tur', 'yuklemeTarihi']);
  const proc = await MachineProcess.findOne({ tesvikId: belge._id, rowId: 'R1' }).select(mps.FATURA_EVRAK_OZEL_ALANLARI);
  expect(proc.faturalar[0].evraklar[0].depo).toEqual({ provider: 'local', dosyaYolu: 'ozel-depo-1' });
  expect(JSON.stringify(proc)).not.toContain('ozel-depo');
  expect(JSON.stringify(proc)).not.toContain('fatura-evrak-1');
  const normal = await MachineProcess.findById(proc._id).lean();
  expect(normal.faturalar[0].evraklar[0].depo).toBeUndefined();
  await mps.faturaKalemiGuncelle(proc, yeniKalemId, { tutar: 15 }, { user: personel });
  const guncel = await MachineProcess.findById(proc._id).select(mps.FATURA_EVRAK_OZEL_ALANLARI);
  expect(guncel.faturalar[0].evraklar[0].depo.dosyaYolu).toBe('ozel-depo-1');
  expect(guncel.faturalar[0].evraklar[0].istekId).toBe('fatura-evrak-1');
  expect((await portal.portalVerisi(token)).makineler.yerli[0].kalemler[0].evraklar).toHaveLength(4);
  await request(app).post(yol).field('rowId', 'R1').attach('yevmiyePdf', pdf, 'Sonraki.pdf').expect(200);
  expect(kaydet).toHaveBeenCalledTimes(5);
  await mps.faturaKalemiSil(proc, yeniKalemId, { user: personel });
  expect(sil).toHaveBeenCalledTimes(5);
  expect((await MachineProcess.findById(proc._id)).faturalar).toHaveLength(0);
});

test('geçersiz bağlantı multiparttan önce reddedilir; yanlış alan ve satır yazamaz, aynı belgenin personel kalemi evrak alır', async () => {
  const { kaydet } = sahteDepo();
  const token = await linkUret();
  const yerli = await faturaEkle(token);
  const ithal = await faturaEkle(token, { listType: 'import', rowId: 'I1' });
  const proc = await MachineProcess.findOne({ tesvikId: belge._id, rowId: 'R1' });
  await mps.faturaKalemiEkle(proc, { no: 'PERSONEL-1', tutar: 10 }, { user: personel });
  const personelKalemi = proc.faturalar.find((k) => k.kaynak === 'personel');
  await request(app).post(evrakYolu('kisa', yerli.yeniKalemId)).set('Content-Type', 'multipart/form-data').send('bozuk').expect(404);
  await request(app).post(evrakYolu(token, ithal.yeniKalemId)).field('rowId', 'I1').attach('faturaPdf', pdf, 'Fatura.pdf').expect(400);
  await request(app).post(evrakYolu(token, yerli.yeniKalemId)).field('rowId', 'R1').attach('beyannamePdf', pdf, 'Beyanname.pdf').expect(400);
  await request(app).post(evrakYolu(token, yerli.yeniKalemId)).field('rowId', 'R2').attach('faturaPdf', pdf, 'Fatura.pdf').expect(404);
  expect(kaydet).not.toHaveBeenCalled();
  await request(app).post(evrakYolu(token, personelKalemi.id)).field('rowId', 'R1').attach('faturaPdf', pdf, 'Fatura.pdf').expect(200);
  expect(kaydet).toHaveBeenCalledTimes(1);
});

test('müşteri ithal beyannamesine ve aynı belgenin personel kaydına PDF ekler; farklı belgeye yazamaz', async () => {
  const { kaydet } = sahteDepo();
  const token = await linkUret();
  const { yeniKalemId } = await faturaEkle(token, { listType: 'import', rowId: 'I1', tutarParaBirimi: 'TRY' });
  const proc = await MachineProcess.findOne({ tesvikId: belge._id, rowId: 'I1' });
  await mps.faturaKalemiEkle(proc, { no: 'PERSONEL-ITHAL', tutar: 10 }, { user: personel });
  const personelKalemi = proc.faturalar.find((k) => k.kaynak === 'personel');
  const digerToken = 'baska-firmanin-tokeni-test';
  await Tesvik.collection.insertOne({
    musteriPortal: { token: digerToken }, makineListeleri: { ithal: [{ rowId: 'I1' }] }
  });
  await request(app).post(evrakYolu(digerToken, yeniKalemId)).field('rowId', 'I1')
    .attach('beyannamePdf', pdf, 'Beyanname.pdf').expect(404);
  expect(kaydet).not.toHaveBeenCalled();
  await request(app).post(evrakYolu(token, personelKalemi.id)).field('rowId', 'I1')
    .attach('beyannamePdf', pdf, 'Beyanname.pdf').expect(200);
  expect(kaydet).toHaveBeenCalledTimes(1);
  kaydet.mockClear();

  const yukle = () => request(app).post(evrakYolu(token, yeniKalemId)).field('rowId', 'I1')
    .field('istekId', 'ithal-evrak-1').attach('beyannamePdf', pdf, 'Beyanname.pdf')
    .attach('yurtdisiFaturaPdf', pdf, 'Yurt disi.pdf').attach('yevmiyePdf', pdf, 'Yevmiye.pdf');
  const yanit = await yukle().expect(200);
  const kalem = yanit.body.data.kalemler.find((k) => k._id === yeniKalemId);
  expect(yanit.body.data).toMatchObject({ rowId: 'I1', listType: 'import' });
  expect(kalem.evraklar.map((e) => e.tur)).toEqual(['beyanname_pdf', 'yurtdisi_fatura_pdf', 'yevmiye_pdf']);
  expect(kalem.evraklar.every((e) => e.mimeType === 'application/pdf' && !e.depo && !e.istekId)).toBe(true);
  expect((await yukle().expect(200)).body.data).toEqual(yanit.body.data);
  expect(kaydet).toHaveBeenCalledTimes(3);
  const belgeVerisi = await request(app).get(`/musteri-belge/${token}`).expect(200);
  expect(belgeVerisi.body.data.makineler.ithal[0].kalemler.find((k) => k._id === yeniKalemId).evraklar).toEqual(kalem.evraklar);
});

test('ek dosya biçimi, 10 MiB ve 6 dosya sınırı depolamadan önce uygulanır', async () => {
  const { kaydet } = sahteDepo();
  const token = await linkUret();
  const { yeniKalemId } = await faturaEkle(token);
  const yol = evrakYolu(token, yeniKalemId);
  const istek = () => request(app).post(yol).field('rowId', 'R1');
  await istek().attach('faturaPdf', xml, 'Fatura.pdf').expect(400);
  await istek().attach('faturaXml', Buffer.from('<html>dosya</html>'), 'Fatura.xml').expect(400);
  await istek().attach('yevmiyePdf', pdf, { filename: 'Yevmiye.pdf', contentType: 'image/png' }).expect(400);
  const uzun = Buffer.alloc(EVRAK_BOYUTU + 1);
  pdf.copy(uzun);
  await istek().attach('faturaPdf', uzun, 'Fatura.pdf').expect(400);
  const cok = istek();
  for (let i = 0; i < 7; i += 1) cok.attach('faturaPdf', pdf, `Fatura${i}.pdf`);
  await cok.expect(400);
  expect(kaydet).not.toHaveBeenCalled();
  await istek().attach('faturaPdf', uzun.subarray(0, -1), 'Fatura.pdf').expect(200);
  expect(kaydet).toHaveBeenCalledTimes(1);
});

const evraklar = (govde = pdf) => ({ faturaPdf: [{ originalname: 'Fatura.pdf', mimetype: 'application/pdf', buffer: govde }] });

test('yükleme sırasında kapatılan link kayıt yapmaz ve depolanan dosyayı temizler', async () => {
  const { sil, kaydet } = sahteDepo();
  const token = await linkUret();
  const { yeniKalemId } = await faturaEkle(token);
  kaydet.mockImplementationOnce(async () => {
    await portal.linkKapat('Tesvik', belge._id);
    return { provider: 'local', dosyaYolu: 'kapatilan-link' };
  });
  await expect(portal.firmaFaturaEvrakiYukle(token, yeniKalemId, { rowId: 'R1' }, evraklar())).rejects.toMatchObject({ status: 404 });
  expect(sil).toHaveBeenCalledWith({ provider: 'local', dosyaYolu: 'kapatilan-link' });
  const p = await MachineProcess.findOne({ tesvikId: belge._id, rowId: 'R1' });
  expect(p.faturalar[0].evraklar).toHaveLength(0);
});

test('eşzamanlı aynı yükleme kimliği yalnız bir kez kaydedilir; boşta kalan kopya silinir', async () => {
  const { sil, kaydet } = sahteDepo();
  const token = await linkUret();
  const { yeniKalemId } = await faturaEkle(token);
  const orijinal = mps.faturaEvraklariniEkle;
  let baslat;
  const birlikte = new Promise((resolve) => { baslat = resolve; });
  let hazir = 0;
  const ekle = jest.spyOn(mps, 'faturaEvraklariniEkle').mockImplementation(async (...args) => {
    hazir += 1;
    if (hazir === 2) baslat();
    await birlikte;
    return orijinal(...args);
  });
  const istek = { rowId: 'R1', istekId: 'es-zamanli-istek' };
  const yukle = (girdi = evraklar()) => portal.firmaFaturaEvrakiYukle(token, yeniKalemId, istek, girdi);
  const [ilk, tekrar] = await Promise.all([yukle(), yukle()]);
  expect(ilk.kalemler[0].evraklar).toHaveLength(1);
  expect(tekrar.kalemler[0].evraklar).toEqual(ilk.kalemler[0].evraklar);
  expect(ekle).toHaveBeenCalledTimes(2);
  expect(sil).toHaveBeenCalledTimes(1);
  expect(await yukle()).toEqual(ilk);
  await expect(yukle(evraklar(Buffer.concat([pdf, Buffer.from('değişti')])))).rejects.toMatchObject({ status: 409 });
  expect(kaydet).toHaveBeenCalledTimes(2);
});

test('yazım yanıtı kaybolduğunda kayıtlı dosyanın depo kopyası silinmez', async () => {
  const { sil } = sahteDepo();
  const token = await linkUret();
  const { yeniKalemId } = await faturaEkle(token);
  const orijinal = mps.faturaEvraklariniEkle;
  jest.spyOn(mps, 'faturaEvraklariniEkle').mockImplementationOnce(async (...args) => {
    await orijinal(...args);
    throw new Error('Yazım yanıtı kayboldu');
  });
  const sonuc = await portal.firmaFaturaEvrakiYukle(token, yeniKalemId, { rowId: 'R1' }, evraklar());
  expect(sonuc.kalemler[0].evraklar).toHaveLength(1);
  expect(sil).not.toHaveBeenCalled();
});
