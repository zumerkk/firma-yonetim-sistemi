jest.mock('../../services/tesvikMakine/mailTemplateProvider', () => ({
  resolveTemplate: async () => ({ subjectTemplate: '{belgeNo}', bodyTemplate: '{uploadLink}' })
}));
jest.mock('../../services/tesvikMakine/mailService', () => ({ isConfigured: () => false }));

const ExcelJS = require('exceljs');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const resolver = require('../../services/tesvikMakine/certificateResolver');
const araKontrol = require('../../services/tesvikMakine/araKontrolService');

afterEach(() => jest.restoreAllMocks());

test.each([['Tesvik', Tesvik], ['YeniTesvik', YeniTesvik]])(
  '%s ara kontrol önizlemesi silinen makineleri saymaz ve Excel yalnız aktif yerli makineleri sıralar',
  async (tesvikModel, Model) => {
    const silinen = { siraNo: 1, adiVeOzelligi: 'Silinen', silinmeTarihi: new Date('2026-12-01') };
    const belge = {
      belgeYonetimi: { belgeNo: '600001' },
      araKontrol: { uploadToken: 'test' },
      makineListeleri: {
        yerli: [{ siraNo: 10, adiVeOzelligi: 'Pres' }, silinen, { siraNo: 2, adiVeOzelligi: 'Torna' }],
        ithal: [silinen, { siraNo: 3, adiVeOzelligi: 'İthal' }]
      }
    };
    jest.spyOn(resolver, 'loadCertificate').mockResolvedValue(belge);
    jest.spyOn(Model, 'findById').mockReturnValue({ select: () => ({ lean: async () => belge }) });
    const taslak = await araKontrol.composeAraKontrol({ tesvikModel, tesvikId: 'test', ekVar: true });
    expect(taslak).toMatchObject({ yerliSayisi: 2, ithalSayisi: 1 });
    const { buffer } = await araKontrol.buildMakineListesiXlsx(tesvikModel, 'test');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const tablo = wb.worksheets[0];
    expect(tablo.rowCount).toBe(3);
    expect(tablo.getColumn(3).values.slice(2)).toEqual(['Torna', 'Pres']);
  }
);
