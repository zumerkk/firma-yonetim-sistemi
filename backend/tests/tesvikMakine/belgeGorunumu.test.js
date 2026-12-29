// Müşteri bağlantısı oluşturulmamış olsa bile personel aynı onaylı belgeyi okur.
const ctrl = require('../../controllers/tesvikMakineController');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const OecdKategori = require('../../models/OecdKategori');
const OecdKod4Haneli = require('../../models/OecdKod4Haneli');
const { belgeGorunumu } = require('../../services/musteriPortal/portalService');

const tesvikId = '0123456789abcdef01234567';
const yanit = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

test('PDF onay ve muafiyet alanlarını alır, iç karar notları ve revizyon sebebi gizli kalır', () => {
  const tarih = new Date('2026-12-10');
  const belge = belgeGorunumu({
    revizyonlar: [{ revizyonTarihi: tarih, revizyonSebebi: 'özel' }],
    makineListeleri: {
      yerli: [{ kdvIstisnasi: 'EVET', finansalKiralamaMi: 'HAYIR',
        karar: { kararTarihi: tarih, kararDurumu: 'onay', kararNotu: 'özel' } }],
      ithal: [{ toplamTutarFobTl: 123, gumrukVergisiMuafiyeti: 'EVET', kdvMuafiyeti: 'HAYIR',
        karar: { kararTarihi: tarih, kararDurumu: 'red', kararNotu: 'özel' } }]
    }
  });
  expect(belge.sonRevizeTarihi).toEqual(tarih);
  expect(belge.makineListeleri.yerli[0]).toEqual({
    kdvIstisnasi: 'EVET', finansalKiralamaMi: 'HAYIR', karar: { kararTarihi: tarih }
  });
  expect(belge.makineListeleri.ithal[0]).toEqual({
    toplamTutarFobTl: 123, gumrukVergisiMuafiyeti: 'EVET', kdvMuafiyeti: 'HAYIR'
  });
  expect(JSON.stringify(belge)).not.toContain('özel');
});

function sorgu(Model, veri) {
  const zincir = {
    select: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(veri)
  };
  jest.spyOn(Model, 'findOne').mockReturnValue(zincir);
  return zincir;
}

afterEach(() => jest.restoreAllMocks());

test.each([['Tesvik', Tesvik], ['YeniTesvik', YeniTesvik]])('%s onaylı verileri müşteriyle aynı kapsamda gösterir', async (tesvikModel, Model) => {
  const kayit = {
    firma: { tamUnvan: 'Örnek AŞ', yabanciSermayeli: true, vergiNoTC: 'özel' },
    yatirimBilgileri: { yatirimKonusu: '1234', oecdKategori: 'OECD_001' },
    ozelNotlar: ['özel'], musteriPortal: { token: 'özel' },
    makineListeleri: { yerli: [
      { siraNo: 3, adiVeOzelligi: 'Pres' },
      { siraNo: 2, silinmeTarihi: new Date() },
      { siraNo: 1, adiVeOzelligi: 'CNC', not: 'özel' }
    ] }
  };
  const istek = sorgu(Model, kayit);
  sorgu(OecdKategori, { aciklama: 'Yüksek' });
  sorgu(OecdKod4Haneli, { tanim: 'İmalat' });
  const res = yanit();
  await ctrl.getCertificateView({ params: { tesvikModel, tesvikId } }, res);
  expect(Model.findOne).toHaveBeenCalledWith({ _id: tesvikId, aktif: true });
  expect(istek.populate).toHaveBeenCalledWith('firma', 'tamUnvan yabanciSermayeli');
  expect(res.json).toHaveBeenCalledWith({ success: true, data: {
    belge: belgeGorunumu(kayit),
    etiketler: { oecd: 'Yüksek', konu: tesvikModel === 'YeniTesvik' ? 'İmalat' : '' }
  } });
  const { belge } = res.json.mock.calls[0][0].data;
  expect(belge.makineListeleri.yerli.map((s) => s.siraNo)).toEqual([1, 3]);
  expect(JSON.stringify(belge)).not.toContain('özel');
});

test.each([
  ['Tesvik', 'gecersiz', 404], ['Tesvik', tesvikId, 404], ['Hatali', tesvikId, 400]
])('geçersiz veya kaldırılmış kayıt açılmaz (%s, %s)', async (tesvikModel, id, durum) => {
  sorgu(Tesvik, null);
  const res = yanit();
  await ctrl.getCertificateView({ params: { tesvikModel, tesvikId: id } }, res);
  expect(res.status).toHaveBeenCalledWith(durum);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
});
