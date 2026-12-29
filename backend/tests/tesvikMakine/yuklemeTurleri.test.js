const express = require('express');
const request = require('supertest');
const AdmZip = require('adm-zip');
const { PassThrough } = require('node:stream');
const multer = require('multer');
const arsivDogrulamaliDepo = require('../../middleware/arsivDogrulama');
const { uploadMultiple, uploadSingle } = require('../../middleware/tesvikUpload');

const app = express();
const ozet = f => ({ ad: f.originalname, tur: f.mimetype, icerik: f.buffer.toString('hex') });
app.post('/y', uploadMultiple('dosyalar'), (req, res) => res.json(req.uploadedFiles.map(ozet)));
app.post('/tek', uploadSingle(), (req, res) => res.json(ozet(req.file)));

const yukle = (ad, tur, veri) => request(app).post('/y').attach('dosyalar', veri, { filename: ad, contentType: tur });
const zip = new AdmZip();
zip.addFile('evrak.txt', Buffer.from('Evrak'));
const z = zip.toBuffer();
const r4 = Buffer.from('526172211a0700cf907300000d00000000000000c43d7b00400700', 'hex');
const r5 = Buffer.from('526172211a0701003392b5e50a010506000501018080000077561d5103050400', 'hex');

test.each([
  ['notlar.txt', 'text/plain', Buffer.from('x')],
  ['evraklar.zip', 'application/zip', z],
  ['evraklar.zip', 'application/x-zip-compressed', z, 'application/zip'],
  ['evraklar.ZIP', 'application/x-zip', z, 'application/zip'],
  ['arsiv.zip', 'application/unknown', new AdmZip().toBuffer(), 'application/zip'],
  ['evraklar.rar', 'application/octet-stream', r4, 'application/vnd.rar'],
  ['evraklar.rar', 'application/vnd.rar', r4],
  ['evraklar.RaR', 'application/rar', r5, 'application/vnd.rar'],
  ['evraklar.rar', 'application/x-rar-compressed', r5, 'application/vnd.rar'],
  ['arsiv.7z', 'application/x-7z-compressed', Buffer.from('x')]
])('%s (%s) kabul edilir ve içeriği korunur', async (ad, tur, veri, beklenenTur = tur) => {
  const r = await yukle(ad, tur, veri).expect(200);
  expect(r.body).toEqual([{ ad, tur: beklenenTur, icerik: veri.toString('hex') }]);
});

test.each([
  ['kurulum.exe', z],
  ['bos.rar', Buffer.alloc(0)],
  ['kisa.rar', Buffer.from('Rar!')],
  ['degismis.rar', z],
  ['degismis.zip', r4],
  ['sahte.zip', Buffer.from('MZ' + 'x'.repeat(1024 * 128))]
])('%s uzantı veya içerik doğrulamasından geçmez', async (ad, veri) => {
  await yukle(ad, 'application/octet-stream', veri).expect(415);
});

test('tekli ve karma yüklemede de arşiv denetlenir', async () => {
  const tek = await request(app).post('/tek')
    .attach('file', r5, { filename: 'evrak.rar', contentType: 'application/rar' }).expect(200);
  expect(tek.body.tur).toBe('application/vnd.rar');
  await request(app).post('/y')
    .attach('dosyalar', z, 'ek.zip').attach('file', z, 'yanlis.rar').expect(415);
});

test('RAR başlığı ayrı paketlerde gelirse ilk baytlar kaybolmaz veya tekrarlanmaz', async () => {
  const depo = arsivDogrulamaliDepo(multer.memoryStorage());
  const stream = new PassThrough();
  const file = { originalname: 'dosya.rar', mimetype: 'application/rar', stream };
  const kayit = new Promise((resolve, reject) => {
    depo._handleFile({}, file, (err, sonuc) => err ? reject(err) : resolve(sonuc));
  });
  stream.write(r5.subarray(0, 3));
  await new Promise(resolve => setImmediate(resolve));
  stream.write(r5.subarray(3, 8));
  await new Promise(resolve => setImmediate(resolve));
  stream.end(r5.subarray(8));
  expect((await kayit).buffer).toEqual(r5);
  expect(file.mimetype).toBe('application/vnd.rar');
});
