const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const AdmZip = require('adm-zip');
const ExcelJS = require('exceljs');
const { PDFDocument } = require('pdf-lib');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../../models/User');
const Tesvik = require('../../models/Tesvik');
const YeniTesvik = require('../../models/YeniTesvik');
const MachineProcess = require('../../models/MachineProcess');
const HarcamaKalemi = require('../../models/HarcamaKalemi');
const depo = require('../../services/tesvikMakine/faturaEvrakDeposu');
const servis = require('../../services/tesvikMakine/gerceklesenIndirmeService');

jest.setTimeout(60000);
const app = express();
app.use(express.json());
app.use('/api/tesvik-makine', require('../../routes/tesvikMakine'));
app.use('/api/musteri-belge', require('../../routes/musteriPortal'));
const belgeId = new mongoose.Types.ObjectId();
const baskaId = new mongoose.Types.ObjectId();
const dosyalar = new Map();
const adres = (liste = 'local', model = 'Tesvik', id = belgeId) => `/api/tesvik-makine/certificates/${model}/${id}/gerceklesen-indir/${liste}`;
const ikili = (res, callback) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};
const indir = (liste = 'local', model = 'Tesvik', id = belgeId) => request(app).get(adres(liste, model, id))
  .auth(okuyucu, { type: 'bearer' }).buffer(true).parse(ikili);
const satir = (siraNo, listType = 'local') => ({ rowId: `${listType}-${siraNo}`, siraNo, makineId: `MAK-${siraNo}`, adiVeOzelligi: `Makine ${siraNo}`, miktar: 2, birim: 'ADET' });
const kalem = (no, evraklar = []) => ({ _id: new mongoose.Types.ObjectId(), no, tarih: new Date('2026-11-01'),
  yevmiyeNo: '00027', yevmiyeTarihi: new Date('2026-11-02'), icerik: 'İşlenen kalem', tutar: 1250.75, tutarParaBirimi: 'TRY', adet: 2, kaynak: 'firma', girenAdi: 'Test Firma', evraklar });
const ek = (tur, buffer, ad) => {
  const id = new mongoose.Types.ObjectId();
  dosyalar.set(String(id), buffer);
  return { _id: id, tur, dosyaAdi: ad || `ayni.${tur === 'fatura_xml' ? 'xml' : 'pdf'}`, fileSize: buffer.length,
    mimeType: tur === 'fatura_xml' ? 'application/xml' : 'application/pdf', depo: { testId: String(id) } };
};
const xml = Buffer.from('<?xml version="1.0"?><Invoice>ID-1</Invoice>');
const pdf = async (width) => { const doc = await PDFDocument.create(); doc.addPage([width, 300]); return Buffer.from(await doc.save()); };
const proc = (model, sira, listType, faturalar, extra = {}) => MachineProcess.collection.insertOne({
  _id: new mongoose.Types.ObjectId(), tesvikModel: model, tesvikId: belgeId,
  rowId: `${listType}-${sira}`, listType, faturalar, ...extra
});
const workbook = async (zip) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(zip.readFile('Gerceklesen-Liste.xlsx')); return wb; };
const values = (sheet, key) => {
  const headers = sheet.getRow(1).values;
  const column = headers.indexOf(key);
  return sheet.getRows(2, sheet.rowCount - 1).map((row) => row.getCell(column).value);
};
const dateCells = (sheet, key) => {
  const column = sheet.getRow(1).values.indexOf(key);
  return sheet.getRows(2, sheet.rowCount - 1).map((row) => row.getCell(column));
};
const datesAreExcelDates = (sheet, dateHeader, expectedDates) => {
  const cells = dateCells(sheet, dateHeader);
  expect(cells.map(({ value }) => value?.toISOString())).toEqual(expectedDates.map((d) => `${d}T00:00:00.000Z`));
  expect(cells.every((cell) => cell.type === ExcelJS.ValueType.Date && cell.numFmt === 'dd.mm.yyyy')).toBe(true);
};
let mongo;
let okuyucu;
let oku;

