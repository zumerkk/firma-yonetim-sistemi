const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-evrak-talep-test-'));
process.env.TESVIK_UPLOAD_DIR = testDir;
process.env.CLOUDINARY_STORAGE_ENABLED = 'false';
const mongoose = require('mongoose');
const express = require('express');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
jest.mock('../../middleware/auth', () => ({
  authenticate: (req, res, next) => {
    const role = req.headers['x-role'];
    if (!role) return res.status(401).json({ success: false });
    req.user = { _id: req.headers['x-user-id'] || 'aaaaaaaaaaaaaaaaaaaaaaaa', rol: role, adSoyad: 'Test Danışman' }; next();
  },
  authorize: (...roles) => (req, res, next) => roles.includes(req.user?.rol) ? next() : res.status(403).json({ success: false })
}));
const DosyaTakip = require('../../models/DosyaTakip');
const Firma = require('../../models/Firma');
const IslemTuru = require('../../models/IslemTuru');
const IslemTalebi = require('../../models/IslemTalebi');
const Notification = require('../../models/Notification');
const EvrakTalepMetni = require('../../models/EvrakTalepMetni');
const EvrakTalepOrnegi = require('../../models/EvrakTalepOrnegi');
const DashboardGizleme = require('../../models/EvrakTalepDashboardGizleme');
const svc = require('../../services/islemEvrak/evrakTalepService');
const eski = require('../../services/islemEvrak/islemEvrakService');
const storage = require('../../services/tesvikMakine/storageService');
const app = express(); app.use(express.json());
app.use('/api/evrak-talep', require('../../routes/evrakTalep'));
app.use('/api/islem-evrak', require('../../routes/islemEvrak'));
const BASE = '/api/evrak-talep';
let mongo, caseId, otherCaseId, group;
const admin = (verb, url) => request(app)[verb](url).set('x-role', 'admin');
const user = { _id: new mongoose.Types.ObjectId('aaaaaaaaaaaaaaaaaaaaaaaa'), adSoyad: 'Test Danışman' };
const create = async (extra = {}, id = caseId) => {
 const r = await admin('post', `${BASE}/dosyalar/${id}/talepler`).send({ islemTuruId: String(group._id), metin: '<p>Özel talep metni</p>', ...extra });
 expect(r.status).toBe(201); return r.body.data;
};
const publish = async (id) => { const r = await admin('post', `${BASE}/talepler/${id}/yayinla`).send({}); if(r.status!==200)throw new Error(JSON.stringify(r.body)); return r.body.data; };
const token = async (id = caseId) => {const r = await admin('post', `${BASE}/dosyalar/${id}/link`).send({}); expect(r.status).toBe(200); return r.body.data.url.split('/').pop();};
const open = (t, id) => request(app).post(`${BASE}/public/${t}/talepler/${id}/ac`);
jest.setTimeout(60000);
beforeAll(async () => { mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri()); await Promise.all([IslemTalebi.init(), DosyaTakip.init()]); });
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); fs.rmSync(testDir, { recursive: true, force: true }); });
afterEach(() => jest.restoreAllMocks());
beforeEach(async () => {
 await Promise.all([DosyaTakip.deleteMany({}), Firma.deleteMany({}), IslemTuru.deleteMany({}), IslemTalebi.deleteMany({}), Notification.deleteMany({}), EvrakTalepMetni.deleteMany({}), EvrakTalepOrnegi.deleteMany({}), DashboardGizleme.deleteMany({})]);
 const f1 = new mongoose.Types.ObjectId(), f2 = new mongoose.Types.ObjectId(); caseId = new mongoose.Types.ObjectId(); otherCaseId = new mongoose.Types.ObjectId();
 await Firma.collection.insertMany([{_id:f1,tamUnvan:'Birinci Firma',vergiNoTC:'1111111111'}, {_id:f2,tamUnvan:'İkinci Firma',vergiNoTC:'2222222222'}]);
 await DosyaTakip.collection.insertMany([{ _id:caseId,firma:f1,firmaUnvan:'Birinci Firma',takipId:'DT-1',aktif:true,olusturanKullanici:user._id }, { _id:otherCaseId,firma:f2,firmaUnvan:'İkinci Firma',takipId:'DT-2',aktif:true,olusturanKullanici:user._id }]);
 group = await IslemTuru.create({kod:'deneme',ad:'Evrak Grubu',mailGovdesi:'Eski mail korunur',sorular:[{id:'Q',metin:'Soru'}], istenenEvraklar:[{ad:'Vergi Levhası',zorunlu:true},{ad:'İmza',zorunlu:true}]});
});

test('eski HTTP talep açma normal ve Firma Maili çağrılarında kapalıdır; yeni portal oluşturması sürer', async () => {
 const firma = (await DosyaTakip.findById(caseId)).firma;
 const olusturucu = jest.spyOn(eski, 'talepOlustur');
 for (const body of [{ firmaId: String(firma), islemTuruId: String(group._id) },
  { dosyaTakipId: String(caseId), islemTuruId: String(group._id) },
  { dosyaTakipId: String(caseId), evrakTalepSistemi: true }]) {
  const response = await admin('post', '/api/islem-evrak/talepler').send(body);
  expect(response.status).toBe(410); expect(response.body.code).toBe('LEGACY_CREATION_DISABLED');
  expect(response.body.message).toContain('Talep Takip > Evrak Talep');
 }
 expect(olusturucu).not.toHaveBeenCalled(); expect(await IslemTalebi.countDocuments()).toBe(0);
 expect((await request(app).post('/api/islem-evrak/talepler')).status).toBe(401);
 expect((await request(app).post('/api/islem-evrak/talepler').set('x-role', 'readonly')).status).toBe(403);
 const portal = await create(); expect(portal.evrakTalepSistemi).toBe(true); expect(portal.talepNo).toBe(1);
 expect(olusturucu).toHaveBeenCalledTimes(1); expect(await IslemTalebi.countDocuments()).toBe(1);
});

test('eski kayıt liste/detay/düzeltme/indirme ve müşteri bağlantısıyla kullanılmaya devam eder', async () => {
 const legacy = await eski.talepOlustur({ firmaId: (await DosyaTakip.findById(caseId)).firma, islemTuruId: group._id, dosyaTakipId: caseId, user });
 const stored = await storage.saveBuffer({ folderRel: 'legacy-existing', originalName: 'eski.txt', buffer: Buffer.from('legacy-file') });
 legacy.yuklenenEvraklar.push({ dosyaAdi: 'eski.txt', filePath: stored.relPath, mimeType: 'text/plain', istenenEvrakId: legacy.istenenEvraklar[0]._id });
 await eski.ensureUploadLink(legacy); await legacy.save();
 expect((await admin('get', '/api/islem-evrak/talepler')).body.data.map(t => t._id)).toEqual([String(legacy._id)]);
 expect((await admin('get', `/api/islem-evrak/talepler/${legacy._id}`)).status).toBe(200);
 const edit = await admin('patch', `/api/islem-evrak/talepler/${legacy._id}`).send({ notlar: 'Eski kayıt notu güncellendi' });
 expect(edit.status).toBe(200); expect(edit.body.data.notlar).toBe('Eski kayıt notu güncellendi');
 const file = await admin('get', `/api/islem-evrak/talepler/${legacy._id}/dosya/${legacy.yuklenenEvraklar[0]._id}/indir`);
 expect(file.status).toBe(200); expect(file.text).toBe('legacy-file');
 expect((await request(app).get(`/api/islem-evrak/public/${legacy.uploadToken}`)).status).toBe(200);
 expect((await request(app).post(`/api/islem-evrak/public/${legacy.uploadToken}/neden`).send({ istenenEvrakId: legacy.istenenEvraklar[1]._id, neden: 'Eski bağlantıda yeni yanıt' })).status).toBe(200);
});

test('metin ve liste yönetimi yalnız editöre açık; eski grup maili ve soruları korunur', async () => {
 expect((await request(app).get(`${BASE}/metinler`)).status).toBe(401);
 expect((await request(app).post(`${BASE}/metinler`).set('x-role','readonly').send({ad:'A',metin:'B'})).status).toBe(403);
 const m = await admin('post',`${BASE}/metinler`).send({ad:'Metin',metin:'<p>Merhaba<script>alert(1)</script></p>'}); expect(m.status).toBe(200); expect(m.body.data.metin).toBe('<p>Merhaba</p>');
 expect((await admin('put',`${BASE}/metinler/${m.body.data._id}`).send({ad:'Yeni',metin:'Yeni içerik'})).status).toBe(200);
 const g = await admin('put',`${BASE}/listeler/${group._id}`).send({ad:'Yeni Grup',istenenEvraklar:[{ad:'Yeni Evrak'}]}); expect(g.status).toBe(200); expect(g.body.data.mailGovdesi).toBe('Eski mail korunur'); expect(g.body.data.sorular).toHaveLength(1);
 await admin('delete',`${BASE}/metinler/${m.body.data._id}`); expect((await admin('get',`${BASE}/metinler`)).body.data).toEqual([]);
});

