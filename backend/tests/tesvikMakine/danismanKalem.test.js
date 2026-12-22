const mongoose = require('mongoose');
const AdmZip = require('adm-zip');
const ExcelJS = require('exceljs');
const MachineProcess = require('../../models/MachineProcess');
const MachineProcessLog = require('../../models/MachineProcessLog');
const HarcamaKalemi = require('../../models/HarcamaKalemi');
const Tesvik = require('../../models/Tesvik');
const { makineKaleminiKaydet } = require('../../services/tesvikMakine/faturaEvrakService');
const { evrakliKaydet } = require('../../services/tesvikMakine/harcamaService');
const depo = require('../../services/tesvikMakine/faturaEvrakDeposu');
const { hazirla } = require('../../services/tesvikMakine/gerceklesenIndirmeService');

const belge = { tesvikModel: 'Tesvik', tesvikId: new mongoose.Types.ObjectId() };
const user = { _id: new mongoose.Types.ObjectId(), adSoyad: 'Danışman' };
const veri = { no: 'FT-01', tutar: 123, tarih: '2026-10-08', istekId: 'ornek-istek-001' };
const giderler = [['arazi', 'arazi'], ['bina', 'anaBina'], ['diger', 'montaj']];
const sorgu = (veri) => ({
  select() { return this; }, sort() { return this; }, schemaLevelProjections() { return this; },
  lean: async () => veri
});
afterEach(() => jest.restoreAllMocks());

test.each(['local', 'import'])('%s danışman ek olmadan kaydeder, tekrarda çift kalem oluşmaz, müşteri için evraklar zorunlu kalır', async (listType) => {
  const proc = new MachineProcess({ ...belge, listType, rowId: 'r1' });
  let kayit = proc.toObject();
  jest.spyOn(MachineProcess, 'findById').mockImplementation(() => ({ select: () => MachineProcess.hydrate(kayit) }));
  jest.spyOn(MachineProcess, 'findOneAndUpdate').mockImplementation(async (_, { $set }) => {
    kayit = { ...kayit, ...$set };
    return MachineProcess.hydrate(kayit);
  });
  jest.spyOn(MachineProcessLog, 'create').mockResolvedValue({});
  jest.spyOn(Tesvik, 'findById').mockReturnValue(sorgu(null));

  const giris = { proc, girdi: veri, kim: { user } };
  const { kalemId } = await makineKaleminiKaydet(giris);
  const ilkTarih = proc.faturalar.id(kalemId).girisTarihi;
  await makineKaleminiKaydet(giris);
  expect(proc.faturalar).toHaveLength(1);
  expect(proc.toJSON().faturalar[0]).not.toHaveProperty('istekOzeti');
  expect(proc.faturalar[0].evraklar).toHaveLength(0);
  await expect(makineKaleminiKaydet({ ...giris, girdi: { ...veri, tutar: 456 } })).rejects.toMatchObject({ status: 409 });
  const duzelt = { proc, duzenle: true, kalemId, girdi: { tutar: 456, zorunluEvrak: false, user } };
  await expect(makineKaleminiKaydet({ ...duzelt, kim: {} })).rejects.toMatchObject({ code: 'ZORUNLU_EVRAK_EKSIK' });
  await makineKaleminiKaydet({ ...duzelt, kim: { user } });
  expect(proc.faturalar[0]).toMatchObject({ tutar: 456, kaynak: 'personel', girisTarihi: ilkTarih });
  expect(proc.invoiceRealizedValue).toBe(456);
});

test.each(giderler)('%s danışman evraksız veya tek ekle kaydeder, firma gövdeden muafiyet alamaz', async (kategori, altKategori) => {
  const govde = { ...veri, kategori, altKategori, kaynak: 'personel', user, zorunluEvrak: false };
  jest.spyOn(HarcamaKalemi, 'init').mockResolvedValue();
  jest.spyOn(HarcamaKalemi, 'create').mockImplementation(async (doc) => new HarcamaKalemi(doc));
  jest.spyOn(depo, 'kaydet').mockResolvedValue({ provider: 'local', dosyaYolu: 'test.pdf' });
  await expect(evrakliKaydet({ belge, govde })).rejects.toMatchObject({ code: 'ZORUNLU_EVRAK_EKSIK' });
  const bos = await evrakliKaydet({ belge, govde, user });
  expect(bos.kaynak).toBe('personel');
  expect(bos.evraklar).toHaveLength(0);
  const pdf = { mimetype: 'application/pdf', originalname: 'test.pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') };
  const tek = await evrakliKaydet({ belge, govde: { ...govde, istekId: 'ornek-istek-002' }, user, dosyalar: { yevmiyePdf: [pdf] } });
  expect(tek.evraklar.map((e) => e.tur)).toEqual(['yevmiye_pdf']);
  await expect(evrakliKaydet({ belge, govde, user, dosyalar: { faturaXml: [pdf] } })).rejects.toMatchObject({ code: 'FATURA_EVRAK_TURU' });
  expect(depo.kaydet).toHaveBeenCalledTimes(1);
});

test.each([['local', null], ['import', null], ...giderler])('%s arşivindeki kayıt ve kaynak yan yanadır, Excel tarih sütunu filtrelenir', async (liste, altKategori) => {
  const satirlar = [{ rowId: 'r1', siraNo: 1 }];
  const cert = { _id: belge.tesvikId, belgeYonetimi: { belgeNo: '600001' }, makineListeleri: { yerli: satirlar, ithal: satirlar } };
  jest.spyOn(Tesvik, 'findById').mockReturnValue(sorgu(cert));
  const tarihAlani = altKategori ? 'createdAt' : 'girisTarihi';
  const kayitlar = [
    { ...veri, altKategori, kaynak: 'firma', [tarihAlani]: new Date('2026-12-20T20:59:59.000Z') },
    { ...veri, altKategori, kaynak: 'personel', [tarihAlani]: new Date('2026-12-20T21:00:02.000Z') },
    { ...veri, altKategori }
  ];
  jest.spyOn(HarcamaKalemi, 'find').mockReturnValue(sorgu(kayitlar));
  jest.spyOn(MachineProcess, 'find').mockReturnValue(sorgu([{ rowId: 'r1', listType: liste, faturalar: kayitlar }]));
  const arsiv = await hazirla({ ...belge, liste });
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new AdmZip(arsiv.dosyaYolu).readFile('Gerceklesen-Liste.xlsx'));
    const ws = wb.getWorksheet('Gerçekleşen Liste');
    const basliklar = ws.getRow(1).values;
    const tarih = basliklar.indexOf('Kayıt Tarihi ve Saati');
    expect(basliklar[tarih + 1]).toEqual('Kayıt Kaynağı');
    expect(basliklar).toContain(liste === 'import' ? 'Beyanname No' : 'Fatura No');
    expect(ws.autoFilter).toEqual('A1:' + ws.getCell(4, tarih + 1).address);
    const hucreler = [2, 3, 4].map((r) => ws.getCell(r, tarih));
    expect(hucreler[0].type).toBe(ExcelJS.ValueType.Date);
    expect(hucreler[0].numFmt).toBe('dd.mm.yyyy hh:mm:ss');
    expect(hucreler.map((c) => c.value?.toISOString())).toEqual(['2026-12-20T23:59:59.000Z', '2026-12-21T00:00:02.000Z', undefined]);
    expect([2, 3, 4].map((r) => ws.getCell(r, tarih + 1).value || '')).toEqual(['Müşteri', 'Danışman', '']);
  } finally { await arsiv.temizle(); }
});
