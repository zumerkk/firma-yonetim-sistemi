const { HARCAMA_KATEGORILERI } = require('../../constants/harcama');
const { gerceklesmeyiHesapla } = require('../../services/tesvikMakine/gerceklesmeService');
const { ekle, firmaKalemiEkle } = require('../../services/tesvikMakine/harcamaService');

const kalem = (kategori, altKategori, tutar) => ({ kategori, altKategori, tutar });
const ozet = (...kalemler) => gerceklesmeyiHesapla({ makineListeleri: {} }, [], kalemler);

test('arazi, bina ve diğer giderler kendi kur farklarını bir kez toplar, özet ile giriş türleri örtüşür', () => {
  const veri = ozet(kalem('arazi', 'arazi', 100.5), kalem('arazi', 'kurFarki', 2.10),
    kalem('diger', 'kurFarki', 0.2), kalem('bina', 'kurFarki', 3.15), kalem('bina', 'kurFarki', 1));
  expect(veri.gruplar.map((g) => g.toplam)).toEqual([102.6, 4.15, 0.2]);
  expect(veri).toMatchObject({ toplam: 106.95, kurFarki: 6.45 });
  expect(veri.gruplar[0].satirlar[0].etiket).toBe('Arazi Giderleri');
  for (const { id, satirlar } of veri.gruplar) {
    expect(satirlar.map(s => s.id).sort()).toEqual(HARCAMA_KATEGORILERI[id].altKategoriler.map(k => k.id).sort());
    expect(satirlar.filter(s => s.etiket === 'Kur Farkı Giderleri')).toHaveLength(1);
  }
});

test.each([['bina', 'yerAltiGalerileri'], ['diger', 'harcamaBelgesi']])(
  '%s kaldırılan türleri yeni kayıtta reddeder, geçmiş faturaları ve tutarlarını korur', (kategori, altKategori) => {
    const veri = { ...kalem(kategori, altKategori, 1.23), giren: 'Örnek' };
    expect(() => ekle({}, veri, {})).toThrow('gider türü');
    expect(() => firmaKalemiEkle({}, veri)).toThrow('gider türü');
    expect(ozet(veri)).toMatchObject({ toplam: 1.23, kalemler: [{ tutar: 1.23 }] });
    expect(ozet(veri).gruplar.find(g => g.id === kategori).satirlar).toContainEqual(
      expect.objectContaining({ id: 'eskiGiderler', tutar: 1.23 }));
    expect(ozet().gruplar.flatMap(g => g.satirlar.map(s => s.id))).not.toContain(altKategori);
  });
