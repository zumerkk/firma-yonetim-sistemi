import { yapistirilanMakineSatiri } from './hizliMakineYapistirma';

test('S.Tarih gün ve ayı korur, bozuk metin mevcut tarihi değiştirmez, boş hücre temizler', () => {
  const onceki = { rowId: 'a', silinmeTarihi: '2026-12-10' };
  const yapistir = (metin) => yapistirilanMakineSatiri(onceki, [metin], [{ key: 'silinmeTarihi', type: 'date' }], 0, Number);
  expect(yapistir('01.12.2026')).toEqual({ rowId: 'a', silinmeTarihi: '2026-12-01' });
  expect(yapistir('31.02.2026')).toEqual(onceki);
  expect(yapistir('')).toEqual({ rowId: 'a', silinmeTarihi: null });
});