test('tek vaka bağlantısı çok sayıda numaralı talebi taşır, taslakları ve içerikleri açmadan göstermez', async () => {
 const first = await create(); const second = await create(); const hidden = await create();
 expect([first.talepNo,second.talepNo,hidden.talepNo]).toEqual([1,2,3]); await publish(first._id); await publish(second._id);
 const t = await token(); expect(await token()).toBe(t);
 const index = await request(app).get(`${BASE}/public/${t}`); expect(index.status).toBe(200); expect(index.body.data.talepler).toHaveLength(2);
 expect(index.headers['cache-control']).toBe('private, no-store');
 for(const row of index.body.data.talepler){expect(row.yeni).toBe(true);expect(row.metin).toBeUndefined();expect(row.uploadToken).toBeUndefined();expect(row.istenenEvraklar).toBeUndefined();}
 const firstOpen = await open(t,first._id); expect(firstOpen.status).toBe(200); expect(firstOpen.body.data.metin).toBe('<p>Özel talep metni</p>'); expect(firstOpen.body.data.gonderilenMail).toBeNull(); expect(firstOpen.body.data.uploadToken).toBeTruthy();
 const nextIndex = await request(app).get(`${BASE}/public/${t}`); expect(nextIndex.body.data.talepler.map(r=>r.yeni)).toEqual([false,true]);
 const detail = await admin('get',`${BASE}/dosyalar/${caseId}`); expect(detail.body.data.talepler[0].erisim.sayac).toBe(1); expect(detail.body.data.talepler[0].erisim.ilkTarih).toBeTruthy();
 const access = await admin('get',`${BASE}/erisimler`); expect(access.body.data.some(r=>r.talepNo===null)).toBe(true); expect(access.body.data.some(r=>r.talepNo===1)).toBe(true);
 expect((await admin('get','/api/islem-evrak/talepler')).body.data).toEqual([]);
});

test('eşzamanlı numaralar çakışmaz, başka vakadan talep açılamaz ve taslak erişilemez', async () => {
 const result = await Promise.all(Array.from({length:6},()=>create())); expect(new Set(result.map(r=>r.talepNo)).size).toBe(6);
 const other = await create({},otherCaseId); await publish(other._id); const otherToken = await token(otherCaseId);
 expect((await open(otherToken,result[0]._id)).status).toBe(404);
 const t = await token(); expect((await open(t,result[0]._id)).status).toBe(404);
});

test('kapatma ve yenileme hem kök hem alt bağlantıyı iptal eder; eski yazım kaydolmaz', async () => {
 const record = await create(); await publish(record._id); const t = await token();
 const opened = await open(t,record._id); const child = opened.body.data.uploadToken;
 expect((await request(app).get(`/api/islem-evrak/public/${child}`)).status).toBe(200);
 const stale = (await eski.resolveByToken(child)).talep;
 await admin('post',`${BASE}/dosyalar/${caseId}/link`).send({yenile:true});
 expect((await request(app).get(`${BASE}/public/${t}`)).status).toBe(404); expect(await eski.resolveByToken(child)).toBeNull();
 stale.firmaEkBelgeleri.push({ad:'Gecikmiş belge'}); await expect(stale.save()).rejects.toThrow(/geçerli değil/);
 const t2 = await token(); const child2=(await open(t2,record._id)).body.data.uploadToken; expect(await eski.resolveByToken(child2)).toBeTruthy();
 await admin('delete',`${BASE}/dosyalar/${caseId}/link`); expect(await eski.resolveByToken(child2)).toBeNull();
 expect((await request(app).post(`/api/islem-evrak/public/${child2}/neden`).send({istenenEvrakId:record.istenenEvraklar[0]._id,neden:'Bilgi'})).status).toBe(404);
});

test('açılma atomik sayılır; ilk bildirim tekrarlanmaz ve gelen dosyalar taslak değişiminde korunur', async () => {
 const record=await create(); await publish(record._id);const t=await token();
 const results=await Promise.all(Array.from({length:4},()=>open(t,record._id)));expect(results.every(r=>r.status===200)).toBe(true);
 const saved=await IslemTalebi.findById(record._id);expect(saved.evrakTalepErisim.sayac).toBe(4);expect(await Notification.countDocuments({title:'Evrak talebi açıldı'})).toBe(1);
 const child=results[0].body.data.uploadToken;
 const note=await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({istenenEvrakId:record.istenenEvraklar[0]._id,neden:'Bilgi notu'});expect(note.status).toBe(200);
 const revised=await admin('patch',`${BASE}/talepler/${record._id}`).send({metin:'Yeni taslak',istenenEvraklar:record.istenenEvraklar.slice().reverse()});expect(revised.status).toBe(200);expect(revised.body.data.yayinda).toBe(false);expect(revised.body.data.istenenEvraklar[1].yuklenememeNedeni).toBe('Bilgi notu');
 expect((await request(app).get(`${BASE}/public/${t}`)).body.data.talepler).toEqual([]);expect(await eski.resolveByToken(child)).toBeNull();
 await publish(record._id);const rows=(await request(app).get(`${BASE}/public/${t}`)).body.data.talepler;expect(rows[0].yeni).toBe(true);
});

test('ekler açıklamayla yüklenir, indirilir; dosya referansı ve açıklama yalnız o talepte paylaşılır', async () => {
 const record=await create();const other=await create({},otherCaseId);
 const up=await admin('post',`${BASE}/talepler/${record._id}/ekler`).field('aciklama','Örnek form').attach('dosyalar',Buffer.from('example-content'),{filename:'ornek.txt',contentType:'text/plain'});expect(up.status).toBe(200);expect(up.body.data.ekler[0].aciklama).toBe('Örnek form');const ek=up.body.data.ekler[0];
 expect((await admin('get',`${BASE}/talepler/${other._id}/ekler/${ek._id}/indir`)).status).toBe(404);
 await publish(record._id);const t=await token();const child=(await open(t,record._id)).body.data.uploadToken;
 const view=await request(app).get(`/api/islem-evrak/public/${child}`);expect(view.body.data.ekler[0].aciklama).toBe('Örnek form');expect(view.body.data.ekler[0].filePath).toBeUndefined();
 const file=await request(app).get(`/api/islem-evrak/public/${child}/mail-eki/${ek._id}`);expect(file.status).toBe(200);expect(file.text).toBe('example-content');
 const edit=await admin('patch',`${BASE}/talepler/${record._id}/ekler/${ek._id}`).send({aciklama:'Güncel'});expect(edit.body.data.yayinda).toBe(false);expect(await eski.resolveByToken(child)).toBeNull();
});

test('örnekler sunucuda yüklenmiş veya önceki kayıtlı örnek olmalı; keyfi yerel/yabancı yol reddedilir', async () => {
 const bad={ad:'Yeni Evrak',ornekDosyalar:[{dosyaAdi:'x.txt',filePath:'../outside.txt',fileUrl:'http://127.0.0.1/?cloudinary.com'}]};
 expect((await admin('post',`${BASE}/listeler`).send({ad:'Kötü Liste',istenenEvraklar:[bad]})).status).toBe(400);
 const uploaded=await admin('post',`${BASE}/listeler/ornek-yukle`).field('turAd','Yeni').attach('dosyalar',Buffer.from('sample'),{filename:'sample.txt',contentType:'text/plain'});expect(uploaded.status).toBe(200);
 const created=await admin('post',`${BASE}/listeler`).send({ad:'Güvenli Liste',istenenEvraklar:[{ad:'Evrak',ornekDosyalar:[uploaded.body.data]}]});expect(created.status).toBe(200);
 const record=await create();expect((await admin('patch',`${BASE}/talepler/${record._id}`).send({istenenEvraklar:[bad]})).status).toBe(400);
 expect((await admin('patch',`/api/islem-evrak/talepler/${record._id}`).send({istenenEvraklar:[bad]})).status).toBe(400);
});

test('eski işlem taleplerinin bağlantısı, DTOsu ve mail görünümü değişmez', async () => {
 const legacy=await eski.talepOlustur({firmaId:(await DosyaTakip.findById(caseId)).firma,islemTuruId:group._id,user});
 await eski.ensureUploadLink(legacy);const before=await eski.resolveByToken(legacy.uploadToken);expect(before.talep).toBeTruthy();
 const result=await request(app).get(`/api/islem-evrak/public/${legacy.uploadToken}`);expect(result.status).toBe(200);expect(result.body.data.evrakTalepSistemi).toBeUndefined();expect(result.body.data.metin).toBeUndefined();
});

