const crypto = require('node:crypto');
const mongoose = require('mongoose');
const DosyaTakip = require('../../models/DosyaTakip');
const IslemTalebi = require('../../models/IslemTalebi');
const ctrl = require('../../controllers/evrakTalepController');
const legacy = require('../../controllers/islemEvrakController');
const storage = require('../../services/tesvikMakine/storageService');

const id = () => new mongoose.Types.ObjectId();
const token = 'firma-alt-baglanti';
const kokToken = 'yalniz-bu-vaka';
let kayit, dosyalar, yaz, indir;

async function cagir(fn, dosyaId, baglanti = token) {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(body) { this.body = body; } };
  await fn({ params: { token: baglanti, dosyaId: String(dosyaId) } }, res);
  return res;
}

beforeEach(() => {
  const evrak = id(), firmaEki = id(), gizli = id();
  dosyalar = [evrak, evrak, firmaEki, gizli, id(), null].map((istenenEvrakId, i) => ({
    _id: id(), istenenEvrakId, dosyaAdi: 'belge.pdf', orijinalAd: 'İmza.pdf',
    filePath: 'depo/' + i, mimeType: 'application/pdf', fileSize: 77, yukleyenAdi: 'İç bilgi'
  }));
  kayit = {
    _id: id(), firma: id(), dosyaTakip: id(), islemTuru: id(), aktif: true, durum: 'kismi_geldi',
    evrakTalepSistemi: true, evrakTalepYayinda: true, evrakTalepYanitSurumu: 4, evrakTalepYayinSurumu: 2,
    uploadToken: token, evrakTalepBaglantiOzeti: crypto.createHash('sha256').update(kokToken).digest('hex'),
    istenenEvraklar: [{ _id: evrak, ad: 'İmza', geldiMi: true }, { _id: gizli, ad: 'Gizli', zorunlu: false }],
    firmaEkBelgeleri: [{ _id: firmaEki, ad: 'Ek' }], mailEkleri: [{ _id: id(), dosyaAdi: 'örnek.pdf', filePath: 'özel' }],
    yuklenenEvraklar: dosyalar, notlar: 'personel notu'
  };
  // Gerçek Mongoose kayıt kancalarını kullan, yalnız veritabanı ve depoyu taklit et.
  jest.spyOn(IslemTalebi, 'findOne').mockImplementation((q) => ({
    select: async () => q.aktif && q.uploadToken === kayit.uploadToken ? IslemTalebi.hydrate(kayit) : null
  }));
  jest.spyOn(DosyaTakip, 'findOne').mockImplementation((q) => ({
    select: async () => q['evrakTalepBaglantisi.aktif'] && String(q.firma) === String(kayit.firma)
      && String(q._id) === String(kayit.dosyaTakip) ? { evrakTalepBaglantisi: { token: kokToken } } : null
  }));
  jest.spyOn(IslemTalebi, 'exists').mockResolvedValue({ _id: kayit._id });
  jest.spyOn(DosyaTakip, 'updateOne').mockResolvedValue({ matchedCount: 1 });
  yaz = jest.spyOn(IslemTalebi.collection, 'updateOne').mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  indir = jest.spyOn(storage, 'serveFile').mockResolvedValue();
});
afterEach(() => jest.restoreAllMocks());

test('açık talepte paylaşılan müşteri yüklemeleri listelenir, aynı isimdekiler kimlikle indirilir', async () => {
  const { data } = (await cagir(legacy.publicBilgi)).body;
  expect(data.yuklemeSilinebilir).toBe(true);
  expect(data.yuklenenEvraklar.map(d => d.id)).toEqual([0, 1, 2, 5].map(i => dosyalar[i]._id));
  expect(data.yuklenenEvraklar[0]).toMatchObject({ istenenEvrakId: dosyalar[0].istenenEvrakId, dosyaAdi: 'İmza.pdf', fileSize: 77 });
  expect(JSON.stringify(data)).not.toMatch(/filePath|fileUrl|uploadToken|personel notu|İç bilgi|Gizli/);
  await cagir(ctrl.publicYuklenenIndir, dosyalar[1]._id);
  expect(indir.mock.calls[0][0]).toMatchObject({ filePath: 'depo/1', originalName: 'İmza.pdf' });
  expect(yaz).not.toHaveBeenCalled();
});

test('indirme ve silme gizli, kaldırılmış, örnek veya başka talebin dosyasına erişemez', async () => {
  for (const fn of [ctrl.publicYuklenenIndir, ctrl.publicYuklenenSil]) {
    for (const hedef of [dosyalar[3]._id, dosyalar[4]._id, kayit.mailEkleri[0]._id, kayit.istenenEvraklar[0]._id, id(), 'bozuk']) {
      expect((await cagir(fn, hedef)).statusCode).toBe(404);
    }
    expect((await cagir(fn, dosyalar[0]._id, 'farkli')).statusCode).toBe(404);
  }
  expect(indir).not.toHaveBeenCalled();
  expect(yaz).not.toHaveBeenCalled();
});

