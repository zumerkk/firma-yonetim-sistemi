// 🧪 Belge Takip › Firma Maili'nden açılan İşlem & Evrak talebi
//
// Müşteri (22.09.2026): "'İşlem & Evrak' modülündeki yeni belge takibi mail kısmını, doğrudan 'Belge Takip'
// modülündeki mail gönderme kısmına da ekleyebilir miyiz bu 'mailde iste-evrak talebi kısmı da dahil (pop-up
// gibi olabilir ...)'? İki alanda da birebir aynı olsun isteniyor."
// Talep yine İşlem & Evrak talebi; Belge Takip talebine bağlanıyor ve firma oradan geliyor.

const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { ObjectId } = mongoose.Types;

const ctrl = require('../../controllers/islemEvrakController');
const IslemTuru = require('../../models/IslemTuru');
const IslemTalebi = require('../../models/IslemTalebi');
const svc = require('../../services/islemEvrak/islemEvrakService');

jest.setTimeout(60000);

let mem;
let app;
const user = { _id: new ObjectId(), adSoyad: 'Seda Durak', email: 's@t.com', rol: 'admin' };
const firmaA = new ObjectId();
const firmaB = new ObjectId();
const dtBagli = new ObjectId();
const dtFirmasiz = new ObjectId();
let tur;

beforeAll(async () => {
  mem = await MongoMemoryServer.create();
  await mongoose.connect(mem.getUri());
  const db = mongoose.connection.db;
  // Adres yalnız yetkili kişide (canlıda 1259 firmanın 588'i böyle)
  await db.collection('firmas').insertMany([
    { _id: firmaA, tamUnvan: 'GLOBTEKS TEKSTİL A.Ş.', firmaEmail: '', yetkiliKisiler: [{ adSoyad: 'Ayşe Yılmaz', eposta1: 'ayse@globteks.com', eposta2: '' }] },
    { _id: firmaB, tamUnvan: 'BAŞKA FİRMA LTD.', firmaEmail: 'info@baska.com', yetkiliKisiler: [] }
  ]);
  await db.collection('dosyatakips').insertMany([
    { _id: dtBagli, firma: firmaA, takipId: 'DT2026301', talepTuru: 'Belge Başvuru Talebi', ytbNo: '568289',
      firmaMailleri: [{ alicilar: ['muhasebe@globteks.com'], cc: ['patron@globteks.com'], konu: 'Eksikler', govde: '-', tarih: new Date('2026-09-10') }] },
    { _id: dtFirmasiz, takipId: 'DT2026302', talepTuru: 'Belge Başvuru Talebi' }
  ]);
  tur = await IslemTuru.create({
    kod: 'yeni_belge_test', ad: 'Yeni Belge Talebi',
    mailKonusu: 'Evrak Talebi ({firmaAdi})', mailGovdesi: 'Sayın {firmaAdi},\n{evrakListesi}\n{uploadLink}',
    istenenEvraklar: [{ ad: 'Vergi Levhası', zorunlu: true }, { ad: 'İmza Sirküleri', zorunlu: true }, { ad: 'Kapasite Raporu', zorunlu: false }]
  });

  app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = user; next(); });
  app.post('/talepler', ctrl.talepOlustur);
  app.get('/talepler', ctrl.talepListe);
  app.get('/talepler/:id', ctrl.talepDetay);
  app.patch('/talepler/:id', ctrl.talepGuncelle);
  app.delete('/talepler/:id', ctrl.talepSil);
  app.get('/talepler/:id/mail-onizle', ctrl.talepMailOnizle);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mem) await mem.stop();
});

beforeEach(async () => { await IslemTalebi.deleteMany({}); });

// Geçmiş kayıt fixture'ı: eski HTTP oluşturması kapalı, ortak iç servis yeni
// Evrak Talep sistemi ve geçmiş kayıt uyumluluğu için kullanılmaya devam eder.
const olustur = (govde) => svc.talepOlustur({ islemTuruId: String(tur._id), ...govde, user });