test('eski bağlantıda bekleyen açılma yeni neslin alt bağlantısını ezmez', async () => {
 const record=await create();await publish(record._id);const t=await token();
 const update=IslemTalebi.updateOne.bind(IslemTalebi);let basladi,devam;let bekle=true;
 const baslangic=new Promise(resolve=>{basladi=resolve;});const durak=new Promise(resolve=>{devam=resolve;});
 jest.spyOn(IslemTalebi,'updateOne').mockImplementation((filter,change,...args)=>{
  if(bekle&&change.$set?.uploadToken){bekle=false;basladi();return durak.then(()=>update(filter,change,...args));}
  return update(filter,change,...args);
 });
 const eskiAc=svc.publicAc(t,record._id).then(value=>({value}),error=>({error}));await baslangic;
 await svc.linkUret(caseId,true);const t2=await token();const yeni=await svc.publicAc(t2,record._id);
 expect(await eski.resolveByToken(yeni.uploadToken)).toBeTruthy();devam();
 expect((await eskiAc).error.status).toBe(404);expect(await eski.resolveByToken(yeni.uploadToken)).toBeTruthy();
});

test('depo işlemi sırasında bağlantı iptal edilirse yükleme kaydolmaz ve yeni dosya temizlenir', async () => {
 const record=await create();await publish(record._id);const t=await token();const child=(await open(t,record._id)).body.data.uploadToken;
 const kaydet=eski.dosyaKaydet;let basladi,devam,kayit;
 const baslangic=new Promise(resolve=>{basladi=resolve;});const durak=new Promise(resolve=>{devam=resolve;});
 jest.spyOn(eski,'dosyaKaydet').mockImplementation(async(...args)=>{kayit=await kaydet(...args);basladi();await durak;return kayit;});
 const upload=request(app).post(`/api/islem-evrak/public/${child}`).field('istenenEvrakId',record.istenenEvraklar[0]._id).attach('dosyalar',Buffer.from('pending-upload'),{filename:'pending.txt',contentType:'text/plain'}).then(r=>r);
 await baslangic;await svc.linkKapat(caseId);devam();const result=await upload;
 expect(result.status).toBe(409);expect((await IslemTalebi.findById(record._id)).yuklenenEvraklar).toHaveLength(0);
 expect(fs.existsSync(path.join(testDir,kayit.filePath))).toBe(false);
});

test('var olan talep başka kayıtlı listeye ve varyanta geçirilebilir; örnek kaynağı doğrulanır ve eski cevaplar korunur', async () => {
 const record=await create();
 await IslemTalebi.updateOne({_id:record._id},{$push:{yuklenenEvraklar:{dosyaAdi:'eski.txt',istenenEvrakId:record.istenenEvraklar[0]._id}}});
 const saved=await storage.saveBuffer({folderRel:'Islem_Evrak/_Sablonlar/Eski',originalName:'legacy.txt',buffer:Buffer.from('örnek')});
 const ornek={dosyaAdi:saved.fileName,filePath:saved.relPath,fileUrl:saved.fileUrl,mimeType:'text/plain',fileSize:6};
 const next=await IslemTuru.create({kod:'eski-liste',ad:'Diğer Liste',istenenEvraklar:[],varyantlar:[
  {kod:'sirket',ad:'Şirket',istenenEvraklar:[{ad:'Yeni Belge',ornekDosyalar:[ornek]}]}
 ]});
 expect(await EvrakTalepOrnegi.exists({ozet:svc.ornekOzeti(ornek)})).toBeNull();
 const changed=await admin('patch',`${BASE}/talepler/${record._id}`).send({islemTuruId:String(next._id),varyantKod:'sirket',
  metin:'Güncel metin',istenenEvraklar:[{ad:'Yeni Belge',ornekDosyalar:[ornek]}]});
 expect(changed.status).toBe(200);expect(changed.body.data.islemTuru).toBe(String(next._id));
 expect(changed.body.data.islemTuruAdi).toBe('Diğer Liste');expect(changed.body.data.varyantKod).toBe('sirket');
 expect(changed.body.data.talepNo).toBe(record.talepNo);expect(changed.body.data.dosyaTakip).toBe(String(caseId));
 expect(changed.body.data.yuklenenEvraklar).toHaveLength(1);expect(changed.body.data.istenenEvraklar[0].ornekDosyalar[0].filePath).toBe(ornek.filePath);
 const bad=await admin('patch',`${BASE}/talepler/${record._id}`).send({islemTuruId:String(next._id),varyantKod:'sirket',
  istenenEvraklar:[{ad:'Yeni Belge',ornekDosyalar:[{...ornek,filePath:'../keyfi.txt'}]}]});expect(bad.status).toBe(400);
 expect((await admin('patch',`${BASE}/talepler/${record._id}`).send({islemTuruId:String(group._id),varyantKod:'yok'})).status).toBe(400);
 await IslemTuru.updateOne({_id:next._id},{$set:{aktif:false}});
 const same=await admin('patch',`${BASE}/talepler/${record._id}`).send({islemTuruId:String(next._id),varyantKod:'sirket',metin:'Şablon pasif olsa da düzeltilebilir'});
 expect(same.status).toBe(200);expect(same.body.data.istenenEvraklar[0].ornekDosyalar[0].filePath).toBe(ornek.filePath);
});

const dosyaEkle = async (id, evrakId, extra = {}) => {
 const talep = await IslemTalebi.findById(id);
 talep.yuklenenEvraklar.push({ istenenEvrakId: evrakId, dosyaAdi: 'evrak.txt', yuklemeTarihi: new Date(), ...extra });
 talep.durumTazele(); await talep.save(); return talep;
};
const gonder = (t, id) => request(app).post(`${BASE}/public/${t}/talepler/${id}/gonder`);

test.each([BASE, '/api/islem-evrak'])('%s kaldırma talebi listeden ve public bağlantıdan çıkarır; dosyalar ve diğer talepler korunur', async (base) => {
 const record = await create(); const other = await create(); await publish(record._id); await publish(other._id);
 const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 const otherChild = (await open(t, other._id)).body.data.uploadToken;
 const stored = await storage.saveBuffer({ folderRel: 'test-retained', originalName: 'korunacak.txt', buffer: Buffer.from('customer-document') });
 await dosyaEkle(record._id, record.istenenEvraklar[0]._id, { filePath: stored.relPath });
 const stale = (await eski.resolveByToken(child)).talep;
 expect((await request(app).delete(`${base}/talepler/${record._id}`)).status).toBe(401);
 expect((await request(app).delete(`${base}/talepler/${record._id}`).set('x-role', 'readonly')).status).toBe(403);
 expect((await request(app).delete(`${base}/talepler/${record._id}`).set('x-role', 'kullanici')).status).toBe(200);
 const removed = await IslemTalebi.findById(record._id).select('+evrakTalepBaglantiOzeti');
 expect(removed).toMatchObject({ aktif: false, evrakTalepYayinda: false, durum: 'iptal' });
 expect(removed.uploadToken).toBeUndefined(); expect(removed.evrakTalepBaglantiOzeti).toBeUndefined();
 expect(removed.yuklenenEvraklar).toHaveLength(1); expect(fs.existsSync(path.join(testDir, stored.relPath))).toBe(true);
 expect((await admin('get', `${BASE}/dosyalar/${caseId}`)).body.data.talepler.map(r => r._id)).toEqual([other._id]);
 expect((await request(app).get(`${BASE}/public/${t}`)).body.data.talepler.map(r => r._id)).toEqual([other._id]);
 expect((await open(t, record._id)).status).toBe(404);
 expect((await request(app).get(`/api/islem-evrak/public/${child}`)).status).toBe(404);
 expect((await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'Gecikmiş yanıt' })).status).toBe(404);
 stale.firmaEkBelgeleri.push({ ad: 'Gecikmiş belge' }); await expect(stale.save()).rejects.toMatchObject({ status: 409 });
 expect(await eski.resolveByToken(otherChild)).toBeTruthy(); expect(await token()).toBe(t);
 expect((await admin('delete', `${base}/talepler/${record._id}`)).status).toBe(404);
});