beforeAll(async () => {
  process.env.JWT_SECRET = 'gerceklesen-export-test';
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const userId = new mongoose.Types.ObjectId();
  await User.collection.insertOne({ _id: userId, aktif: true, rol: 'readonly', adSoyad: 'Okuyucu', email: 'test@example.test' });
  okuyucu = jwt.sign({ id: String(userId) }, process.env.JWT_SECRET);
});
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
beforeEach(async () => {
  await Promise.all([Tesvik.deleteMany({}), YeniTesvik.deleteMany({}), MachineProcess.deleteMany({}), HarcamaKalemi.deleteMany({})]);
  for (const Model of [Tesvik, YeniTesvik]) await Model.collection.insertOne({
    _id: belgeId, yatirimciUnvan: 'Test Firma', belgeYonetimi: { belgeNo: '576169' },
    makineListeleri: { yerli: [satir(1), satir(6), satir(8)], ithal: [satir(1, 'import'), satir(2, 'import'), satir(3, 'import')] }
  });
  await Tesvik.collection.insertOne({ _id: baskaId, belgeYonetimi: { belgeNo: '999999' }, makineListeleri: { yerli: [satir(6)] } });
  dosyalar.clear();
  oku = jest.spyOn(depo, 'oku').mockImplementation(async (deger) => {
    const buffer = dosyalar.get(deger?.testId);
    if (!buffer) throw new Error('Depoda yok');
    return buffer;
  });
});
afterEach(() => jest.restoreAllMocks());

test.each(['Tesvik', 'YeniTesvik'])('%s: yerli orijinal 6 ve 8 sırası, tüm kalemler ve çakışmayan evraklar tek Excel/ZIP içinde korunur', async (model) => {
  const invoice = await pdf(101);
  await proc(model, 8, 'local', [kalem('F-8', [ek('fatura_pdf', invoice), ek('yevmiye_pdf', invoice)])]);
  await proc(model, 6, 'local', [
    { ...kalem('=HYPERLINK("evil")', [ek('fatura_xml', xml, '../aynı.xml'), ek('fatura_pdf', invoice, '/aynı.pdf'), ek('fatura_pdf', invoice, '/aynı.pdf'), ek('yevmiye_pdf', invoice)]), finansalKiralamaMi: true },
    kalem('F-6-2', [ek('fatura_pdf', invoice), ek('fatura_xml', xml), ek('yevmiye_pdf', invoice)])
  ]);
  // Silinen master satırının ve diğer belge modelinin süreci bu pakete giremez.
  await proc(model, 99, 'local', [kalem('ORPHAN', [ek('fatura_pdf', invoice)])]);
  await proc(model === 'Tesvik' ? 'YeniTesvik' : 'Tesvik', 6, 'local', [kalem('OTHER-MODEL', [ek('fatura_pdf', invoice)])]);
  const response = await indir('local', model).expect(200);
  expect(response.headers['content-type']).toMatch(/application\/zip/);
  expect(response.headers['content-disposition']).toContain('gerceklesen-local-576169.zip');
  expect(response.headers['cache-control']).toBe('private, no-store');
  const zip = new AdmZip(response.body);
  const names = zip.getEntries().map(({ entryName }) => entryName);
  expect(names.filter((name) => name.endsWith('/'))).toEqual(['000601576169/', '000801576169/']);
  expect(names.every((name) => !name.includes('../') && !name.startsWith('/'))).toBe(true);
  const originals = zip.getEntries().filter((e) => !e.isDirectory && !e.entryName.endsWith('.xlsx'));
  expect(originals).toHaveLength(9);
  expect(new Set(originals.map((e) => e.entryName)).size).toBe(9);
  expect(originals.filter((e) => e.entryName.endsWith('.xml')).map((e) => zip.readFile(e))).toEqual([xml, xml]);
  expect(oku).toHaveBeenCalledTimes(9);
  const wb = await workbook(zip);
  const ws = wb.getWorksheet('Gerçekleşen Liste');
  expect(values(ws, 'Sıra No')).toEqual([6, 6, 8]);
  expect(values(ws, 'Klasör')).toEqual(['000601576169', '000601576169', '000801576169']);
  expect(values(ws, 'Fatura No')).toEqual(['=HYPERLINK("evil")', 'F-6-2', 'F-8']);
  expect(values(ws, 'Yevmiye No')).toEqual(['00027', '00027', '00027']);
  expect(values(ws, 'Tutar TL')).toEqual([1250.75, 1250.75, 1250.75]);
  expect(values(ws, 'Finansal Kiralama')).toEqual(['Evet', 'Hayır', 'Hayır']);
  datesAreExcelDates(ws, 'Fatura Tarihi', ['2026-11-01', '2026-11-01', '2026-11-01']);
  datesAreExcelDates(ws, 'Yevmiye Tarihi', ['2026-11-02', '2026-11-02', '2026-11-02']);
  expect(wb.getWorksheet('Evraklar').rowCount).toBe(10);
});