test.each([
  [{ evrakTalepPasif: true }, 404], [{ evrakTalepYayinda: false }, 404], [{ durum: 'iptal' }, 404],
  [{ evrakTalepSistemi: false }, 404], [{ evrakTalepBaglantiOzeti: 'yenilendi' }, 404], [{ uploadTokenExpiresAt: new Date(0) }, 410]
])('kapalı, eski veya süresi dolmuş bağlantıya erişim verilmez %j', async (degisiklik, kod) => {
  Object.assign(kayit, degisiklik);
  for (const fn of [ctrl.publicYuklenenIndir, ctrl.publicYuklenenSil]) {
    expect((await cagir(fn, dosyalar[0]._id)).statusCode).toBe(kod);
  }
  expect(indir).not.toHaveBeenCalled();
  expect(yaz).not.toHaveBeenCalled();
});

test('yalnız seçilen yükleme kaldırılır, kayıt izi ile durum aynı yazımda güncellenir', async () => {
  const hedef = dosyalar[1]._id;
  const res = await cagir(ctrl.publicYuklenenSil, hedef);
  expect(res.statusCode).toBe(200);
  const { data } = res.body;
  expect(data.yuklenenEvraklar.map(d => d.id)).toEqual([0, 2, 5].map(i => dosyalar[i]._id));
  expect(data.tamamlanma.gelen).toBe(1);
  expect(JSON.stringify(data)).not.toMatch(/filePath|fileUrl|musterininKaldirdigi|uploadToken|İç bilgi/);
  expect(yaz).toHaveBeenCalledTimes(1);
  const [filtre, degisim] = yaz.mock.calls[0];
  expect(filtre).toMatchObject({ _id: kayit._id, uploadToken: token, evrakTalepYayinda: true,
    'yuklenenEvraklar._id': hedef, evrakTalepYanitSurumu: 4, evrakTalepYayinSurumu: 2, evrakTalepGonderimTarihi: null });
  expect(degisim.$inc.evrakTalepYanitSurumu).toBe(1);
  expect(degisim.$push.musterininKaldirdigiEvraklar.$each[0]).toMatchObject({
    dosya: { _id: hedef, filePath: 'depo/1' }, kaldirmaTarihi: expect.any(Date)
  });
  expect(IslemTalebi.schema.path('musterininKaldirdigiEvraklar').options.select).toBe(false);
});

test('son dosya kaldırılınca alan beklemeye döner, ek belge sayımı etkilemez', async () => {
  kayit.yuklenenEvraklar = [dosyalar[0], dosyalar[2]];
  const { data } = (await cagir(ctrl.publicYuklenenSil, dosyalar[0]._id)).body;
  expect(data.tamamlanma.gelen).toBe(0);
  expect(data.gonderimeHazir).toBe(false);
  expect(data.istenenEvraklar[0]).toMatchObject({ geldiMi: false, dosyaGeldi: false });
  expect(data.ekBelgeler[0].geldiMi).toBe(true);
});

test('gönderilmiş aktif talepte müşteri bir dosyayı kaldırıp kalan dosyayla yeniden gönderebilir', async () => {
  const tarih = new Date('2026-12-23T10:00:00Z');
  Object.assign(kayit, { durum: 'tamamlandi', evrakTalepGonderimTarihi: tarih,
    evrakTalepGonderilenYanitSurumu: 4, evrakTalepGonderilenYayinSurumu: 2 });
  expect((await cagir(legacy.publicBilgi)).body.data).toMatchObject({ gonderildi: true, yuklemeSilinebilir: true });
  const res = await cagir(ctrl.publicYuklenenSil, dosyalar[0]._id);
  expect(res.statusCode).toBe(200);
  expect(res.body.data).toMatchObject({ gonderildi: false, gonderimTarihi: null, gonderimeHazir: true,
    yuklemeSilinebilir: true, tamamlanma: { gelen: 1 } });
  expect(res.body.data.yuklenenEvraklar.map(d => d.id)).toEqual([1, 2, 5].map(i => dosyalar[i]._id));
  const [filtre, degisim] = yaz.mock.calls[0];
  expect(filtre).toMatchObject({ durum: 'tamamlandi', evrakTalepGonderimTarihi: tarih,
    evrakTalepYanitSurumu: 4, evrakTalepYayinSurumu: 2, 'yuklenenEvraklar._id': dosyalar[0]._id });
  expect(degisim.$unset).toHaveProperty('evrakTalepGonderimTarihi');
  expect(degisim.$inc.evrakTalepYanitSurumu).toBe(1);
  expect(degisim.$set.durum).toBe('kismi_geldi');
  expect(degisim.$push.musterininKaldirdigiEvraklar.$each[0].dosya._id).toEqual(dosyalar[0]._id);
});

test('eski tamamlandı durumunda da silme açıktır, işlem sırasında değişen kayda yazılmaz', async () => {
  kayit.durum = 'tamamlandi';
  expect((await cagir(legacy.publicBilgi)).body.data.yuklemeSilinebilir).toBe(true);
  await cagir(ctrl.publicYuklenenIndir, dosyalar[0]._id);
  expect(indir).toHaveBeenCalledTimes(1);
  yaz.mockResolvedValueOnce({ matchedCount: 0, modifiedCount: 0 });
  expect((await cagir(ctrl.publicYuklenenSil, dosyalar[0]._id)).statusCode).toBe(409);
  expect(yaz).toHaveBeenCalledTimes(1);
});
