const YeniTesvik = require('../../models/YeniTesvik');
const { yeniFinansEtkin, finansalKayitUygun, yeniFinansiAktar } = require('../../utils/yeniFinansalAlanlar');

const ilkAyar = process.env.REACT_APP_YENI_FINANSAL_ALANLAR;
afterEach(() => {
  if (ilkAyar === undefined) delete process.env.REACT_APP_YENI_FINANSAL_ALANLAR;
  else process.env.REACT_APP_YENI_FINANSAL_ALANLAR = ilkAyar;
});

const belge = () => ({
  belgeYonetimi: { belgeNo: '6001' },
  maliHesaplamalar: {
    binaInsaatGideri: { anaBinaGideri: 11, yardimciBinaVeTesisleri: 13, idareBinalari: 15.25 },
    yatirimHesaplamalari: { eu: 2, ev: 3, ew: 4, ex: 5, faizKarPayi: 6.25, kurFarki: 7.5, maddiOlmayanVarlik: 8, ey: 9 }
  }
});

test('yeni mali alanlar varsayılan olarak 6 ile başlayan belgelerde etkin ve kapatılabilir', () => {
  delete process.env.REACT_APP_YENI_FINANSAL_ALANLAR;
  expect(finansalKayitUygun(belge())).toBe(true);
  expect(yeniFinansEtkin('5001')).toBe(false);
  expect(yeniFinansEtkin('')).toBe(false);
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'false';
  expect(finansalKayitUygun(belge())).toBe(false);
});

test('istemci eski alanları silemez', () => {
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'true';
  expect(finansalKayitUygun(belge())).toBe(true);
  expect(yeniFinansEtkin('5001')).toBe(false);
  const eski = { maliHesaplamalar: { yatirimHesaplamalari: { et: 1 } } };
  expect(finansalKayitUygun(belge(), eski)).toBe(false);
  expect(finansalKayitUygun(eski, belge())).toBe(false);
  expect(finansalKayitUygun(belge(), { maliHesaplamalar: { binaInsaatGideri: { yardimciBinaGideri: 20 } } })).toBe(false);
  expect(finansalKayitUygun({ belgeYonetimi: { belgeNo: '5001' } }, belge())).toBe(false);
});

test('yeni belgede kalemler Mongo şemasında korunur ve iki kez hesaplandığında toplamlar değişmez', () => {
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'true';
  const yeni = new YeniTesvik(belge());
  yeni.updateMaliHesaplamalar();
  yeni.updateMaliHesaplamalar();
  const mali = yeni.toObject().maliHesaplamalar;
  expect(mali.binaInsaatGideri.toplamBinaGideri).toBe(39.25);
  expect(mali.yatirimHesaplamalari.ez).toBe(44.75);
  expect(mali.toplamSabitYatirim).toBe(84);
});

test('Excel ve ekran görüntüsü alanları ayrışır ve ET ile çakışırsa aktarım durur', () => {
  const mali = {
    maliyetlenen: { sn: 10 }, makinaTechizat: { toplamMakina: 20 },
    binaInsaatGideri: { anaBinaGideri: 1, yardimciBinaGideri: 2 },
    yatirimHesaplamalari: { ex: 3, ey: 4 }
  };
  const ek = { idareBinalari: 5, faizKarPayi: 6.25, kurFarki: 7.5, maddiOlmayanVarlik: 8 };
  yeniFinansiAktar(mali, ek);
  expect(mali.binaInsaatGideri).toEqual({ anaBinaGideri: 1, yardimciBinaVeTesisleri: 2, idareBinalari: 5, toplamBinaGideri: 8 });
  expect(mali.yatirimHesaplamalari.ez).toBe(28.75);
  expect(mali.toplamSabitYatirim).toBe(66.75);
  mali.yatirimHesaplamalari.et = 1;
  expect(() => yeniFinansiAktar(mali, ek)).toThrow(/Yardımcı işletme/);
});

test('revizyon XLSX dosyasında ayrı bina ve yeni gider tutarları aynı başlıklarda kalır', async () => {
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'true';
  const ExcelJS = require('exceljs');
  const mongoose = require('mongoose');
  const Activity = require('../../models/Activity');
  const { exportRevizyonExcel } = require('../../controllers/yeniTesvikController');
  const kayit = { ...belge(), _id: new mongoose.Types.ObjectId(), tesvikId: 'FIN-6001', createdAt: new Date(), firmaId: 'A001' };
  const sonuc = { ...belge(), _id: kayit._id };
  sonuc.maliHesaplamalar.yatirimHesaplamalari.kurFarki = 12.56;
  const belgeVeri = { ...kayit, revizyonlar: [{ revizyonNo: 1, revizyonTarihi: new Date(),
    degisikenAlanlar: [], veriSnapshot: { oncesi: kayit, sonrasi: sonuc } }] };
  const query = value => ({ populate() { return this; }, sort() { return this; }, lean: async () => value });
  jest.spyOn(YeniTesvik, 'findOne').mockReturnValue(query(belgeVeri));
  jest.spyOn(Activity, 'find').mockReturnValue(query([]));
  jest.spyOn(Activity, 'logActivity').mockResolvedValue({});
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn(), send: jest.fn() };
  try {
    await exportRevizyonExcel({ params: { id: String(kayit._id) }, query: {},
      user: { _id: new mongoose.Types.ObjectId(), rol: 'admin' }, get: () => 'jest' }, res);
    expect(res.send).toHaveBeenCalledTimes(1);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.send.mock.calls[0][0]);
    const sheet = wb.worksheets[0];
    const baslik = sheet.getRow(4).values;
    const oku = (ad, satir = 5) => sheet.getCell(satir, baslik.indexOf(ad)).value;
    expect(oku('Yardımcı İş. Bina ve Tesisleri')).toBe(13);
    expect(oku('İdare Binaları')).toBe(15.25);
    expect(oku('Faiz ve Kâr Payı Giderleri')).toBe(6.25);
    expect(oku('Kur Farkı Giderleri')).toBe(7.5);
    expect(oku('Kur Farkı Giderleri', 6)).toBe(12.56);
    expect(oku('Maddi Olmayan Duran Varlık (Marka, Lisans, Know-How vb.) Giderleri')).toBe(8);
  } finally { jest.restoreAllMocks(); }
});