test('ithal listede arşiv eki PDF ile birleştirilmeden özgün içeriğiyle dışa aktarılır', async () => {
  const icerik = new AdmZip();
  icerik.addFile('belge.txt', Buffer.from('Belge'));
  const orijinal = icerik.toBuffer();
  await proc('Tesvik', 1, 'import', [kalem('B-1', [
    ek('beyanname_pdf', await pdf(100)),
    { ...ek('arsiv', orijinal, 'ekler.zip'), mimeType: 'application/zip' },
    { ...ek('arsiv', orijinal, 'ş'.repeat(160) + '.ZIP'), mimeType: 'application/zip' }
  ])]);
  const zip = new AdmZip((await indir('import').expect(200)).body);
  expect(zip.readFile('000102576169/001_arsiv_002_ekler.zip')).toEqual(orijinal);
  expect(zip.readFile('000102576169/001_arsiv_003_' + 'ş'.repeat(110) + '.zip')).toEqual(orijinal);
  expect((await PDFDocument.load(zip.readFile('000102576169/B-1.pdf'))).getPageCount()).toBe(1);
});

test.each(['Tesvik', 'YeniTesvik'])('%s: ithal PDF her beyanname numarasıyla adlandırılır, aynı numaranın çoklu kalemleri sıralı birleşir', async (model) => {
  await proc(model, 2, 'import', [
    kalem('B-2-1', [ek('yevmiye_pdf', await pdf(301)), ek('beyanname_pdf', await pdf(101)), ek('yurtdisi_fatura_pdf', await pdf(201)), ek('beyanname_pdf', await pdf(102))]),
    kalem('B-2-2', [ek('yurtdisi_fatura_pdf', await pdf(202)), ek('beyanname_pdf', await pdf(103)), ek('yevmiye_pdf', await pdf(302))]),
    kalem('B-2-1', [ek('yevmiye_pdf', await pdf(303)), ek('beyanname_pdf', await pdf(104)), ek('yurtdisi_fatura_pdf', await pdf(203))])
  ]);
  await proc(model, 3, 'import', [kalem('B-3', [ek('yevmiye_pdf', await pdf(311)), ek('yurtdisi_fatura_pdf', await pdf(211)), ek('beyanname_pdf', await pdf(111))])]);
  const zip = new AdmZip((await indir('import', model).expect(200)).body);
  const names = zip.getEntries().map(({ entryName }) => entryName);
  expect(names).toEqual(['000202576169/', '000202576169/B-2-1.pdf', '000202576169/B-2-2.pdf', '000302576169/', '000302576169/B-3.pdf', 'Gerceklesen-Liste.xlsx']);
  const merged = await PDFDocument.load(zip.readFile('000202576169/B-2-1.pdf'));
  expect(merged.getPages().map((p) => p.getWidth())).toEqual([101, 102, 104, 201, 203, 301, 303]);
  const second = await PDFDocument.load(zip.readFile('000202576169/B-2-2.pdf'));
  expect(second.getPages().map((p) => p.getWidth())).toEqual([103, 202, 302]);
  const third = await PDFDocument.load(zip.readFile('000302576169/B-3.pdf'));
  expect(third.getPages().map((p) => p.getWidth())).toEqual([111, 211, 311]);
  const wb = await workbook(zip);
  const ws = wb.getWorksheet('Gerçekleşen Liste');
  expect(values(ws, 'Sıra No')).toEqual([2, 2, 2, 3]);
  datesAreExcelDates(ws, 'Beyanname Tarihi', Array(4).fill('2026-11-01'));
  datesAreExcelDates(ws, 'Yevmiye Tarihi', Array(4).fill('2026-11-02'));
  const manifest = wb.getWorksheet('Evraklar');
  expect(values(manifest, 'İlk Sayfa')).toEqual([1, 2, 1, 3, 4, 2, 5, 6, 3, 7, 1, 2, 3]);
  expect(values(manifest, 'Son Sayfa')).toEqual(values(manifest, 'İlk Sayfa'));
  const yollar = values(manifest, 'Arşivdeki Dosya');
  const numaralar = values(manifest, 'Fatura / Beyanname No');
  expect(yollar.every((yol, index) => yol.endsWith(`/${numaralar[index]}.pdf`))).toBe(true);
});

