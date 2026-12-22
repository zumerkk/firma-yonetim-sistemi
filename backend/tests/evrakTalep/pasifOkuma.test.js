const mongoose = require('mongoose');
const DosyaTakip = require('../../models/DosyaTakip');
const IslemTalebi = require('../../models/IslemTalebi');
const svc = require('../../services/islemEvrak/evrakTalepService');
const ortak = require('../../services/islemEvrak/islemEvrakService');
const ctrl = require('../../controllers/evrakTalepController');
const legacy = require('../../controllers/islemEvrakController');
const storage = require('../../services/tesvikMakine/storageService');

const id = () => new mongoose.Types.ObjectId();
const token = 'aktif-firma-baglantisi';
let talep, params, evrak, gizli;

beforeEach(() => {
  const dosya = { _id: id(), firma: id() };
  evrak = id(); gizli = id();
  const ek = id();
  talep = new IslemTalebi({
    firma: dosya.firma, dosyaTakip: dosya._id, evrakTalepSistemi: true, evrakTalepYayinda: true,
    evrakTalepPasif: true, evrakTalepMetni: '<p>Belge</p><script>kotu()</script>',
    notlar: 'Özel not', mailAlicilar: ['personel@example.com'],
    istenenEvraklar: [
      { _id: evrak, ad: 'Vergi', yuklenememeNedeni: 'Mevcut not', ornekDosyalar: [
        { dosyaAdi: 'a.pdf', filePath: 'a' }, { dosyaAdi: 'b.pdf', filePath: 'b' }] },
      { _id: gizli, ad: 'Seçilmedi', zorunlu: false, ornekDosya: { dosyaAdi: 'gizli.pdf', filePath: 'gizli' } }
    ],
    firmaEkBelgeleri: [{ _id: ek, ad: 'Ek belge' }],
    mailEkleri: [{ dosyaAdi: 'ek.pdf', filePath: 'ek', aciklama: 'Ek açıklaması' }],
    yuklenenEvraklar: [evrak, ek, gizli, id()].map((istenenEvrakId, i) => ({
      istenenEvrakId, dosyaAdi: `belge-${i}.pdf`, filePath: `depo/${i}`
    }))
  });
  params = { id: talep.id, token };
  jest.spyOn(DosyaTakip, 'findOne').mockImplementation((q) => ({
    select: async () => q['evrakTalepBaglantisi.token'] === token && q['evrakTalepBaglantisi.aktif'] ? dosya : null
  }));
  jest.spyOn(IslemTalebi, 'findOne').mockImplementation(async (q) => {
    expect(q).toMatchObject({ dosyaTakip: dosya._id, firma: dosya.firma, evrakTalepSistemi: true, aktif: true, evrakTalepYayinda: true });
    return q._id === talep.id && talep.evrakTalepYayinda ? talep : null;
  });
});
afterEach(() => jest.restoreAllMocks());

test('pasif müşteri görünümü kayıtlı not ve dosyaları içerir, iç bilgileri ve yükleme anahtarını vermez', async () => {
  const yaz = jest.spyOn(IslemTalebi, 'findOneAndUpdate');
  const yukleme = jest.spyOn(ortak, 'resolveByToken');
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await ctrl.publicAc({ params, get: () => '' }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  const { data } = res.json.mock.calls[0][0];
  expect(data).toMatchObject({ metin: '<p>Belge</p>', pasif: true, gonderimeHazir: false,
    istenenEvraklar: [{ yuklenememeNedeni: 'Mevcut not' }], ekler: [{ aciklama: 'Ek açıklaması' }] });
  expect(data.yuklenenEvraklar.map((d) => d.dosyaAdi)).toEqual(['belge-0.pdf', 'belge-1.pdf']);
  expect(JSON.stringify(data)).not.toMatch(/filePath|fileUrl|uploadToken|Seçilmedi|Özel not|personel@example/);
  expect(yaz).not.toHaveBeenCalled(); expect(yukleme).not.toHaveBeenCalled();
  expect(svc.gorunum(talep)).toMatchObject({ pasif: true, metin: talep.evrakTalepMetni });
});

test('indirme yalnız izinli ek, örnek ve firmanın erişebildiği evrakları kapsar', async () => {
  const indir = (tur, dosyaId, sira) => svc.pasifDosyaBul({ ...params, tur, dosyaId: String(dosyaId) }, sira);
  await expect(indir('ek', talep.mailEkleri[0]._id)).resolves.toMatchObject({ filePath: 'ek' });
  await expect(indir('ornek', evrak, '1')).resolves.toMatchObject({ filePath: 'b' });
  await expect(indir('ornek', gizli)).rejects.toMatchObject({ status: 404 });
  await expect(indir('ornek', evrak, 2)).rejects.toMatchObject({ status: 404 });
  await expect(indir('yuklenen', talep.yuklenenEvraklar[0]._id)).resolves.toMatchObject({ filePath: 'depo/0' });
  await expect(indir('yuklenen', talep.yuklenenEvraklar[1]._id)).resolves.toMatchObject({ filePath: 'depo/1' });
  await expect(indir('yuklenen', talep.yuklenenEvraklar[2]._id)).rejects.toMatchObject({ status: 404 });
  await expect(indir('yuklenen', talep.yuklenenEvraklar[3]._id)).rejects.toMatchObject({ status: 404 });
  talep.evrakTalepPasif = false;
  await expect(indir('ek', talep.mailEkleri[0]._id)).rejects.toMatchObject({ status: 404 });
});

test('kapalı bağlantı, başka talep ve taslak indirmeye veya okumaya açılamaz', async () => {
  for (const q of [{ ...params, token: 'kapali' }, { ...params, id: String(id()) }, params]) {
    if (q === params) talep.evrakTalepYayinda = false;
    await expect(svc.publicAc(q.token, q.id)).rejects.toMatchObject({ status: 404 });
    await expect(svc.pasifDosyaBul({ ...q, tur: 'ek', dosyaId: talep.mailEkleri[0].id })).rejects.toMatchObject({ status: 404 });
  }
});

test('personel indirmesi açılırken açıklama, yükleme, yayın ve gönderim engelleri korunur', async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const dosya = { _id: talep.dosyaTakip, firma: talep.firma };
  DosyaTakip.findOne.mockReturnValue({ ...dosya, select: async () => dosya });
  IslemTalebi.findOne.mockImplementation((filtre) => ({
    select: async () => filtre.evrakTalepPasif?.$ne === true ? null : talep
  }));
  jest.spyOn(IslemTalebi, 'findById').mockResolvedValue(talep);
  const aktar = jest.spyOn(storage, 'serveFile').mockResolvedValue();
  const ekId = talep.mailEkleri[0].id;
  await ctrl.ekIndir({ params: { ...params, ekId } }, res);
  await legacy.talepDosyaIndir({ params: { ...params, dosyaId: talep.yuklenenEvraklar[0].id } }, res);
  expect(aktar.mock.calls.map(([d]) => d.filePath)).toEqual(['ek', 'depo/0']);
  await ctrl.ekGuncelle({ params: { ...params, ekId }, body: { aciklama: 'Yeni' } }, res);
  expect(res.status).toHaveBeenCalledWith(409);
  await expect(svc.talepGuncelle(talep.id, { metin: 'Yeni' })).rejects.toMatchObject({ status: 409 });
  await expect(svc.yayinla(talep.id)).rejects.toMatchObject({ status: 409 });
  await expect(ortak.resolveByToken('eski-yukleme-anahtari')).resolves.toBeNull();
  await expect(svc.publicGonder(token, talep.id)).rejects.toMatchObject({ status: 404 });
});
