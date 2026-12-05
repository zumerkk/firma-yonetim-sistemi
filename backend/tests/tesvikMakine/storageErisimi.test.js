const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const request = require('supertest');

let gecici;
let storage;
const oncekiDepo = process.env.TESVIK_UPLOAD_DIR;
beforeAll(async () => {
  gecici = await fs.mkdtemp(path.join(os.tmpdir(), 'gm-storage-erisim-'));
  process.env.TESVIK_UPLOAD_DIR = path.join(gecici, 'depo');
  jest.resetModules();
  storage = require('../../services/tesvikMakine/storageService');
  await fs.mkdir(storage.BASE_DIR);
  await fs.mkdir(`${storage.BASE_DIR}-disarisi`);
  await fs.writeFile(path.join(storage.BASE_DIR, 'iceride.txt'), 'İçeride');
  await fs.writeFile(path.join(`${storage.BASE_DIR}-disarisi`, 'gizli.txt'), 'Dışarıda');
  await fs.symlink(path.join(`${storage.BASE_DIR}-disarisi`, 'gizli.txt'), path.join(storage.BASE_DIR, 'baglanti.txt'));
});
afterAll(async () => {
  await fs.rm(gecici, { recursive: true, force: true });
  if (oncekiDepo === undefined) delete process.env.TESVIK_UPLOAD_DIR; else process.env.TESVIK_UPLOAD_DIR = oncekiDepo;
});
afterEach(() => jest.restoreAllMocks());

test('depo içindeki dosya indirilir; aynı önekli komşu klasör ve dışarı çıkan sembolik bağlantı reddedilir', async () => {
  const app = express();
  const yollar = { ic: path.join(storage.BASE_DIR, 'iceride.txt'), komsu: path.join(`${storage.BASE_DIR}-disarisi`, 'gizli.txt'), sembolik: path.join(storage.BASE_DIR, 'baglanti.txt') };
  app.get('/:tur', (req, res) => storage.serveFile({ filePath: yollar[req.params.tur], fileName: 'dosya.txt' }, res));
  expect((await request(app).get('/ic')).status).toBe(200);
  expect((await request(app).get('/komsu')).status).toBe(403);
  expect((await request(app).get('/sembolik')).status).toBe(403);
  await storage.deleteFile({ filePath: yollar.komsu });
  await storage.deleteFile({ filePath: yollar.sembolik });
  expect(await fs.readFile(yollar.komsu, 'utf8')).toBe('Dışarıda');
});

test.each([
  'http://127.0.0.1/?cloudinary.com', 'https://res.cloudinary.com.evil.test/cloud/raw/upload/a.pdf',
  'https://res.cloudinary.com@evil.test/cloud/raw/upload/a.pdf', 'https://res.cloudinary.com:123/cloud/raw/upload/a.pdf',
  'file:///tmp/cloudinary.com', 'https://res.cloudinary.com/cloud/image/fetch/http://localhost/a.pdf'
])('Cloudinary gibi görünen geçersiz kaynak ağ isteği başlatmaz: %s', async (url) => {
  const ag = jest.spyOn(global, 'fetch');
  expect(storage.isCloudinaryUrl(url)).toBe(false);
  expect(await storage.bulutDosyasiniIndir(url)).toBeNull();
  expect(ag).not.toHaveBeenCalled();
});

test('gerçek Cloudinary kaynak biçimleri korunur', () => {
  expect(storage.isCloudinaryUrl('https://res.cloudinary.com/demo/raw/upload/v1/belge.pdf')).toBe(true);
  expect(storage.isCloudinaryUrl('https://res.cloudinary.com/demo/image/authenticated/s--imza--/v2/belge.pdf')).toBe(true);
});

test('Cloudinary dışına yönlendirme izlenmez; güvenli Cloudinary yönlendirmesi indirilebilir', async () => {
  const kaynak = 'https://res.cloudinary.com/demo/raw/upload/v1/belge.pdf';
  const ag = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { status: 302,
    headers: { location: 'http://127.0.0.1/private' } }));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await storage.bulutDosyasiniIndir(kaynak)).toBeNull();
  expect(ag.mock.calls.every(([url]) => ['res.cloudinary.com', 'api.cloudinary.com'].includes(new URL(url).hostname))).toBe(true);
  ag.mockReset().mockImplementation(async (url) => new URL(url).hostname === 'api.cloudinary.com' ? new Response(null, { status: 404 })
    : String(url).includes('/belge.pdf') ? new Response(null, { status: 302, headers: { location: '/demo/raw/upload/v1/indir.pdf' } })
      : new Response('PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }));
  expect((await storage.bulutDosyasiniIndir(kaynak)).buffer.toString()).toBe('PDF');
  expect(ag).toHaveBeenLastCalledWith('https://res.cloudinary.com/demo/raw/upload/v1/indir.pdf', expect.objectContaining({ redirect: 'manual' }));
});
