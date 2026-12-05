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
    req.user = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', rol: role, adSoyad: 'Test Danışman' }; next();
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
 await Promise.all([DosyaTakip.deleteMany({}), Firma.deleteMany({}), IslemTuru.deleteMany({}), IslemTalebi.deleteMany({}), Notification.deleteMany({}), EvrakTalepMetni.deleteMany({}), EvrakTalepOrnegi.deleteMany({})]);
 const f1 = new mongoose.Types.ObjectId(), f2 = new mongoose.Types.ObjectId(); caseId = new mongoose.Types.ObjectId(); otherCaseId = new mongoose.Types.ObjectId();
 await Firma.collection.insertMany([{_id:f1,tamUnvan:'Birinci Firma',vergiNoTC:'1111111111'}, {_id:f2,tamUnvan:'İkinci Firma',vergiNoTC:'2222222222'}]);
 await DosyaTakip.collection.insertMany([{ _id:caseId,firma:f1,firmaUnvan:'Birinci Firma',takipId:'DT-1',aktif:true,olusturanKullanici:user._id }, { _id:otherCaseId,firma:f2,firmaUnvan:'İkinci Firma',takipId:'DT-2',aktif:true,olusturanKullanici:user._id }]);
 group = await IslemTuru.create({kod:'deneme',ad:'Evrak Grubu',mailGovdesi:'Eski mail korunur',sorular:[{id:'Q',metin:'Soru'}], istenenEvraklar:[{ad:'Vergi Levhası',zorunlu:true},{ad:'İmza',zorunlu:true}]});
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
