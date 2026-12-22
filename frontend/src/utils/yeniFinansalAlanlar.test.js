import { finansalBolumleri } from './belgeFinansal';
import { digerHarcamalariForma, digerHarcamalariKayda, yeniFinansalAlanlar } from './digerHarcamalar';

const ilkAyar = process.env.REACT_APP_YENI_FINANSAL_ALANLAR;
afterEach(() => {
  if (ilkAyar === undefined) delete process.env.REACT_APP_YENI_FINANSAL_ALANLAR;
  else process.env.REACT_APP_YENI_FINANSAL_ALANLAR = ilkAyar;
});

test('yeni mali alanlar varsayılan olarak 6 ile başlayan yeni belgelerde etkin ve kapatılabilir', () => {
  delete process.env.REACT_APP_YENI_FINANSAL_ALANLAR;
  expect(yeniFinansalAlanlar('yeni', '6001')).toBe(true);
  expect(yeniFinansalAlanlar('yeni', '')).toBe(false);
  expect(yeniFinansalAlanlar('yeni', '5001')).toBe(false);
  expect(yeniFinansalAlanlar('eski', '6001')).toBe(false);
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'false';
  expect(yeniFinansalAlanlar('yeni', '6001')).toBe(false);
});

test('yalnız 6 ile başlayan ve eski kalemleri boş yeni belgeler değişir', () => {
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'true';
  expect(yeniFinansalAlanlar('yeni', ' 6001', 0, 0)).toBe(true);
  expect(yeniFinansalAlanlar('eski', '6001')).toBe(false);
  expect(yeniFinansalAlanlar('yeni', '5001')).toBe(false);
  expect(yeniFinansalAlanlar('yeni', '6001', 1)).toBe(false);
  expect(yeniFinansalAlanlar('yeni', '6001', 0, 0.01)).toBe(false);
});

test('yeni kalemler sıralı, kuruşlarıyla kaydedilir ve ekran / PDF / Excel toplamlarına bir kez girer', () => {
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'true';
  const giderler = { eu: 2, ev: 3, ew: 4, ex: 5, faizKarPayi: 6.25, kurFarki: 7.5, maddiOlmayanVarlik: 8, ey: 9 };
  const form = digerHarcamalariForma(giderler, true);
  expect(digerHarcamalariKayda(form, true)).toEqual({ ...giderler, ez: 44.75 });
  const belge = {
    belgeYonetimi: { belgeNo: '6001' },
    maliHesaplamalar: {
      binaInsaatGideri: { anaBinaGideri: 10, yardimciBinaVeTesisleri: 20, idareBinalari: 30 },
      yatirimHesaplamalari: giderler
    }
  };
  const { sol } = finansalBolumleri(belge, 'yeni');
  expect(sol[1].satirlar.slice(1).map(s => s.deger)).toEqual([10, 20, 30, 60]);
  expect(sol[2].satirlar.map(s => s.deger)).toEqual([2, 3, 4, 5, 6.25, 7.5, 8, 9, 44.75]);
  expect(sol[3].satirlar[0].deger).toBe(104.75);
});

test('dolu birleşik bina ve ET verisi gizlenmez veya yeni alanlara taşınmaz', () => {
  process.env.REACT_APP_YENI_FINANSAL_ALANLAR = 'true';
  const { sol } = finansalBolumleri({ belgeYonetimi: { belgeNo: '6101' }, maliHesaplamalar: {
    binaInsaatGideri: { yardimciBinaGideri: 100 }, yatirimHesaplamalari: { et: 0.25 }
  } }, 'yeni');
  expect(sol[1].satirlar[2]).toMatchObject({ etiket: 'Yardımcı işletmeler ve idare binaları', deger: 100 });
  expect(sol[2].satirlar[0]).toMatchObject({ etiket: 'Yardımcı işletme makine teçhizat giderleri', deger: 0.25 });
});