test.each([['diger', '03', ['montaj', 'etutProje']], ['bina', '04', ['anaBina', 'idareBinalari']], ['arazi', '05', ['arazi', 'faizKarPayi']]])('%s giriş sırasına göre sıralanır, fatura tarihi veya gider türü sıra adını değiştirmez', async (liste, code, altKategoriler) => {
  for (const [index, altKategori] of altKategoriler.entries()) await HarcamaKalemi.collection.insertOne({
    ...kalem(`G-${index + 1}`, [ek('fatura_pdf', await pdf(100)), ek('fatura_xml', xml), ek('yevmiye_pdf', await pdf(300))]),
    tesvikModel: 'Tesvik', tesvikId: belgeId, kategori: liste, altKategori, createdAt: new Date(`2026-11-0${index + 1}`),
    tarih: new Date(index ? '2025-01-01' : '2026-11-01')
  });
  await HarcamaKalemi.collection.insertOne({ ...kalem('DELETED', []), tesvikModel: 'Tesvik', tesvikId: belgeId,
    kategori: liste, altKategori: altKategoriler[0], silinmeTarihi: new Date(), createdAt: new Date('2026-10-01') });
  await HarcamaKalemi.collection.insertOne({ ...kalem('OTHER', []), tesvikModel: 'YeniTesvik', tesvikId: belgeId,
    kategori: liste, altKategori: altKategoriler[0], createdAt: new Date('2026-10-01') });
  const zip = new AdmZip((await indir(liste).expect(200)).body);
  const ws = (await workbook(zip)).getWorksheet('Gerçekleşen Liste');
  expect(values(ws, 'Klasör')).toEqual([`0001${code}576169`, `0002${code}576169`]);
  expect(values(ws, 'Fatura No')).toEqual(['G-1', 'G-2']);
  datesAreExcelDates(ws, 'Fatura Tarihi', ['2026-11-01', '2025-01-01']);
  datesAreExcelDates(ws, 'Yevmiye Tarihi', ['2026-11-02', '2026-11-02']);
  expect(zip.getEntries().filter((e) => !e.isDirectory)).toHaveLength(7);
});

test('ithal beyanname numaraları dosya adında güvenlidir; aynı adlar ve boş numaralar evrak kaybettirmez', async () => {
  const numaralar = ['A/B', 'A:B', 'CON', 'name', 'NAME', '', ''];
  await proc('Tesvik', 2, 'import', await Promise.all(numaralar.map(async (no, i) => kalem(no, [ek('beyanname_pdf', await pdf(101 + i))]))));
  const zip = new AdmZip((await indir('import').expect(200)).body);
  const names = zip.getEntries().filter((e) => !e.isDirectory && e.entryName.endsWith('.pdf')).map((e) => e.entryName);
  expect(names).toEqual([
    '000202576169/_CON.pdf', '000202576169/A_B.pdf', '000202576169/A_B_2.pdf',
    '000202576169/Beyanname-006.pdf', '000202576169/Beyanname-007.pdf', '000202576169/name.pdf', '000202576169/NAME_2.pdf'
  ].sort());
  expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(7);
  const widths = [];
  for (const name of names) widths.push(...(await PDFDocument.load(zip.readFile(name))).getPages().map((p) => p.getWidth()));
  expect(widths.sort((a, b) => a - b)).toEqual([101, 102, 103, 104, 105, 106, 107]);
  const manifest = (await workbook(zip)).getWorksheet('Evraklar');
  expect(values(manifest, 'Arşivdeki Dosya').every((p) => names.includes(p))).toBe(true);
});

