const { evrakTalepDurumu, evrakTalepOzeti, evrakTalepYanitlari } = require('../../utils/evrakTalepDurumu');

const once = new Date('2026-01-01T10:00:00Z');
const esik = new Date('2026-01-02T10:00:00Z');
const sonra = new Date('2026-01-03T10:00:00Z');
const talep = (extra = {}) => ({ aktif: true, evrakTalepYayinda: true, evrakTalepYayinSurumu: 1,
  istenenEvraklar: [{ _id: 'a', ad: 'Fatura', zorunlu: true }], yuklenenEvraklar: [], ...extra });

test.each([undefined, '', '   ', '\n\t'])('boş açıklama gönderime hazır sayılmaz (%p)', (neden) => {
  const t = talep({ istenenEvraklar: [{ _id: 'a', ad: 'Fatura', yuklenememeNedeni: neden }] });
  expect(evrakTalepDurumu(t)).toMatchObject({ gonderimeHazir: false, eksikEvraklar: ['Fatura'], tamamlanma: { gelen: 0, istenen: 1, oran: 0 } });
});

test.each([undefined, once, esik])('tekrar istemeden önceki veya tarihsiz açıklama geçersizdir (%p)', (tarih) => {
  const t = talep({ istenenEvraklar: [{ _id: 'a', ad: 'Fatura', yuklenememeNedeni: 'Kaydedilmiş not', nedenBildirimTarihi: tarih, tekrarIstemeTarihi: esik }] });
  expect(evrakTalepYanitlari(t)[0]).toMatchObject({ dosyaGeldi: false, aciklamaGecerli: false });
  expect(evrakTalepOzeti(t).gonderimeHazir).toBe(false);
});

test('tekrar istemeden sonraki açıklama yanıt sayılır; dosya ilerlemesi değişmez', () => {
  const t = talep({ istenenEvraklar: [{ _id: 'a', ad: 'Fatura', yuklenememeNedeni: '  Belge temin edilemiyor.  ', nedenBildirimTarihi: sonra, tekrarIstemeTarihi: esik }],
    yuklenenEvraklar: [{ istenenEvrakId: 'a', yuklemeTarihi: once }] });
  expect(evrakTalepYanitlari(t)[0]).toMatchObject({ dosyaGeldi: false, aciklamaGecerli: true });
  expect(evrakTalepOzeti(t)).toMatchObject({ gonderimeHazir: true, gonderildi: false, tamamlanma: { gelen: 0, istenen: 1, oran: 0 } });
});

test('güncel dosya boş veya eski açıklamadan bağımsız geçerlidir; kopya dosyalar tek yuvadır', () => {
  const t = talep({ istenenEvraklar: [{ _id: 'a', ad: 'Fatura', yuklenememeNedeni: '', tekrarIstemeTarihi: esik }],
    yuklenenEvraklar: [{ istenenEvrakId: 'a', yuklemeTarihi: sonra }, { istenenEvrakId: 'a', yuklemeTarihi: sonra }] });
  expect(evrakTalepYanitlari(t)[0]).toMatchObject({ dosyaGeldi: true, aciklamaGecerli: false });
  expect(evrakTalepOzeti(t).tamamlanma).toEqual({ gelen: 1, istenen: 1, oran: 100 });
  expect(evrakTalepOzeti(t).gonderimeHazir).toBe(true);
});

test('seçilmemiş evrak yanıt gerektirmez; hiç seçili evrak yoksa gönderim kapalıdır', () => {
  const t = talep({ istenenEvraklar: [{ _id: 'a', ad: 'Fatura', zorunlu: false }] });
  expect(evrakTalepOzeti(t)).toMatchObject({ gonderimeHazir: false, gonderildi: false, tamamlanma: { gelen: 0, istenen: 0, oran: 0 } });
});

test('yalnız açıklamalı gönderimde sürüm ve aktiflik korumaları sürer', () => {
  const t = talep({ istenenEvraklar: [{ _id: 'a', ad: 'Fatura', yuklenememeNedeni: 'Bulunamadı.' }],
    evrakTalepYanitSurumu: 2, evrakTalepGonderimTarihi: sonra, evrakTalepGonderilenYanitSurumu: 2, evrakTalepGonderilenYayinSurumu: 1 });
  expect(evrakTalepOzeti(t)).toMatchObject({ gonderimeHazir: true, gonderildi: true, tamamlanma: { gelen: 0 } });
  expect(evrakTalepOzeti({ ...t, evrakTalepYanitSurumu: 3 }).gonderildi).toBe(false);
  expect(evrakTalepOzeti({ ...t, evrakTalepYayinda: false }).gonderildi).toBe(false);
  expect(evrakTalepOzeti({ ...t, aktif: false }).gonderildi).toBe(false);
});
