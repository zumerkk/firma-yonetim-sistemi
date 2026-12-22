// Ekran sırası kayıt dizisini değiştirmez. Toplu işlemler özgün dizi ve rowId ile çalışır.
const sira = (satir) => Number(satir.siraNo) || Number.MAX_SAFE_INTEGER;
const karsilastir = (a, b) => sira(a) - sira(b);

export const siraliMakineler = (satirlar) => [...satirlar].sort(karsilastir);
export const aktifMakineler = (satirlar = []) => satirlar
  .filter((satir) => satir && !satir.silinmeTarihi)
  .sort(karsilastir);

export const sonrakiMakineSirasi = (satirlar) =>
  satirlar.reduce((son, satir) => Math.max(son, Number(satir.siraNo) || 0), 0) + 1;