test('Excel tarihleri saat diliminden kaymaz; boş tarihler boş kalır', async () => {
  await proc('Tesvik', 6, 'local', [
    { ...kalem('TARIH'), tarih: '2024-02-29T00:30:00+03:00', yevmiyeTarihi: '2026-01-01T23:30:00-05:00' },
    { ...kalem('BOS'), tarih: null, yevmiyeTarihi: null }
  ]);
  const zip = new AdmZip((await indir().expect(200)).body);
  const ws = (await workbook(zip)).getWorksheet('Gerçekleşen Liste');
  const tarihHucreleri = dateCells(ws, 'Fatura Tarihi');
  const yevmiyeHucreleri = dateCells(ws, 'Yevmiye Tarihi');
  expect(tarihHucreleri[0].value.toISOString()).toBe('2024-02-29T00:00:00.000Z');
  expect(yevmiyeHucreleri[0].value.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  expect(tarihHucreleri[0].numFmt).toBe('dd.mm.yyyy');
  expect(yevmiyeHucreleri[0].numFmt).toBe('dd.mm.yyyy');
  expect(tarihHucreleri[1].value).toBeNull();
  expect(yevmiyeHucreleri[1].value).toBeNull();
});

test('personel oturumu gerekir; müşteri bağlantısında toplu indirme rotası yoktur ve kapsam doğrulanır', async () => {
  await request(app).get(adres()).expect(401);
  await request(app).get('/api/musteri-belge/test-token/gerceklesen-indir/local').expect(404);
  for (const [liste, model, id, code] of [
    ['local', '__proto__', belgeId, 400], ['local', 'toString', belgeId, 400], ['local', 'Tesvik', 'yanlis', 404],
    ['local', 'Tesvik', new mongoose.Types.ObjectId(), 404], ['bad', 'Tesvik', belgeId, 400]
  ]) await request(app).get(adres(liste, model, id)).auth(okuyucu, { type: 'bearer' }).expect(code);
  await request(app).get(adres()).auth(okuyucu, { type: 'bearer' }).expect(404);
  await Tesvik.collection.updateOne({ _id: belgeId }, { $set: { 'belgeYonetimi.belgeNo': '../576169' } });
  await request(app).get(adres()).auth(okuyucu, { type: 'bearer' }).expect(400);
});

test('depodan alınamayan veya bozuk ithal PDF sessizce atlanmaz, ZIP yerine açıklamalı JSON döner ve geçici dizin silinir', async () => {
  const onceki = (await fs.readdir(os.tmpdir())).filter((p) => p.startsWith('gm-gerceklesen-')).sort();
  const ekler = [ek('beyanname_pdf', Buffer.from('%PDF-1.4 bozuk')), ek('yurtdisi_fatura_pdf', await pdf(200)), ek('yevmiye_pdf', await pdf(300))];
  await proc('Tesvik', 2, 'import', [kalem('B-2', ekler)]);
  const bozuk = await request(app).get(adres('import')).auth(okuyucu, { type: 'bearer' }).expect(422);
  expect(bozuk.headers['content-type']).toMatch(/json/);
  expect(bozuk.headers).not.toHaveProperty('content-disposition');
  expect(bozuk.body.message).toMatch(/000202576169.*PDF okunamadı/);
  oku.mockRejectedValueOnce(new Error('Bulut kapalı'));
  const kayip = await request(app).get(adres('import')).auth(okuyucu, { type: 'bearer' }).expect(502);
  expect(kayip.body.message).toMatch(/evrak depodan alınamadı/);
  expect((await fs.readdir(os.tmpdir())).filter((p) => p.startsWith('gm-gerceklesen-')).sort()).toEqual(onceki);
});

test('paket sınırı aşılırsa depo indirmesi başlamaz, iptal ve başarılı paket temizliği diskte evrak bırakmaz', async () => {
  const huge = ek('beyanname_pdf', await pdf(100));
  huge.fileSize = 65 * 1024 * 1024;
  await proc('Tesvik', 2, 'import', [kalem('B-2', [huge])]);
  await request(app).get(adres('import')).auth(okuyucu, { type: 'bearer' }).expect(413);
  expect(oku).not.toHaveBeenCalled();
  const controller = new AbortController(); controller.abort();
  await expect(servis.hazirla({ tesvikModel: 'Tesvik', tesvikId: belgeId, liste: 'local', signal: controller.signal })).rejects.toMatchObject({ status: 499 });
  await proc('Tesvik', 6, 'local', [kalem('F-6', [ek('fatura_pdf', await pdf(100))])]);
  const arsiv = await servis.hazirla({ tesvikModel: 'Tesvik', tesvikId: belgeId, liste: 'local' });
  expect((await fs.stat(arsiv.dosyaYolu)).size).toBeGreaterThan(100);
  await arsiv.temizle();
  await expect(fs.stat(path.dirname(arsiv.dosyaYolu))).rejects.toMatchObject({ code: 'ENOENT' });
});