describe('Belge Takip talebinden evrak talebi', () => {
  test('firma Belge Takip talebinden gelir, talep ona bağlanır, alıcılar son firma mailinden', async () => {
    const t = await olustur({ dosyaTakipId: String(dtBagli) });
    expect(String(t.firma)).toBe(String(firmaA));
    expect(String(t.dosyaTakip)).toBe(String(dtBagli));
    expect(t.firmaAdi).toBe('GLOBTEKS TEKSTİL A.Ş.');
    // Belge Takip'in firma mailindeki kuralla aynı: en son gönderilen maildeki alıcı + CC
    expect(t.mailAlicilar).toEqual(['muhasebe@globteks.com']);
    expect(t.mailCc).toEqual(['patron@globteks.com']);
    // Evrak listesi İşlem & Evrak şablonundan, "Mailde iste" işaretleriyle
    expect(t.istenenEvraklar.map((e) => [e.ad, e.zorunlu])).toEqual([['Vergi Levhası', true], ['İmza Sirküleri', true], ['Kapasite Raporu', false]]);
  });

  test('başka firmayla açılmaya çalışılırsa reddedilir', async () => {
    await expect(olustur({ dosyaTakipId: String(dtBagli), firmaId: String(firmaB) })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    expect(await IslemTalebi.countDocuments()).toBe(0);
  });

  test('firması olmayan Belge Takip talebi 400, olmayan talep 404', async () => {
    await expect(olustur({ dosyaTakipId: String(dtFirmasiz) })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(olustur({ dosyaTakipId: String(new ObjectId()) })).rejects.toMatchObject({ code: 'TALEP_NOT_FOUND' });
  });

  test('Belge Takip sekmesi yalnız o talepten açılanları listeler', async () => {
    await olustur({ dosyaTakipId: String(dtBagli) });
    await olustur({ firmaId: String(firmaB) });
    const r = await request(app).get('/talepler').query({ dosyaTakip: String(dtBagli) });
    expect(r.body.data).toHaveLength(1);
    expect(r.body.data[0]).toMatchObject({ istenenSayisi: 2, gelenSayisi: 0 });
    expect((await request(app).get('/talepler')).body.data).toHaveLength(2);
    expect((await request(app).get('/talepler').query({ dosyaTakip: 'bozuk' })).body.data).toEqual([]);
  });

  test('talep detayı hangi Belge Takip talebinden açıldığını söyler', async () => {
    const t = await olustur({ dosyaTakipId: String(dtBagli) });
    const d = await request(app).get(`/talepler/${t._id}`);
    expect(d.body.data.dosyaTakipOzet).toMatchObject({ takipId: 'DT2026301', talepTuru: 'Belge Başvuru Talebi' });
  });
});

describe('İşlem & Evrak varsayılan alıcıları', () => {
  // Eskiden yetkili kişilerde olmayan `email` alanı okunuyordu: adresi yalnız yetkili kişide duran
  // firmada "Kime" boş geliyordu
  test('firma e-postası yoksa yetkili kişinin e-postası gelir', async () => {
    await mongoose.connection.db.collection('dosyatakips').updateOne({ _id: dtBagli }, { $set: { firmaMailleri: [] } });
    try {
      const t = await olustur({ firmaId: String(firmaA) });
      expect(t.mailAlicilar).toEqual(['ayse@globteks.com']);
      expect(t.firmaEmail).toBe('ayse@globteks.com');
    } finally {
      await mongoose.connection.db.collection('dosyatakips').updateOne({ _id: dtBagli }, {
        $set: { firmaMailleri: [{ alicilar: ['muhasebe@globteks.com'], cc: ['patron@globteks.com'], konu: 'Eksikler', govde: '-', tarih: new Date('2026-09-10') }] }
      });
    }
  });

  test('daha önce bu firmaya İşlem & Evrak maili gittiyse o alıcılar', async () => {
    await IslemTalebi.create({
      firma: firmaB, islemTuru: tur._id, mailAlicilar: ['yeni@baska.com'], mailCc: [],
      mailGonderimSayisi: 1, sonMailTarihi: new Date('2026-09-20')
    });
    const t = await olustur({ firmaId: String(firmaB) });
    expect(t.mailAlicilar).toEqual(['yeni@baska.com']);
  });
});


describe('Adımlı evrak maili', () => {
  test('işlem türü seçmeden doğrudan şablonla oluşturur', async () => {
    const t = await svc.talepOlustur({ dosyaTakipId: dtBagli, user });
    expect(String(t.islemTuru)).toBe(String(tur._id));
    expect(t.mailGovdesi).toBe('');
    expect(t.istenenEvraklar).toHaveLength(3);
  });

  test('3000 karakter saklanır, sınır aşımı reddedilir; taslak referans ve seçili evrakları içerir', async () => {
    const r = await olustur({ dosyaTakipId: String(dtBagli) });
    const url = `/talepler/${r._id}`;
    const metin = 'Ö'.repeat(3000);
    expect((await request(app).patch(url).send({ talepMetni: metin })).status).toBe(200);
    expect((await request(app).patch(url).send({ talepMetni: metin + 'X' })).status).toBe(400);
    const taslak = await request(app).get(`${url}/mail-onizle`);
    expect(taslak.status).toBe(200);
    const body = taslak.body.data.body;
    expect(body).toContain('Sayın GLOBTEKS TEKSTİL A.Ş. Yetkilisi');
    expect(body).toContain('568289 / DT2026301');
    expect(body).toContain(metin);
    expect(body).toContain('Vergi Levhası');
    expect(body).not.toContain('Kapasite Raporu');
    expect(body.indexOf(metin)).toBeLessThan(body.indexOf(taslak.body.data.uploadLink));
    expect(body.indexOf(taslak.body.data.uploadLink)).toBeLessThan(body.indexOf('Vergi Levhası'));
    expect((await request(app).get(url)).body.data.talepMetni).toBe(metin);
  });

  test('talebi silmek listeden kaldırır ve public bağlantıyı kapatır', async () => {
    const r = await olustur({ dosyaTakipId: String(dtBagli) });
    const url = `/talepler/${r._id}`;
    await request(app).get(`${url}/mail-onizle`);
    const t = await IslemTalebi.findById(r._id);
    expect(t.uploadToken).toBeTruthy();
    expect((await request(app).delete(url)).status).toBe(200);
    expect((await request(app).get('/talepler')).body.data).toHaveLength(0);
    const svc = require('../../services/islemEvrak/islemEvrakService');
    expect(await svc.resolveByToken(t.uploadToken)).toBeNull();
    expect(await IslemTalebi.findById(t._id)).not.toBeNull();
  });
});