test('ilerleme farklı dosya yuvalarını sayar; kayıtlı bilgi notu gönderime izin verir ama dosya sayılmaz', async () => {
 const record = await create({ istenenEvraklar: [{ ad: 'Fatura' }, { ad: 'Yevmiye' }, { ad: 'İstenmeyen', zorunlu: false }] });
 await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 await dosyaEkle(record._id, record.istenenEvraklar[0]._id);
 await dosyaEkle(record._id, record.istenenEvraklar[0]._id);
 await dosyaEkle(record._id, record.istenenEvraklar[2]._id);
 await dosyaEkle(record._id, null);
 await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[1]._id, neden: 'Sonra gönderilecek' });
 const publicData = (await request(app).get(`/api/islem-evrak/public/${child}`)).body.data;
 expect(publicData.tamamlanma).toEqual({ gelen: 1, istenen: 2, oran: 50 }); expect(publicData.gonderildi).toBe(false);
 expect(publicData.gonderimeHazir).toBe(true);
 expect(publicData.istenenEvraklar[0]).toMatchObject({ dosyaGeldi: true, aciklamaGecerli: false });
 expect(publicData.istenenEvraklar[1]).toMatchObject({ dosyaGeldi: false, aciklamaGecerli: true });
 const mixed = await gonder(t, record._id); expect(mixed.status).toBe(200);
 expect(mixed.body.data).toMatchObject({ gonderimeHazir: true, gonderildi: true, tamamlanma: { gelen: 1, istenen: 2, oran: 50 } });
 const row = (await request(app).get(`${BASE}/public/${t}`)).body.data.talepler[0];
 expect(row.tamamlanma).toEqual(publicData.tamamlanma); expect(row.gonderildi).toBe(true); expect(row.gonderimeHazir).toBe(true); expect(row.istenenEvraklar).toBeUndefined();
 await dosyaEkle(record._id, record.istenenEvraklar[1]._id);
 const before = await IslemTalebi.findById(record._id); expect(before.durum).not.toBe('tamamlandi');
 const submitted = await gonder(t, record._id); expect(submitted.status).toBe(200);
 expect(submitted.body.data).toMatchObject({ gonderildi: true, tamamlanma: { gelen: 2, istenen: 2, oran: 100 } });
 expect((await gonder(t, record._id)).body.data.gonderimTarihi).toBe(submitted.body.data.gonderimTarihi);
 expect((await IslemTalebi.findById(record._id)).durum).toBe('tamamlandi');
 expect((await DosyaTakip.findById(caseId)).anaAsama).toBe('MURACAAT_ONCESI');
 const staff = (await admin('get', `${BASE}/dosyalar/${caseId}`)).body.data.talepler[0];
 expect(staff.gonderildi).toBe(true); expect(staff.gonderimTarihi).toBe(submitted.body.data.gonderimTarihi);
});

test('gönderim talep/vaka kapsamında kalır; eşzamanlı tekrar gönderim aynı tarihi korur ve değişiklikte geri açılır', async () => {
 const record = await create(); await publish(record._id); const t = await token(); await open(t, record._id);
 for (const e of record.istenenEvraklar) await dosyaEkle(record._id, e._id);
 const other = await create({}, otherCaseId); await publish(other._id); const otherToken = await token(otherCaseId);
 expect((await gonder(otherToken, record._id)).status).toBe(404); expect((await gonder('bad-token', record._id)).status).toBe(404);
 const results = await Promise.all(Array.from({ length: 3 }, () => gonder(t, record._id)));
 expect(results.map(r => r.status)).toEqual([200, 200, 200]);
 expect(new Set(results.map(r => r.body.data.gonderimTarihi)).size).toBe(1);
 await dosyaEkle(record._id, record.istenenEvraklar[0]._id);
 expect((await svc.dosyaVerisi(caseId)).talepler[0].gonderildi).toBe(false);
 expect((await gonder(t, record._id)).status).toBe(200);
 await admin('patch', `${BASE}/talepler/${record._id}`).send({ metin: 'Personel güncelledi' });
 expect((await svc.dosyaVerisi(caseId)).talepler[0].gonderildi).toBe(false);
 expect((await gonder(t, record._id)).status).toBe(404);
 await publish(record._id); await open(t, record._id); expect((await gonder(t, record._id)).status).toBe(200);
 const talep = await IslemTalebi.findById(record._id);
 talep.istenenEvraklar[0].tekrarIstemeTarihi = new Date(Date.now() + 1000); talep.durumTazele(); await talep.save();
 const summary = (await svc.dosyaVerisi(caseId)).talepler[0];
 expect(summary.gonderildi).toBe(false); expect(summary.tamamlanma).toEqual({ gelen: 1, istenen: 2, oran: 50 });
 expect((await gonder(t, record._id)).status).toBe(400);
});

test('gönderim sırasında belgeler değişirse eski tamamlanma kararı kaydolmaz', async () => {
 const record = await create(); await publish(record._id); const t = await token(); await open(t, record._id);
 for (const e of record.istenenEvraklar) await dosyaEkle(record._id, e._id);
 const update = IslemTalebi.findOneAndUpdate.bind(IslemTalebi); let basladi, devam;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(IslemTalebi, 'findOneAndUpdate').mockImplementation((filter, change, ...args) => {
  if (change.$set?.evrakTalepGonderimTarihi) { basladi(); return durak.then(() => update(filter, change, ...args)); }
  return update(filter, change, ...args);
 });
 const pending = svc.publicGonder(t, record._id).then(value => ({ value }), error => ({ error }));
 await baslangic; await dosyaEkle(record._id, record.istenenEvraklar[0]._id); devam();
 expect((await pending).error.status).toBe(409);
 const current = (await svc.dosyaVerisi(caseId)).talepler[0]; expect(current.gonderildi).toBe(false); expect(current.yuklenenEvraklar).toHaveLength(3);
});

test('Dashboard yalnız hazırlayan/takip eden kişinin aşama1/2/3 kayıtlarını ve her evrak talebini ayrı gösterir', async () => {
 const baskasi = new mongoose.Types.ObjectId();
 await DosyaTakip.updateOne({ _id: caseId }, { $set: { anaAsama: 'MURACAAT_ONCESI', durum: '2.1.4_MURACAAT_HAZIRLANIYOR', 'muraacatOncesi.muraacatHazirlayanPersonel': user._id } });
 await DosyaTakip.updateOne({ _id: otherCaseId }, { $set: { anaAsama: 'MURACAAT_ONCESI', 'muraacatOncesi.muraacatHazirlayanPersonel': baskasi } });
 const f = (await DosyaTakip.findById(caseId)).firma;
 await Firma.updateOne({ _id: f }, { $set: { firmaIl: 'Ankara', firmaIlce: 'Çankaya' } });
 const ekDosya = async (no, stage, assignments, extra = {}) => {
  const id = new mongoose.Types.ObjectId(); await DosyaTakip.collection.insertOne({ _id: id, firma: f, firmaUnvan: `Firma ${no}`, takipId: `DT-${no}`,
   aktif: true, anaAsama: stage, durum: stage === 'KURUM_EKSIK' ? '2.2.3_KURUM_EKSIK' : '2.2.1_KURUM_DEGERLENDIRME',
   talepTuru: 'Belge Başvuru Talebi', ...assignments, ...extra }); return id;
 };
 const second = await ekDosya(3, 'KURUM_DEGERLENDIRME', { muraacatSonrasi: { takibiYapanPersonel: user._id } }, { etuysTakip: { isaretli: true }, ytbNo: '12345' });
 const third = await ekDosya(4, 'KURUM_EKSIK', { muraacatSonrasi: { takibiYapanPersonel: baskasi, ekTakipEdenler: [user._id] } });
 await ekDosya(5, 'KURUM_SONUCLANMA', { muraacatSonrasi: { takibiYapanPersonel: user._id } });
 await ekDosya(6, 'MURACAAT_ONCESI', { olusturanKullanici: user._id });
 const closure = await ekDosya(7, 'MURACAAT_ONCESI', { muraacatOncesi: { muraacatHazirlayanPersonel: user._id } }, { talepTuru: 'Belge Kapatma Revize Talebi' });
 const a = await create(); const b = await create(); await publish(b._id); const thirdRequest = await create({}, third); await create({}, second); await create({}, otherCaseId);
 const t = await token(); await open(t, b._id);
 const result = await admin('get', `${BASE}/dashboard`); expect(result.status).toBe(200); const data = result.body.data;
 expect(data.muracaatOncesi.map(r => r._id)).toEqual([String(caseId)]);
 expect(data.kurumDegerlendirme.map(r => r._id)).toEqual([String(second)]); expect(data.kurumDegerlendirme[0]).toMatchObject({ etuysTakip: { isaretli: true }, ytbNo: '12345' });
 expect(data.kurumEksik.map(r => r._id)).toEqual([String(third)]);
 expect(data.evrakBeklenenler.map(r => r._id)).toEqual([b._id, a._id, thirdRequest._id]);
 expect(data.evrakBeklenenler[0]).toMatchObject({ dosyaTakipId: String(caseId), talepNo: 2, yayinda: true, gonderildi: false,
  tamamlanma: { gelen: 0, istenen: 2, oran: 0 }, firmaIl: 'ANKARA', firmaIlce: 'ÇANKAYA', anaAsamaEtiketi: '1. Müracaat Öncesi' });
 expect(data.evrakBeklenenler[1].yayinda).toBe(false); expect(data.evrakBeklenenler[0].sonGirisTarihi).toBeTruthy();
 const closures = (await admin('get', `${BASE}/dashboard?kapama=1`)).body.data;
 expect(closures.muracaatOncesi.map(r => r._id)).toEqual([String(closure)]); expect(closures.evrakBeklenenler).toEqual([]);
 expect((await request(app).get(`${BASE}/dashboard`)).status).toBe(401);
});

