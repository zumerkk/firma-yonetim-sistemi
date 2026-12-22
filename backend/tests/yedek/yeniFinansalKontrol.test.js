const { finansalKontrol } = require('../../utils/yeniFinansalKontrol');

test('yalnız 6 ile başlayan yeni belgeleri inceler, sıfır dışı ve belirsiz tutarları ayrı ayrı bildirir', () => {
  const belge = (belgeNo, bina, et) => ({
    belgeYonetimi: { belgeNo },
    maliHesaplamalar: { binaInsaatGideri: { yardimciBinaGideri: bina }, yatirimHesaplamalari: { et } }
  });
  const kayitlar = [
    belge('500001', 10, 20), belge(' 600001 ', '0,00', '0.00'), belge(600002, -5, '1.234,50'),
    belge('600003', 'belirsiz', 0), belge('', 1, 2),
    { belgeNo: '600004', finansalBilgiler: { digerYatirimHarcamalari: { yardimciIslMakTeçGid: '5' } } },
    { belgeNo: '600005', maliHesaplamalar: { binaInsaatGideri: { yardimciBinaGideri: 0, yardimciIsBinaVeTesisleri: 3 } } },
    { belgeNo: '600006', maliHesaplamalar: { binaInsaatGideri: { so: 12 } } }
  ];
  const once = JSON.stringify(kayitlar);
  expect(finansalKontrol(kayitlar)).toEqual({
    taranan: 6, numarasiz: 1, yardimciBina: 3, yardimciMakine: 2, eskiIdare: 1, incelemeGereken: 5,
    belgeler: [
      { belgeNo: '600002', bina: true, makine: true, eskiIdare: false },
      { belgeNo: '600003', bina: true, makine: false, eskiIdare: false },
      { belgeNo: '600004', bina: false, makine: true, eskiIdare: false },
      { belgeNo: '600005', bina: true, makine: false, eskiIdare: false },
      { belgeNo: '600006', bina: false, makine: false, eskiIdare: true }
    ]
  });
  expect(JSON.stringify(kayitlar)).toBe(once);
  expect(() => finansalKontrol(null)).toThrow();
});
