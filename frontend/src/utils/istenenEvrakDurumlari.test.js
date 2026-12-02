import { istenenEvrakDurumlari } from './istenenEvrakDurumlari';

const evrak = (i, ek = {}) => ({ _id: `evrak-${i}`, ad: `Evrak ${i}`, zorunlu: true, ...ek });
const dosya = (i, ek = {}) => ({ istenenEvrakId: `evrak-${i}`, yuklemeTarihi: '2026-12-02T10:00:00Z', ...ek });

test('on iki istenen evrakın dokuzu geldiğinde yinelenen ve istenmeyen dosyalar boş üçünü kapatmaz', () => {
  const istenen = Array.from({ length: 12 }, (_, i) => evrak(i + 1));
  const gelen = [...Array.from({ length: 9 }, (_, i) => dosya(i + 1)), dosya(1), dosya(1), dosya(99)];
  const durumlar = istenenEvrakDurumlari(istenen, gelen);
  expect(durumlar.filter(({ dosyaGeldi }) => dosyaGeldi)).toHaveLength(9);
  expect(durumlar.filter(({ dosyaGeldi }) => !dosyaGeldi).map(({ evrak: e, sira }) => [sira, e.ad]))
    .toEqual([[10, 'Evrak 10'], [11, 'Evrak 11'], [12, 'Evrak 12']]);
});

test('mailde istenmeyen ve silinmiş satır sayılmaz, son dosyası silinen istenen evrak boş kalır', () => {
  const durumlar = istenenEvrakDurumlari([evrak(1, { geldiMi: true }), evrak(2, { zorunlu: false }), { ad: '   ' }], [dosya(2), dosya(3)]);
  expect(durumlar).toHaveLength(1);
  expect(durumlar[0]).toMatchObject({ evrak: { _id: 'evrak-1' }, dosyaGeldi: false });
});

test('eksik veya hatalı evrak tekrar istendiği andan sonraki yükleme ile karşılanır', () => {
  const istenen = [evrak(1, { tekrarIstemeTarihi: '2026-12-02T10:00:00Z' })];
  const eskiDosyalar = [dosya(1, { yuklemeTarihi: '2026-12-02T09:00:00Z' }), dosya(1), dosya(1, { yuklemeTarihi: null })];
  expect(istenenEvrakDurumlari(istenen, eskiDosyalar)[0].dosyaGeldi).toBe(false);
  expect(istenenEvrakDurumlari(istenen, [...eskiDosyalar, dosya(1, { yuklemeTarihi: '2026-12-02T10:00:01Z' })])[0].dosyaGeldi).toBe(true);
});

test('yükleyememe notu dosya sayılmaz; eski not tekrar istemeyi karşılamaz', () => {
  const istenen = [
    evrak(1, { yuklenememeNedeni: 'Belge henüz hazırlanmadı.', nedenBildirimTarihi: '2026-12-02T11:00:00Z', geldiMi: true }),
    evrak(2, { yuklenememeNedeni: 'Eski not', nedenBildirimTarihi: '2026-12-02T09:00:00Z', tekrarIstemeTarihi: '2026-12-02T10:00:00Z' })
  ];
  const durumlar = istenenEvrakDurumlari(istenen, []);
  expect(durumlar.map(({ dosyaGeldi, nedenBildirildi }) => [dosyaGeldi, nedenBildirildi])).toEqual([[false, true], [false, false]]);
});

test('boş veri ve kimliği olmayan yeni satır dosyaya yanlış eşleşmez', () => {
  expect(istenenEvrakDurumlari(null, null)).toEqual([]);
  expect(istenenEvrakDurumlari([{ ad: 'Yeni Evrak' }], [{}])[0]).toMatchObject({ dosyaGeldi: false, nedenBildirildi: false });
});