test('Dashboard gizleme kişiye/tabloda tek satıra özgüdür; gizlileri gösterme ve geri alma talebi değiştirmez', async () => {
 const digerKullanici = new mongoose.Types.ObjectId();
 await DosyaTakip.updateOne({ _id: caseId }, { $set: { anaAsama: 'MURACAAT_ONCESI', 'muraacatOncesi.muraacatHazirlayanPersonel': user._id,
  'muraacatSonrasi.takibiYapanPersonel': digerKullanici } });
 const record = await create(); const other = await create(); await publish(record._id); const t = await token();
 const before = await DosyaTakip.findById(caseId).lean();
 expect((await admin('patch', `${BASE}/dashboard/evrak/${record._id}/gizle`).send({ gizli: true })).status).toBe(200);
 let data = (await admin('get', `${BASE}/dashboard`)).body.data;
 expect(data.evrakBeklenenler.map(r => r._id)).toEqual([other._id]); expect(data.muracaatOncesi).toHaveLength(1);
 data = (await admin('get', `${BASE}/dashboard?gizlileriGoster=1`)).body.data;
 expect(data.evrakBeklenenler.find(r => r._id === record._id).gizli).toBe(true);
 const diger = await request(app).get(`${BASE}/dashboard`).set('x-role', 'kullanici').set('x-user-id', String(digerKullanici));
 expect(diger.body.data.evrakBeklenenler).toHaveLength(2); expect(diger.body.data.evrakBeklenenler.every(r => !r.gizli)).toBe(true);
 expect((await DosyaTakip.findById(caseId).lean()).updatedAt).toEqual(before.updatedAt);
 expect((await admin('get', `${BASE}/dosyalar/${caseId}`)).body.data.talepler).toHaveLength(2);
 expect((await request(app).get(`${BASE}/public/${t}`)).body.data.talepler).toHaveLength(1);
 expect((await admin('patch', `${BASE}/dashboard/evrak/${record._id}/gizle`).send({ gizli: false })).status).toBe(200);
 expect((await admin('get', `${BASE}/dashboard`)).body.data.evrakBeklenenler).toHaveLength(2);
 expect((await admin('patch', `${BASE}/dashboard/talep/${caseId}/gizle`).send({ gizli: true })).status).toBe(200);
 expect((await admin('get', `${BASE}/dashboard`)).body.data.muracaatOncesi).toEqual([]);
 expect((await admin('get', `${BASE}/dashboard`)).body.data.evrakBeklenenler).toHaveLength(2);
 expect((await admin('patch', `${BASE}/dashboard/talep/${otherCaseId}/gizle`).send({ gizli: true })).status).toBe(404);
 expect((await admin('patch', `${BASE}/dashboard/talep/${caseId}/gizle`).send({ gizli: 'true' })).status).toBe(400);
 await admin('delete', `${BASE}/talepler/${record._id}`);
 expect((await admin('get', `${BASE}/dashboard?gizlileriGoster=1`)).body.data.evrakBeklenenler.map(r => r._id)).toEqual([other._id]);
});

test('gerçek public yükleme ve bilgi notu gönderimden sonra talebi tekrar beklemeye alır', async () => {
 const record = await create(); await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 await DosyaTakip.updateOne({ _id: caseId }, { $set: { anaAsama: 'MURACAAT_ONCESI', 'muraacatOncesi.muraacatHazirlayanPersonel': user._id } });
 for (const e of record.istenenEvraklar) await dosyaEkle(record._id, e._id);
 expect((await gonder(t, record._id)).body.data.gonderildi).toBe(true);
 let ready = (await admin('get', `${BASE}/dashboard`)).body.data.evrakBeklenenler[0];
 expect(ready).toMatchObject({ _id: record._id, gonderildi: true, tamamlanma: { gelen: 2, istenen: 2, oran: 100 } });
 const upload = await request(app).post(`/api/islem-evrak/public/${child}`).field('istenenEvrakId', record.istenenEvraklar[0]._id)
  .attach('dosyalar', Buffer.from('new-document'), { filename: 'guncel.txt', contentType: 'text/plain' });
 expect(upload.status).toBe(200);
 let view = (await request(app).get(`/api/islem-evrak/public/${child}`)).body.data;
 expect(view.gonderildi).toBe(false); expect(view.tamamlanma).toEqual({ gelen: 2, istenen: 2, oran: 100 });
 ready = (await admin('get', `${BASE}/dashboard`)).body.data.evrakBeklenenler[0];
 expect(ready.gonderildi).toBe(false); expect(ready.tamamlanma.oran).toBe(100);
 expect((await gonder(t, record._id)).body.data.gonderildi).toBe(true);
 const note = await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'Güncel bilgi notu' });
 expect(note.status).toBe(200);
 view = (await request(app).get(`/api/islem-evrak/public/${child}`)).body.data;
 expect(view.gonderildi).toBe(false); expect(view.gonderimTarihi).toBeNull();
});

test('gönderim sırasında bağlantı kapanırsa tamamlanma geri alınır', async () => {
 const record = await create(); await publish(record._id); const t = await token(); await open(t, record._id);
 for (const e of record.istenenEvraklar) await dosyaEkle(record._id, e._id);
 const update = IslemTalebi.findOneAndUpdate.bind(IslemTalebi); let basladi, devam;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(IslemTalebi, 'findOneAndUpdate').mockImplementation(async (filter, change, ...args) => {
  const value = await update(filter, change, ...args);
  if (change.$set?.evrakTalepGonderimTarihi) { basladi(); await durak; }
  return value;
 });
 const pending = svc.publicGonder(t, record._id).then(value => ({ value }), error => ({ error }));
 await baslangic; await svc.linkKapat(caseId); devam();
 expect((await pending).error.status).toBe(404);
 const saved = await IslemTalebi.findById(record._id);
 expect(saved.evrakTalepGonderimTarihi).toBeUndefined(); expect(saved.durum).toBe('kismi_geldi');
});

test('gönderimden önce başlamış gecikmiş public yükleme tamamlanmayı yeniden açar', async () => {
 const record = await create(); await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 for (const e of record.istenenEvraklar) await dosyaEkle(record._id, e._id);
 const kaydet = eski.dosyaKaydet; let basladi, devam;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(eski, 'dosyaKaydet').mockImplementation(async (...args) => {
  const file = await kaydet(...args); basladi(); await durak; return file;
 });
 const pending = request(app).post(`/api/islem-evrak/public/${child}`).field('istenenEvrakId', record.istenenEvraklar[0]._id)
  .attach('dosyalar', Buffer.from('late-document'), { filename: 'gecikmis.txt', contentType: 'text/plain' }).then(r => r);
 await baslangic; expect((await gonder(t, record._id)).body.data.gonderildi).toBe(true); devam();
 expect((await pending).status).toBe(200);
 const saved = await IslemTalebi.findById(record._id);
 expect(saved.evrakTalepGonderimTarihi).toBeUndefined(); expect(saved.durum).toBe('kismi_geldi');
 expect((await svc.dosyaVerisi(caseId)).talepler[0].gonderildi).toBe(false);
});

