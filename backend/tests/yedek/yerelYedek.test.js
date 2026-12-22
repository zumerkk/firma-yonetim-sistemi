const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const AdmZip = require('adm-zip');
const { KOLEKSIYONLAR } = require('../../services/yedek/veritabaniArsivi');
const { yedekOlustur, yedegiDogrula, calistir } = require('../../scripts/yerelYedek');

let kok;
beforeEach(() => {
  kok = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-test-yedek-'));
  jest.spyOn(mongoose, 'connect').mockRejectedValue(new Error('Bağlantı kullanılmamalı'));
  for (const { model, dosya } of KOLEKSIYONLAR) {
    jest.spyOn(model, 'find').mockImplementation(() => {
      const belgeler = dosya === 'yeni_tesvik_belgeleri.json'
        ? [{ _id: '1', belgeYonetimi: { belgeNo: '600001' }, maliHesaplamalar: { yatirimHesaplamalari: { et: 12 } } }]
        : [];
      return {
        lean() { return this; },
        schemaLevelProjections() { return this; },
        cursor: () => ({ next: async () => belgeler.shift(), close: async () => {} })
      };
    });
  }
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(kok, { recursive: true, force: true });
});

test('uygulamanın ZIP akışını özel dizine yazar, çevrimdışı doğrular ve mali kontrolü döndürür', async () => {
  const { dosya, ...sonuc } = await yedekOlustur(kok);
  const dizin = path.dirname(dosya);
  expect(path.basename(dizin)).toMatch(/^\.yedek-/);
  expect(fs.statSync(dizin).mode & 0o777).toBe(0o700);
  for (const ad of fs.readdirSync(dizin)) expect(fs.statSync(path.join(dizin, ad)).mode & 0o777).toBe(0o600);
  expect(fs.readFileSync(path.join(dizin, '.gitignore'), 'utf8')).toBe('*\n');
  expect(fs.readFileSync(path.join(dizin, 'SHA256SUMS'), 'utf8')).toBe(`${sonuc.sha256}  ${path.basename(dosya)}\n`);
  expect(sonuc).toMatchObject({
    collectionSayisi: KOLEKSIYONLAR.length, toplamKayitSayisi: 1,
    finansalKontrol: { taranan: 1, yardimciBina: 0, yardimciMakine: 1, incelemeGereken: 1 }
  });
  await expect(calistir(['--kontrol', dosya])).resolves.toEqual(sonuc);
  await expect(calistir(['--kontrol'])).rejects.toThrow();
  expect(mongoose.connect).not.toHaveBeenCalled();
});

test('okuma hatasından sonra görünürde tamamlanmış bir ZIP veya yarım dosya bırakmaz', async () => {
  KOLEKSIYONLAR[0].model.find.mockImplementationOnce(() => { throw new Error('Okuma hatası'); });
  await expect(yedekOlustur(kok)).rejects.toThrow(/eksik/);
  expect(fs.readdirSync(path.join(kok, fs.readdirSync(kok)[0]))).toEqual(['.gitignore']);
});

test('kesik arşiv, bozuk girdi, eksik dosya, tutarsız üstveri ve geçersiz JSON reddedilir', async () => {
  const { dosya } = await yedekOlustur(kok);
  const kaynak = fs.readFileSync(dosya);
  const bozuk = path.join(kok, 'bozuk.zip');
  const reddet = (veri) => {
    fs.writeFileSync(bozuk, veri);
    expect(() => yedegiDogrula(bozuk)).toThrow();
  };
  reddet(kaynak.subarray(0, kaynak.length - 12));
  const hatali = Buffer.from(kaynak);
  const girdi = new AdmZip(kaynak).getEntry('yeni_tesvik_belgeleri.json');
  girdi.getData();
  hatali[girdi.header.realDataOffset + 2] ^= 1;
  reddet(hatali);
  for (const boz of [
    (zip) => zip.deleteFile('firmalar.json'),
    (zip) => zip.updateFile('firmalar.json', Buffer.from('[')),
    (zip) => zip.updateFile('firmalar.json', Buffer.from('[{}]')),
    (zip) => zip.updateFile('firmalar.json', Buffer.from('{}')),
    (zip) => {
      const meta = JSON.parse(zip.readAsText('metadata.json'));
      meta.toplamKayitSayisi++;
      zip.updateFile('metadata.json', Buffer.from(JSON.stringify(meta)));
    }
  ]) {
    const zip = new AdmZip(Buffer.from(kaynak));
    boz(zip);
    reddet(zip.toBuffer());
  }
});
