/* eslint-env worker */
/* global globalThis */
import * as XLSX from 'xlsx';
import mammoth from 'mammoth/mammoth.browser';
import {
  OFFICE_DOSYA_SINIRI, OFFICE_METIN_SINIRI, OFFICE_HTML_SINIRI, OFFICE_SAYFA_SINIRI,
  OFFICE_SATIR_SINIRI, OFFICE_SUTUN_SINIRI, OFFICE_HUCRE_SINIRI
} from './officeOnizlemeSinirlari';

const sinirHatasi = () => new Error('Bu belge önizleme sınırını aşıyor. Dosyayı indirerek açabilirsiniz.');
const zipMi = (v) => v.length >= 4 && v[0] === 0x50 && v[1] === 0x4b && v[2] === 3 && v[3] === 4;

// Sıkıştırılmış Office dosyalarında ZIP dizinini açmadan önce denetle.
// ZIP64, şifreli, çok parçalı ve aşırı şişen paketleri önizlemeye alma.
const zipSiniriniDogrula = (bytes) => {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let son = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (v.getUint32(i, true) === 0x06054b50 && i + 22 + v.getUint16(i + 20, true) === bytes.length) { son = i; break; }
  }
  if (son < 0 || v.getUint16(son + 4, true) || v.getUint16(son + 6, true)) throw sinirHatasi();
  const adet = v.getUint16(son + 10, true);
  const uzunluk = v.getUint32(son + 12, true);
  let konum = v.getUint32(son + 16, true);
  if (adet > 2048 || adet === 65535 || v.getUint16(son + 8, true) !== adet || konum + uzunluk > son) throw sinirHatasi();
  let toplam = 0;
  for (let i = 0; i < adet; i += 1) {
    if (konum + 46 > son || v.getUint32(konum, true) !== 0x02014b50) throw sinirHatasi();
    const bayraklar = v.getUint16(konum + 8, true);
    const sikistirma = v.getUint16(konum + 10, true);
    const boyut = v.getUint32(konum + 24, true);
    toplam += boyut;
    if ((bayraklar & 1) || ![0, 8].includes(sikistirma) || boyut > 20 * 1024 * 1024 || toplam > 40 * 1024 * 1024) throw sinirHatasi();
    konum += 46 + v.getUint16(konum + 28, true) + v.getUint16(konum + 30, true) + v.getUint16(konum + 32, true);
    if (konum > son) throw sinirHatasi();
  }
};

const excelOku = (bytes) => {
  const kitapBilgisi = XLSX.read(bytes, { type: 'array', bookSheets: true, bookProps: false, bookVBA: false });
  const adlar = kitapBilgisi.SheetNames.slice(0, OFFICE_SAYFA_SINIRI);
  const kitap = XLSX.read(bytes, {
    type: 'array', sheets: adlar, sheetRows: OFFICE_SATIR_SINIRI + 1, bookVBA: false,
    cellFormula: false, cellHTML: false, cellStyles: false, cellNF: false, cellText: true
  });
  let toplamMetin = 0;
  let sinirli = kitapBilgisi.SheetNames.length > adlar.length;
  const sayfalar = adlar.map((ad) => {
    const ws = kitap.Sheets[ad];
    if (!ws?.['!ref']) return { ad, sutunlar: [], satirlar: [], kismi: false };
    const aralik = XLSX.utils.decode_range(ws['!fullref'] || ws['!ref']);
    const toplamSatir = Math.min(1048576, aralik.e.r + 1);
    const toplamSutun = Math.min(16384, aralik.e.c + 1);
    if (!Number.isFinite(toplamSatir) || !Number.isFinite(toplamSutun) || toplamSatir < 0 || toplamSutun < 0) throw sinirHatasi();
    const satirSayisi = Math.min(toplamSatir, OFFICE_SATIR_SINIRI);
    const sutunSayisi = Math.min(toplamSutun, OFFICE_SUTUN_SINIRI);
    let kismi = toplamSatir > satirSayisi || toplamSutun > sutunSayisi;
    const sutunlar = Array.from({ length: sutunSayisi }, (_, c) => XLSX.utils.encode_col(c));
    const satirlar = Array.from({ length: satirSayisi }, (_, r) => ({ no: r + 1, degerler: sutunlar.map((_, c) => {
      const hucre = ws[XLSX.utils.encode_cell({ r, c })];
      // Yalnız kayıtlı/görünen değer; formül hesaplama veya bağlantı izleme yok.
      const ham = hucre ? String(hucre.w ?? hucre.v ?? '') : '';
      const metin = ham.slice(0, OFFICE_HUCRE_SINIRI);
      if (ham.length > metin.length) kismi = true;
      toplamMetin += metin.length;
      if (toplamMetin > OFFICE_METIN_SINIRI) throw sinirHatasi();
      return metin;
    }) }));
    sinirli = sinirli || kismi;
    return { ad, sutunlar, satirlar, kismi };
  });
  return { tur: 'excel', sayfalar, sinirli };
};

export const officeVerisiniOku = async (veri, tur) => {
  const bytes = new Uint8Array(veri);
  if (!bytes.length || bytes.length > OFFICE_DOSYA_SINIRI) throw sinirHatasi();
  if (zipMi(bytes)) zipSiniriniDogrula(bytes);
  if (tur === 'excel') return excelOku(bytes);
  if (tur !== 'docx' || !zipMi(bytes)) throw new Error('Bu Word belgesi okunamadı. Dosyayı indirerek açabilirsiniz.');
  const sonuc = await mammoth.convertToHtml({ arrayBuffer: veri }, {
    externalFileAccess: false, includeEmbeddedStyleMap: false, includeDefaultStyleMap: true,
    ignoreEmptyParagraphs: false, convertImage: () => []
  });
  if (sonuc.value.length > OFFICE_HTML_SINIRI) throw sinirHatasi();
  return { tur: 'docx', html: sonuc.value };
};

globalThis.onmessage = async ({ data }) => {
  try { globalThis.postMessage({ sonuc: await officeVerisiniOku(data.veri, data.tur) }); }
  catch (error) {
    const bilinen = /önizleme sınırını|Bu Word belgesi okunamadı/.test(error?.message || '');
    globalThis.postMessage({ hata: bilinen ? error.message : 'Office belgesi çözümlenemedi. Dosya bozuk veya parola korumalı olabilir. Dosyayı indirerek açabilirsiniz.' });
  }
};