test('yalnız kaydedilmiş açıklamalarla gönderim yapılır; public/staff/Dashboard gerçek dosya sayısını korur', async () => {
 const record = await create(); await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 await DosyaTakip.updateOne({ _id: caseId }, { $set: { anaAsama: 'MURACAAT_ONCESI', 'muraacatOncesi.muraacatHazirlayanPersonel': user._id } });
 for (const e of record.istenenEvraklar) {
  const note = await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: e._id, neden: 'Belge temin edilemediği için açıklama sunulmuştur.' });
  expect(note.status).toBe(200);
 }
 const before = (await request(app).get(`/api/islem-evrak/public/${child}`)).body.data;
 expect(before).toMatchObject({ gonderimeHazir: true, gonderildi: false, tamamlanma: { gelen: 0, istenen: 2, oran: 0 } });
 expect(before.istenenEvraklar.every(e => e.aciklamaGecerli && !e.dosyaGeldi)).toBe(true);
 const submitted = await gonder(t, record._id); expect(submitted.status).toBe(200);
 expect(submitted.body.data).toMatchObject({ gonderimeHazir: true, gonderildi: true, tamamlanma: { gelen: 0, istenen: 2, oran: 0 } });
 expect((await gonder(t, record._id)).body.data.gonderimTarihi).toBe(submitted.body.data.gonderimTarihi);
 const indexRow = (await request(app).get(`${BASE}/public/${t}`)).body.data.talepler[0];
 const staffRow = (await svc.dosyaVerisi(caseId)).talepler[0];
 const dashboardRow = (await admin('get', `${BASE}/dashboard`)).body.data.evrakBeklenenler[0];
 for (const row of [indexRow, staffRow, dashboardRow]) expect(row).toMatchObject({ gonderimeHazir: true, gonderildi: true, tamamlanma: { gelen: 0, istenen: 2, oran: 0 } });
 expect(indexRow.istenenEvraklar).toBeUndefined(); expect(indexRow.yuklenenEvraklar).toBeUndefined();
 expect((await IslemTalebi.findById(record._id)).durum).toBe('tamamlandi');
});

test('boş veya gönderim gövdesindeki kaydedilmemiş açıklama eksik evrağı karşılamaz', async () => {
 const record = await create(); await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'İlk evrakın açıklaması.' });
 const blank = await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[1]._id, neden: '  \n\t ' });
 expect(blank.status).toBe(400);
 const result = await gonder(t, record._id).send({ neden: 'Ekranda yazılmış fakat kaydedilmemiş.', istenenEvraklar: [{ id: record.istenenEvraklar[1]._id, yuklenememeNedeni: 'Kaydedilmemiş açıklama' }] });
 expect(result.status).toBe(400); expect(result.body.eksikEvraklar).toEqual([record.istenenEvraklar[1].ad]);
 expect(result.body.message).toMatch(/dosya yükleyin veya açıklama yazıp kaydedin/);
 const view = (await request(app).get(`/api/islem-evrak/public/${child}`)).body.data;
 expect(view.gonderimeHazir).toBe(false); expect(view.gonderildi).toBe(false);
 expect(view.istenenEvraklar[1]).toMatchObject({ dosyaGeldi: false, aciklamaGecerli: false, yuklenememeNedeni: '' });
});

test('yeniden istenmiş evrakta eski not ve dosya geçersizdir; yeni kaydedilen açıklama gönderime açar', async () => {
 const record = await create({ istenenEvraklar: [{ ad: 'Yeniden istenen evrak' }] }); await publish(record._id);
 const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 const saved = await IslemTalebi.findById(record._id);
 saved.istenenEvraklar[0].yuklenememeNedeni = 'Önceki açıklama'; saved.istenenEvraklar[0].nedenBildirimTarihi = new Date('2026-01-01');
 saved.istenenEvraklar[0].tekrarIstemeTarihi = new Date('2026-01-02');
 saved.yuklenenEvraklar.push({ istenenEvrakId: record.istenenEvraklar[0]._id, dosyaAdi: 'eski.txt', yuklemeTarihi: new Date('2026-01-01') });
 saved.durumTazele(); await saved.save();
 const oldView = (await request(app).get(`/api/islem-evrak/public/${child}`)).body.data;
 expect(oldView).toMatchObject({ gonderimeHazir: false, tamamlanma: { gelen: 0, istenen: 1, oran: 0 } });
 expect(oldView.istenenEvraklar[0]).toMatchObject({ dosyaGeldi: false, aciklamaGecerli: false, yuklenememeNedeni: 'Önceki açıklama' });
 expect((await gonder(t, record._id)).status).toBe(400);
 const note = await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'Güncel açıklama kaydedildi.' });
 expect(note.status).toBe(200);
 const newView = (await request(app).get(`/api/islem-evrak/public/${child}`)).body.data;
 expect(newView).toMatchObject({ gonderimeHazir: true, tamamlanma: { gelen: 0, istenen: 1, oran: 0 } });
 expect(newView.istenenEvraklar[0]).toMatchObject({ dosyaGeldi: false, aciklamaGecerli: true });
 expect((await gonder(t, record._id)).body.data.gonderildi).toBe(true);
});

test('açıklamalı gönderimle yarışan yeni not, sürümü değiştirerek eski gönderim kararını engeller', async () => {
 const record = await create({ istenenEvraklar: [{ ad: 'Açıklanacak evrak' }] }); await publish(record._id);
 const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'İlk açıklama' });
 const update = IslemTalebi.findOneAndUpdate.bind(IslemTalebi); let basladi, devam;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(IslemTalebi, 'findOneAndUpdate').mockImplementation((filter, change, ...args) => {
  if (change.$set?.evrakTalepGonderimTarihi) { basladi(); return durak.then(() => update(filter, change, ...args)); }
  return update(filter, change, ...args);
 });
 const pending = svc.publicGonder(t, record._id).then(value => ({ value }), error => ({ error }));
 await baslangic;
 expect((await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'Yeni açıklama' })).status).toBe(200);
 devam(); expect((await pending).error.status).toBe(409);
 const view = (await svc.dosyaVerisi(caseId)).talepler[0]; expect(view.gonderimeHazir).toBe(true); expect(view.gonderildi).toBe(false);
 expect(view.istenenEvraklar[0].yuklenememeNedeni).toBe('Yeni açıklama'); expect(view.tamamlanma.gelen).toBe(0);
});

const pasif = (id, deger) => admin('patch', `${BASE}/talepler/${id}/pasif`).send({ pasif: deger });

