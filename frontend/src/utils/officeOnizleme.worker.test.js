import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { TextDecoder } from 'util';
import { officeVerisiniOku } from './officeOnizleme.worker';

global.TextDecoder = TextDecoder;

test.each(['biff8', 'xlsx'])('gerçek %s çalışma kitabı yerel ve biçimli değerleriyle okunur; formül ve link yürütülmez', async (bookType) => {
  const kitap = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([['Makine', 'Tutar'], ['İĞÜŞÖÇ Köprülü Vinç', 1234567], ['<img src=x onerror=calis()>', 2]]);
  ws.B2.z = '#,##0.00'; ws.B3.f = '1+1'; ws.A3.l = { Target: 'javascript:calis()' };
  XLSX.utils.book_append_sheet(kitap, ws, 'Finansman');
  XLSX.utils.book_append_sheet(kitap, XLSX.utils.aoa_to_sheet([['İkinci sayfa']]), 'İkinci');
  const sonuc = await officeVerisiniOku(XLSX.write(kitap, { type: 'array', bookType }), 'excel');
  expect(sonuc.sayfalar.map((s) => s.ad)).toEqual(['Finansman', 'İkinci']);
  expect(sonuc.sayfalar[0].satirlar[1].degerler).toEqual(['İĞÜŞÖÇ Köprülü Vinç', '1,234,567.00']);
  expect(sonuc.sayfalar[0].satirlar[2].degerler).toEqual(['<img src=x onerror=calis()>', '2']);
  expect(sonuc.sinirli).toBe(false);
});

test('gerçek DOCX paragrafları, Türkçe metin ve tablo hücreleri okunur', async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Proje Künyesi İĞÜŞÖÇ</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Köprülü Vinç</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>4</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>');
  const sonuc = await officeVerisiniOku(await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }), 'docx');
  expect(sonuc.html).toContain('<strong>Proje Künyesi İĞÜŞÖÇ</strong>');
  expect(sonuc.html).toContain('<table>'); expect(sonuc.html).toContain('Köprülü Vinç');
});

test('Excel satır, sütun ve çalışma sayfası sınırları açıkça işaretlenir', async () => {
  const kitap = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(kitap, XLSX.utils.aoa_to_sheet(Array.from({ length: 202 }, (_, r) => Array.from({ length: 42 }, (_, c) => `${r}-${c}`))), 'Uzun');
  for (let i = 1; i < 21; i += 1) XLSX.utils.book_append_sheet(kitap, XLSX.utils.aoa_to_sheet([['Kısa']]), `Sayfa ${i}`);
  const sonuc = await officeVerisiniOku(XLSX.write(kitap, { type: 'array', bookType: 'xlsx' }), 'excel');
  expect(sonuc.sayfalar).toHaveLength(20); expect(sonuc.sayfalar[0].satirlar).toHaveLength(200);
  expect(sonuc.sayfalar[0].sutunlar).toHaveLength(40); expect(sonuc.sinirli).toBe(true);
});