test('pasif talep okunabilir ve indirilebilir, değiştirilemez; yeniden aktiflik dosya/not/gönderimi aynen korur', async () => {
 const record = await create();
 const up = await admin('post', `${BASE}/talepler/${record._id}/ekler`).field('aciklama', 'Korunan ek').attach('dosyalar', Buffer.from('saved-attachment'), { filename: 'korunan.txt', contentType: 'text/plain' });
 expect(up.status).toBe(200); const ek = up.body.data.ekler[0];
 await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 const stored = await storage.saveBuffer({ folderRel: 'pasif', originalName: 'vergi.txt', buffer: Buffer.from('saved-customer-file') });
 for (const e of record.istenenEvraklar) await dosyaEkle(record._id, e._id, { filePath: stored.relPath, mimeType: 'text/plain' });
 await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'Saklanacak açıklama' });
 expect((await gonder(t, record._id)).status).toBe(200);
 await DosyaTakip.updateOne({ _id: caseId }, { $set: { anaAsama: 'MURACAAT_ONCESI', 'muraacatOncesi.muraacatHazirlayanPersonel': user._id } });
 const before = await IslemTalebi.findById(record._id).lean();
 expect((await request(app).patch(`${BASE}/talepler/${record._id}/pasif`).send({ pasif: true })).status).toBe(401);
 expect((await request(app).patch(`${BASE}/talepler/${record._id}/pasif`).set('x-role', 'readonly').send({ pasif: true })).status).toBe(403);
 const frozen = await pasif(record._id, true); expect(frozen.status).toBe(200); expect(frozen.body.data).toMatchObject({ _id: record._id, pasif: true, yayinda: true });
 expect(frozen.body.data.metin).toBe(record.metin); expect(frozen.body.data.istenenEvraklar).toHaveLength(2); expect(frozen.body.data.ekler).toHaveLength(1);
 const after = await IslemTalebi.findById(record._id).lean();
 for (const key of ['istenenEvraklar', 'yuklenenEvraklar', 'mailEkleri', 'durum', 'evrakTalepGonderimTarihi', 'evrakTalepGonderilenYanitSurumu', 'evrakTalepGonderilenYayinSurumu', 'evrakTalepYanitSurumu']) expect(after[key]).toEqual(before[key]);
 expect(after.aktif).toBe(true); expect(after.uploadToken).toBeUndefined(); expect(fs.existsSync(path.join(testDir, ek.filePath))).toBe(true);
 const headers = (await admin('get', `${BASE}/dosyalar/${caseId}`)).body.data.talepler;
 expect(headers).toHaveLength(1); expect(headers[0].pasif).toBe(true); expect(headers[0].metin).toBe(record.metin);
 expect(headers[0].istenenEvraklar[0].yuklenememeNedeni).toBe('Saklanacak açıklama');
 const index = (await request(app).get(`${BASE}/public/${t}`)).body.data.talepler;
 expect(index).toHaveLength(1); expect(index[0]).toMatchObject({ _id: record._id, pasif: true }); expect(index[0].metin).toBeUndefined();
 const board = (await admin('get', `${BASE}/dashboard`)).body.data;
 expect(board.evrakBeklenenler).toEqual([]); expect(board.muracaatOncesi).toHaveLength(1);
 for (const [method, url, body] of [
  ['patch', `${BASE}/talepler/${record._id}`, { metin: 'İzin verilmeyen değişiklik' }],
  ['post', `${BASE}/talepler/${record._id}/yayinla`, {}],
  ['get', `/api/islem-evrak/talepler/${record._id}`],
  ['post', `/api/islem-evrak/talepler/${record._id}/varyant`, { varyantKod: '' }],
  ['patch', `${BASE}/talepler/${record._id}/ekler/${ek._id}`, { aciklama: 'Değişmesin' }],
  ['delete', `${BASE}/talepler/${record._id}/ekler/${ek._id}`]
 ]) expect((await admin(method, url).send(body)).status).toBe(409);
 const kaydet = jest.spyOn(eski, 'dosyaKaydet');
 expect((await admin('post', `${BASE}/talepler/${record._id}/ekler`).attach('dosyalar', Buffer.from('blocked'), { filename: 'x.txt', contentType: 'text/plain' })).status).toBe(409);
 expect(kaydet).not.toHaveBeenCalled();
 const yuklenenId = after.yuklenenEvraklar[0]._id;
 expect((await admin('get', `${BASE}/talepler/${record._id}/ekler/${ek._id}/indir`)).text).toBe('saved-attachment');
 expect((await admin('get', `/api/islem-evrak/talepler/${record._id}/dosya/${yuklenenId}/indir`)).text).toBe('saved-customer-file');
 const detail = await open(t, record._id);
 expect(detail.status).toBe(200); expect(detail.body.data).toMatchObject({ pasif: true, metin: record.metin, gonderimeHazir: false });
 expect(detail.body.data.uploadToken).toBeUndefined(); expect((await IslemTalebi.findById(record._id)).uploadToken).toBeUndefined();
 expect(detail.body.data.istenenEvraklar[0].yuklenememeNedeni).toBe('Saklanacak açıklama');
 expect(detail.body.data.yuklenenEvraklar).toHaveLength(2);
 expect(JSON.stringify(detail.body.data)).not.toMatch(/filePath|fileUrl|sonIp|mailAlicilar/);
 const indir = (link, yol) => request(app).get(`${BASE}/public/${link}/talepler/${record._id}/pasif-dosya/${yol}`);
 expect((await indir(t, `yuklenen/${yuklenenId}`)).text).toBe('saved-customer-file');
 expect((await indir(t, `ek/${ek._id}`)).text).toBe('saved-attachment');
 const diger = await token(otherCaseId);
 expect((await indir(diger, `ek/${ek._id}`)).status).toBe(404);
 expect((await open(diger, record._id)).status).toBe(404);
 expect((await gonder(t, record._id)).status).toBe(404);
 expect((await request(app).get(`/api/islem-evrak/public/${child}`)).status).toBe(404);
 expect((await request(app).get(`/api/islem-evrak/public/${child}/mail-eki/${ek._id}`)).status).toBe(404);
 expect((await request(app).get(`/api/islem-evrak/public/${child}/ornek/${record.istenenEvraklar[0]._id}`)).status).toBe(404);
 expect((await request(app).post(`/api/islem-evrak/public/${child}/neden`).send({ istenenEvrakId: record.istenenEvraklar[0]._id, neden: 'Yazılmasın' })).status).toBe(404);
 const restored = await pasif(record._id, false); expect(restored.status).toBe(200);
 expect((await indir(t, `yuklenen/${yuklenenId}`)).status).toBe(404);
 expect(restored.body.data).toMatchObject({ pasif: false, gonderildi: true, gonderimTarihi: before.evrakTalepGonderimTarihi.toISOString(), metin: record.metin });
 expect(restored.body.data.yuklenenEvraklar).toHaveLength(2); expect(restored.body.data.ekler).toHaveLength(1);
 const fresh = await open(t, record._id); expect(fresh.status).toBe(200); expect(fresh.body.data.uploadToken).not.toBe(child); expect(fresh.body.data.gonderildi).toBe(true);
 expect((await request(app).get(`/api/islem-evrak/public/${fresh.body.data.uploadToken}/mail-eki/${ek._id}`)).text).toBe('saved-attachment');
 expect((await admin('get', `${BASE}/dashboard`)).body.data.evrakBeklenenler[0].gonderildi).toBe(true);
});

test('pasif taslak özel kalır, yönetimden kaldırılabilir ve geçersiz pasif seçimi reddedilir', async () => {
 const record = await create(); const t = await token();
 expect((await pasif(record._id, 'true')).status).toBe(400);
 expect((await pasif(record._id, true)).status).toBe(200);
 expect((await request(app).get(`${BASE}/public/${t}`)).body.data.talepler).toEqual([]);
 expect((await open(t, record._id)).status).toBe(404);
 expect((await admin('get', `${BASE}/dosyalar/${caseId}`)).body.data.talepler[0].pasif).toBe(true);
 expect((await admin('delete', `${BASE}/talepler/${record._id}`)).status).toBe(200);
 expect((await IslemTalebi.findById(record._id)).aktif).toBe(false);
});

test('pasif/aktif döngüsü önceki personel ve müşteri yazımlarını sürümle engeller', async () => {
 const record = await create(); await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 const staff = await IslemTalebi.findById(record._id); const publicDoc = (await eski.resolveByToken(child)).talep;
 await pasif(record._id, true); await pasif(record._id, false);
 staff.evrakTalepMetni = 'Gecikmiş personel değişikliği'; publicDoc.firmaEkBelgeleri.push({ ad: 'Gecikmiş müşteri satırı' });
 await expect(staff.save()).rejects.toMatchObject({ status: 409 }); await expect(publicDoc.save()).rejects.toMatchObject({ status: 409 });
 const current = await IslemTalebi.findById(record._id); expect(current.evrakTalepMetni).toBe(record.metin); expect(current.firmaEkBelgeleri).toHaveLength(0);
 const fresh = await open(t, record._id); expect(fresh.status).toBe(200); expect(fresh.body.data.uploadToken).not.toBe(child);
});

test('depoda bekleyen müşteri yüklemesi pasif/aktif döngüsünden sonra kaydolmaz ve yeni kopyası temizlenir', async () => {
 const record = await create(); await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 const kaydet = eski.dosyaKaydet; let basladi, devam, stored;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(eski, 'dosyaKaydet').mockImplementation(async (...args) => { stored = await kaydet(...args); basladi(); await durak; return stored; });
 const pending = request(app).post(`/api/islem-evrak/public/${child}`).field('istenenEvrakId', record.istenenEvraklar[0]._id)
  .attach('dosyalar', Buffer.from('frozen-upload'), { filename: 'frozen.txt', contentType: 'text/plain' }).then(r => r);
 await baslangic; await pasif(record._id, true); await pasif(record._id, false); devam();
 expect((await pending).status).toBe(409); expect((await IslemTalebi.findById(record._id)).yuklenenEvraklar).toHaveLength(0);
 expect(fs.existsSync(path.join(testDir, stored.filePath))).toBe(false);
});

test('pasife alma gönderim CAS ve eski örnek yükleme yolunu da engeller', async () => {
 const record = await create(); await publish(record._id); const t = await token(); await open(t, record._id);
 for (const e of record.istenenEvraklar) await dosyaEkle(record._id, e._id);
 const update = IslemTalebi.findOneAndUpdate.bind(IslemTalebi); let basladi, devam;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(IslemTalebi, 'findOneAndUpdate').mockImplementation((filter, change, ...args) => {
  if (change.$set?.evrakTalepGonderimTarihi) { basladi(); return durak.then(() => update(filter, change, ...args)); }
  return update(filter, change, ...args);
 });
 const pending = svc.publicGonder(t, record._id).then(value => ({ value }), error => ({ error }));
 await baslangic; await pasif(record._id, true); await pasif(record._id, false); devam();
 expect((await pending).error.status).toBe(409); expect((await IslemTalebi.findById(record._id)).evrakTalepGonderimTarihi).toBeUndefined();
 await pasif(record._id, true);
 expect((await admin('post', `/api/islem-evrak/talepler/${record._id}/evrak/${record.istenenEvraklar[0]._id}/ornek`)
  .attach('dosyalar', Buffer.from('sample'), { filename: 'blocked.txt', contentType: 'text/plain' })).status).toBe(409);
});

const ekYukle = (id, key, bytes = 'queued-file', description = 'Kuyruktan yüklenen ek') => {
 let req = admin('post', `${BASE}/talepler/${id}/ekler`).field('aciklama', description);
 if (key !== undefined) req = req.field('yuklemeAnahtari', key);
 return req.attach('dosyalar', Buffer.from(bytes), { filename: 'ayni-ad.txt', contentType: 'text/plain' });
};

test('ek yükleme anahtarı yeniden denemeyi tekilleştirir; farklı içerik veya açıklama aynı anahtarla yazılamaz', async () => {
 const record = await create(), key = 'batch-1111111111111111';
 const first = await ekYukle(record._id, key); expect(first.status).toBe(200); const ek = first.body.data.ekler[0];
 expect((await ekYukle(record._id, key)).body.data.ekler.map(e => e._id)).toEqual([ek._id]);
 expect((await ekYukle(record._id, key, 'different-bytes')).status).toBe(409);
 expect((await ekYukle(record._id, key, 'queued-file', 'Farklı açıklama')).status).toBe(409);
 expect((await ekYukle(record._id, 'bad')).status).toBe(400);
 expect((await IslemTalebi.findById(record._id)).mailEkleri).toHaveLength(1);
 expect(fs.existsSync(path.join(testDir, ek.filePath))).toBe(true);
 await admin('delete', `${BASE}/talepler/${record._id}/ekler/${ek._id}`);
 const replay = await ekYukle(record._id, key); expect(replay.status).toBe(200); expect(replay.body.data.ekler).toHaveLength(0);
 const other = await create(); expect((await ekYukle(other._id, key)).body.data.ekler).toHaveLength(1);
});

test('eşzamanlı aynı ek partisi bir kez saklanır; diğer anahtar aynı adlı dosyaya izin verir', async () => {
 const record = await create(), key = 'batch-2222222222222222';
 const kaydet = eski.dosyaKaydet; let basladi, devam, count = 0; const stored = [];
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(eski, 'dosyaKaydet').mockImplementation(async (...args) => { const file = await kaydet(...args); stored.push(file); count += 1; if (count === 2) basladi(); await durak; return file; });
 const jobs = [ekYukle(record._id, key).then(r => r), ekYukle(record._id, key).then(r => r)];
 await baslangic; devam(); const results = await Promise.all(jobs); expect(results.map(r => r.status)).toEqual([200, 200]);
 expect(results[0].body.data.ekler.map(e => e._id)).toEqual(results[1].body.data.ekler.map(e => e._id));
 let saved = await IslemTalebi.findById(record._id).select('+evrakTalepEkYuklemeleri');
 expect(saved.mailEkleri).toHaveLength(1); expect(saved.evrakTalepEkYuklemeleri).toHaveLength(1);
 expect(stored.filter(e => fs.existsSync(path.join(testDir, e.filePath)))).toHaveLength(1);
 expect((await ekYukle(record._id, 'batch-3333333333333333')).status).toBe(200);
 saved = await IslemTalebi.findById(record._id); expect(saved.mailEkleri).toHaveLength(2);
});

test('ek yükleme pasif/aktif döngüsünde reddedilir, başarısız parti anahtarı tekrar denenebilir', async () => {
 const record = await create(), key = 'batch-4444444444444444';
 const kaydet = eski.dosyaKaydet; let basladi, devam, stored;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 const spy = jest.spyOn(eski, 'dosyaKaydet').mockImplementation(async (...args) => { stored = await kaydet(...args); basladi(); await durak; return stored; });
 const pending = ekYukle(record._id, key).then(r => r); await baslangic;
 await pasif(record._id, true); await pasif(record._id, false); devam();
 expect((await pending).status).toBe(409); expect(fs.existsSync(path.join(testDir, stored.filePath))).toBe(false);
 expect((await IslemTalebi.findById(record._id)).mailEkleri).toHaveLength(0);
 spy.mockRestore(); expect((await ekYukle(record._id, key)).status).toBe(200);
});

test('atomik ek yüklemesi sürümü artırır; eski dizi kaydı yeni eki ezemez', async () => {
 const record = await create(); const stale = await IslemTalebi.findById(record._id);
 expect((await ekYukle(record._id, 'batch-5555555555555555')).status).toBe(200);
 const saved = await IslemTalebi.findById(record._id); expect(saved.__v).toBeGreaterThan(stale.__v);
 stale.mailEkleri = []; stale.markModified('mailEkleri');
 await expect(stale.save()).rejects.toMatchObject({ name: 'VersionError' });
 expect((await IslemTalebi.findById(record._id)).mailEkleri).toHaveLength(1);
});

test('eski örnek yüklemesi depoda beklerken pasif/aktif yapılırsa örnek eklenmez ve kopya temizlenir', async () => {
 const record = await create(); const kaydet = eski.dosyaKaydet; let basladi, devam, stored;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(eski, 'dosyaKaydet').mockImplementation(async (...args) => { stored = await kaydet(...args); basladi(); await durak; return stored; });
 const pending = admin('post', `/api/islem-evrak/talepler/${record._id}/evrak/${record.istenenEvraklar[0]._id}/ornek`)
  .attach('dosyalar', Buffer.from('late-sample'), { filename: 'ornek.txt', contentType: 'text/plain' }).then(r => r);
 await baslangic; await pasif(record._id, true); await pasif(record._id, false); devam();
 expect((await pending).status).toBe(409); expect(fs.existsSync(path.join(testDir, stored.filePath))).toBe(false);
 expect(eski.ornekDosyalari((await IslemTalebi.findById(record._id)).istenenEvraklar[0])).toHaveLength(0);
});

test('aynı milisaniyede bulut varlık adı çakışsa da kaybeden deneme kazanan eki silemez', async () => {
 const record = await create(), key = 'batch-cloud-6666666666';
 const assets = new Map(), folders = []; let basladi, devam;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(storage, 'saveBuffer').mockImplementation(async ({ folderRel, documentTypeFolder, originalName, buffer }) => {
  // overwrite:false için aynı folder/name/timestamp aynı bulut varlığıdır.
  const relPath = `${folderRel}/${documentTypeFolder}/${originalName}_1700000000000`;
  if (!assets.has(relPath)) assets.set(relPath, buffer.toString()); folders.push(documentTypeFolder);
  if (folders.length === 2) basladi(); await durak;
  return { fileName: originalName, relPath, fileUrl: `https://res.cloudinary.com/test/raw/upload/${relPath}` };
 });
 jest.spyOn(storage, 'deleteFile').mockImplementation(async (file) => { assets.delete(file.filePath); });
 const jobs = [ekYukle(record._id, key).then(r => r), ekYukle(record._id, key).then(r => r)];
 await baslangic; expect(new Set(folders).size).toBe(2); devam();
 expect((await Promise.all(jobs)).map(r => r.status)).toEqual([200, 200]);
 const saved = await IslemTalebi.findById(record._id);
 expect(saved.mailEkleri).toHaveLength(1); expect(saved.mailEkleri[0].dosyaAdi).toBe('ayni-ad.txt');
 expect(assets.size).toBe(1); expect(assets.get(saved.mailEkleri[0].filePath)).toBe('queued-file');
 expect(storage.deleteFile).toHaveBeenCalledTimes(1);
});

test.each(['ekle', 'sil'])('public ek belge %s atomik yazımdan önce pasifleşirse 409 döner ve kayıt değişmez', async (islem) => {
 const record = await create(); let ekId;
 if (islem === 'sil') {
  const kayit = await IslemTalebi.findById(record._id); kayit.firmaEkBelgeleri.push({ ad: 'Korunan firma eki' });
  await kayit.save(); ekId = kayit.firmaEkBelgeleri[0]._id;
 }
 await publish(record._id); const t = await token(); const child = (await open(t, record._id)).body.data.uploadToken;
 const update = IslemTalebi.collection.updateOne.bind(IslemTalebi.collection); let basladi, devam, filtre;
 const baslangic = new Promise(resolve => { basladi = resolve; }); const durak = new Promise(resolve => { devam = resolve; });
 jest.spyOn(IslemTalebi.collection, 'updateOne').mockImplementation((filter, change, ...args) => {
  if (String(filter._id) === record._id) { filtre = filter; basladi(); return durak.then(() => update(filter, change, ...args)); }
  return update(filter, change, ...args);
 });
 const pending = (islem === 'ekle'
  ? request(app).post(`/api/islem-evrak/public/${child}/ek-belge`).send({ ad: 'Gecikmiş firma eki' })
  : request(app).delete(`/api/islem-evrak/public/${child}/ek-belge/${ekId}`)).then(r => r);
 await baslangic; await pasif(record._id, true); await pasif(record._id, false); devam();
 const response = await pending;
 expect(filtre.uploadToken).toBe(child); expect(response.status).toBe(409); expect(response.body.message).toContain('Sayfayı yenileyin');
 const current = await IslemTalebi.findById(record._id);
 expect(current.firmaEkBelgeleri).toHaveLength(islem === 'sil' ? 1 : 0);
 if (islem === 'sil') expect(current.firmaEkBelgeleri[0].ad).toBe('Korunan firma eki');
});
