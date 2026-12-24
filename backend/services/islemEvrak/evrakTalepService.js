const crypto = require('node:crypto');
const mongoose = require('mongoose');
const DosyaTakip = require('../../models/DosyaTakip');
const IslemTalebi = require('../../models/IslemTalebi');
const IslemTuru = require('../../models/IslemTuru');
const EvrakTalepMetni = require('../../models/EvrakTalepMetni');
const Notification = require('../../models/Notification');
const EvrakTalepOrnegi = require('../../models/EvrakTalepOrnegi');
const ortak = require('./islemEvrakService');
const tokenService = require('../tesvikMakine/uploadTokenService');
const { htmlTemizle, htmlMetneCevir } = require('../../utils/mailHtml');
const { evrakTalepDurumu, evrakTalepOzeti, evrakTalepIslemKosulu } = require('../../utils/evrakTalepDurumu');

const hata = (status, message) => Object.assign(new Error(message), { status });
const idGecerli = (id) => mongoose.isObjectIdOrHexString(id);
const yeniToken = () => crypto.randomBytes(24).toString('base64url');
const baglantiOzeti = (token) => crypto.createHash('sha256').update(token).digest('hex');
const yazi = (deger, ad, sinir, bos = false) => {
  if (typeof deger !== 'string' || deger.trim().length > sinir || (!bos && !deger.trim())) throw hata(400, `${ad} 1–${sinir} karakter olmalıdır.`);
  return deger.trim();
};
const metinOku = (deger) => {
  const temiz = htmlTemizle(yazi(deger, 'Metin', 60000));
  if (!htmlMetneCevir(temiz)) throw hata(400, 'Talep metnini yazın.');
  return temiz;
};

async function dosyaBul(id, tokenGoster = false) {
  if (!idGecerli(id)) throw hata(404, 'Talep Takip kaydı bulunamadı.');
  const query = DosyaTakip.findOne({ _id: id, aktif: { $ne: false } });
  if (tokenGoster) query.select('+evrakTalepBaglantisi.token');
  const dosya = await query;
  if (!dosya) throw hata(404, 'Talep Takip kaydı bulunamadı.');
  return dosya;
}

async function talepBul(id, { pasifDahil = false } = {}) {
  if (!idGecerli(id)) throw hata(404, 'Evrak talebi bulunamadı.');
  const talep = await IslemTalebi.findOne({ _id: id, evrakTalepSistemi: true, aktif: true }).select('+evrakTalepEkYuklemeleri');
  if (!talep) throw hata(404, 'Evrak talebi bulunamadı.');
  const dosya = await dosyaBul(talep.dosyaTakip);
  if (String(dosya.firma) !== String(talep.firma)) throw hata(404, 'Evrak talebi bulunamadı.');
  if (!pasifDahil && talep.evrakTalepPasif) throw hata(409, 'Evrak talebi pasif. İşlem yapmak için talebi yeniden aktifleştirin.');
  return talep;
}

function gorunum(talep) {
  const t = talep.toObject ? talep.toObject() : talep;
  const { uploadToken, evrakTalepBaglantiOzeti, evrakTalepYanitSurumu,
    evrakTalepGonderilenYanitSurumu, evrakTalepGonderilenYayinSurumu, evrakTalepPasifSurumu, evrakTalepEkYuklemeleri,
    musterininKaldirdigiEvraklar, ...data } = t;
  return { ...data, talepNo: t.evrakTalepNo, talepTarihi: t.evrakTalepTarihi || t.createdAt,
    yayinda: t.evrakTalepYayinda === true, pasif: t.evrakTalepPasif === true, metin: t.evrakTalepMetni || '',
    erisim: t.evrakTalepErisim || {}, ekler: t.mailEkleri || [], ...evrakTalepOzeti(t) };
}

function linkGorunumu(dosya) {
  const b = dosya.evrakTalepBaglantisi;
  return { aktif: b?.aktif === true, url: b?.aktif && b?.token ? tokenService.buildUploadLink(b.token, '/evrak-talep') : '' };
}

async function dosyaVerisi(id) {
  const dosya = await dosyaBul(id, true);
  const talepler = await IslemTalebi.find({ dosyaTakip: id, firma: dosya.firma, evrakTalepSistemi: true, aktif: true }).sort({ evrakTalepNo: 1 });
  return { dosyaTakip: { _id: dosya._id, takipId: dosya.takipId, firmaAdi: dosya.firmaUnvan || talepler[0]?.firmaAdi || '' },
    link: linkGorunumu(dosya), talepler: talepler.map(gorunum) };
}

async function linkUret(id, yenile = false) {
  const dosya = await dosyaBul(id, true);
  if (!yenile && dosya.evrakTalepBaglantisi?.aktif && dosya.evrakTalepBaglantisi?.token) return linkGorunumu(dosya);
  const filtre = { _id: id, aktif: { $ne: false } };
  if (!yenile) filtre.$or = [{ 'evrakTalepBaglantisi.aktif': { $ne: true } }, { 'evrakTalepBaglantisi.token': { $exists: false } }];
  const yeni = await DosyaTakip.findOneAndUpdate(filtre, { $set: {
    'evrakTalepBaglantisi.token': yeniToken(), 'evrakTalepBaglantisi.aktif': true,
    'evrakTalepBaglantisi.olusturmaTarihi': new Date()
  } }, { new: true }).select('+evrakTalepBaglantisi.token');
  const sonuc = yeni || await dosyaBul(id, true);
  // Yeni bağlantıda eski talep-alt tokenları kullanılamaz; açılan talep için tekrar üretilir.
  if (yeni) await IslemTalebi.updateMany({ dosyaTakip: id, evrakTalepSistemi: true }, { $unset: { uploadToken: 1, uploadTokenExpiresAt: 1, evrakTalepBaglantiOzeti: 1 } });
  return linkGorunumu(sonuc);
}

async function linkKapat(id) {
  await dosyaBul(id);
  await DosyaTakip.updateOne({ _id: id }, { $set: { 'evrakTalepBaglantisi.aktif': false } });
  await IslemTalebi.updateMany({ dosyaTakip: id, evrakTalepSistemi: true }, { $unset: { uploadToken: 1, uploadTokenExpiresAt: 1, evrakTalepBaglantiOzeti: 1 } });
  return { aktif: false, url: '' };
}

function ornekOzeti(ornek) {
  return crypto.createHash('sha256').update(JSON.stringify([
    String(ornek.dosyaAdi || ''), String(ornek.fileUrl || ''), String(ornek.filePath || ''),
    String(ornek.mimeType || ''), Number(ornek.fileSize) || 0
  ])).digest('hex');
}

async function ornekleriDogrula(satirlar, mevcutSatirlar = []) {
  const oncekiler = new Set(mevcutSatirlar.flatMap((e) => ortak.ornekDosyalari(e).map(ornekOzeti)));
  const ornekler = satirlar.flatMap((e) => {
    if (!e || typeof e !== 'object') throw hata(400, 'Evrak satırı geçersiz.');
    const liste = ortak.ornekDosyalari(e);
    if (liste.length > 10) throw hata(400, 'Bir evrak satırında en fazla 10 örnek dosya olabilir.');
    return liste;
  });
  const beklenen = [...new Set(ornekler.map(ornekOzeti).filter((ozet) => !oncekiler.has(ozet)))];
  const yuklenen = await EvrakTalepOrnegi.find({ ozet: { $in: beklenen } }).select('ozet').lean();
  const onayli = new Set(yuklenen.map(({ ozet }) => ozet));
  if (beklenen.some((ozet) => !onayli.has(ozet))) throw hata(400, 'Örnek dosya kaydı geçersiz. Dosyayı örnek yükleme alanından yeniden seçin.');
}

async function evraklariOku(girdi, talep, user, kaynakSatirlar = []) {
  if (!Array.isArray(girdi) || girdi.length > 250) throw hata(400, 'En fazla 250 evrak satırı ekleyebilirsiniz.');
  await ornekleriDogrula(girdi, [...(talep.istenenEvraklar || []), ...kaynakSatirlar]);
  const mevcut = new Map((talep.istenenEvraklar || []).map((e) => [String(e._id), e]));
  const idler = new Set();
  return girdi.map((e) => {
    if (!e || typeof e !== 'object') throw hata(400, 'Evrak satırı geçersiz.');
    const eski = e._id ? mevcut.get(String(e._id)) : null;
    if (e._id && (!eski || idler.has(String(e._id)))) throw hata(400, 'Evrak satırının kimliği geçersiz veya yinelenmiş.');
    if (eski) idler.add(String(eski._id));
    const ornekler = Array.isArray(e.ornekDosyalar) ? e.ornekDosyalar : ortak.ornekDosyalari(e);
    return { ...(eski?.toObject?.() || {}), ...(eski ? { _id: eski._id } : {}),
      ad: yazi(e.ad, 'Evrak adı', 200), aciklama: yazi(e.aciklama || '', 'Açıklama', 2000, true),
      zorunlu: e.zorunlu !== false, ornekDosyalar: ornekler, ornekDosya: ornekler[0],
      isteyenKullanici: eski?.isteyenKullanici || user?._id,
      isteyenAdi: eski?.isteyenAdi || user?.adSoyad || '', istenmeTarihi: eski?.istenmeTarihi || new Date()
    };
  });
}

async function talepOlustur(dosyaId, body, user) {
  const metin = metinOku(body.metin);
  const dosya = await dosyaBul(dosyaId);
  if (!idGecerli(body.islemTuruId) || !await IslemTuru.exists({ _id: body.islemTuruId, aktif: true })) throw hata(400, 'Bir evrak listesi seçin.');
  let talep;
  try {
    talep = await ortak.talepOlustur({ dosyaTakipId: dosyaId, islemTuruId: body.islemTuruId, varyantKod: body.varyantKod || '', firmaId: dosya.firma, user });
    talep.evrakTalepSistemi = true;
    talep.evrakTalepMetni = metin;
    if (body.istenenEvraklar !== undefined) talep.istenenEvraklar = await evraklariOku(body.istenenEvraklar, talep, user);
    const sayac = await DosyaTakip.findOneAndUpdate({ _id: dosyaId }, { $inc: { evrakTalepSayac: 1 } }, { new: true }).select('evrakTalepSayac');
    talep.evrakTalepNo = sayac.evrakTalepSayac;
    talep.evrakTalepTarihi = new Date();
    await talep.save();
    return gorunum(talep);
  } catch (error) {
    if (talep) await IslemTalebi.deleteOne({ _id: talep._id });
    throw error;
  }
}

async function talepGuncelle(id, body, user) {
  const talep = await talepBul(id);
  const kaynakId = body.islemTuruId === undefined ? String(talep.islemTuru) : body.islemTuruId;
  if (body.varyantKod !== undefined && (typeof body.varyantKod !== 'string' || body.varyantKod.length > 100)) throw hata(400, 'Liste varyantı geçersiz.');
  const varyantKod = body.varyantKod === undefined
    ? (String(kaynakId) === String(talep.islemTuru) ? talep.varyantKod || '' : '') : body.varyantKod;
  const kaynakDegisti = String(kaynakId) !== String(talep.islemTuru) || varyantKod !== (talep.varyantKod || '');
  let kaynakSatirlar = [];
  if (kaynakDegisti) {
    if (!idGecerli(kaynakId)) throw hata(400, 'Bir evrak listesi seçin.');
    const kaynak = await IslemTuru.findOne({ _id: kaynakId, aktif: true });
    if (!kaynak) throw hata(400, 'Seçilen evrak listesi bulunamadı veya artık etkin değil.');
    if (varyantKod && !kaynak.varyantlar.some((v) => v.kod === varyantKod)) throw hata(400, 'Seçilen liste varyantı bulunamadı.');
    const secim = kaynak.varyantCoz(varyantKod);
    kaynakSatirlar = secim.istenenEvraklar || [];
    talep.islemTuru = kaynak._id; talep.islemTuruAdi = kaynak.ad;
    talep.varyantKod = secim.kod || ''; talep.varyantAd = secim.ad || '';
  }
  if (body.metin !== undefined) talep.evrakTalepMetni = metinOku(body.metin);
  if (body.istenenEvraklar !== undefined) talep.istenenEvraklar = await evraklariOku(body.istenenEvraklar, talep, user, kaynakSatirlar);
  talep.evrakTalepYayinda = false;
  talep.sonGuncelleyen = user?._id;
  talep.durumTazele();
  await talep.save();
  return gorunum(talep);
}

async function yayinla(id) {
  const talep = await talepBul(id);
  metinOku(talep.evrakTalepMetni);
  if (!(talep.istenenEvraklar || []).some((e) => e.zorunlu !== false)) throw hata(400, 'En az bir istenen evrak seçin.');
  await linkUret(talep.dosyaTakip);
  const guncel = await IslemTalebi.findOneAndUpdate({ _id: id, aktif: true, evrakTalepSistemi: true, ...evrakTalepIslemKosulu(talep) }, {
    $set: { evrakTalepYayinda: true, durum: evrakTalepOzeti(talep).tamamlanma.gelen ? 'kismi_geldi' : 'taslak' }, $inc: { evrakTalepYayinSurumu: 1 },
    $unset: { evrakTalepGonderimTarihi: 1, evrakTalepGonderilenYayinSurumu: 1, evrakTalepGonderilenYanitSurumu: 1 }
  }, { new: true });
  if (!guncel) throw hata(404, 'Evrak talebi bulunamadı.');
  return gorunum(guncel);
}

async function talepKaldir(id, user) {
  const talep = await talepBul(id, { pasifDahil: true });
  const simdi = new Date();
  await IslemTalebi.updateOne({ _id: talep._id, evrakTalepSistemi: true, aktif: true }, {
    $set: { aktif: false, evrakTalepYayinda: false, durum: 'iptal', sonGuncelleyen: user?._id,
      'sonDegisiklikler.dosya': simdi },
    $unset: { uploadToken: 1, uploadTokenExpiresAt: 1, evrakTalepBaglantiOzeti: 1,
      evrakTalepGonderimTarihi: 1, evrakTalepGonderilenYayinSurumu: 1, evrakTalepGonderilenYanitSurumu: 1 }
  });
  await talep.dashboardDegisiminiYansit({ dosya: simdi });
  return { silindi: true };
}

async function pasifGuncelle(id, pasif, user) {
  if (typeof pasif !== 'boolean') throw hata(400, 'Pasif seçimi geçersiz.');
  const talep = await talepBul(id, { pasifDahil: true });
  if (talep.evrakTalepPasif === pasif) return gorunum(talep);
  const guncel = await IslemTalebi.findOneAndUpdate({ _id: id, aktif: true, evrakTalepSistemi: true,
    evrakTalepPasif: talep.evrakTalepPasif ? true : { $ne: true },
    evrakTalepPasifSurumu: evrakTalepIslemKosulu(talep).evrakTalepPasifSurumu }, {
    $set: { evrakTalepPasif: pasif, sonGuncelleyen: user?._id },
    $inc: { evrakTalepPasifSurumu: 1, __v: 1 },
    $unset: { uploadToken: 1, uploadTokenExpiresAt: 1, evrakTalepBaglantiOzeti: 1 }
  }, { new: true });
  if (!guncel) throw hata(409, 'Talep değişti. Sayfayı yenileyin.');
  return gorunum(guncel);
}

async function publicGonder(token, talepId) {
  const dosya = await publicDosya(token);
  if (!idGecerli(talepId)) throw hata(404, 'Evrak talebi bulunamadı.');
  const filtre = { _id: talepId, dosyaTakip: dosya._id, firma: dosya.firma,
    evrakTalepSistemi: true, evrakTalepYayinda: true, aktif: true, evrakTalepPasif: { $ne: true } };
  const talep = await IslemTalebi.findOne(filtre).select('+evrakTalepBaglantiOzeti');
  if (!talep) throw hata(404, 'Evrak talebi bulunamadı.');
  const durum = evrakTalepDurumu(talep);
  const sonuc = (t) => ({ _id: t._id, talepNo: t.evrakTalepNo, ...evrakTalepOzeti(t) });
  if (durum.gonderildi) return sonuc(talep);
  if (!durum.gonderimeHazir) {
    throw Object.assign(hata(400, durum.eksikEvraklar.length
      ? `Eksik evraklar: ${durum.eksikEvraklar.join(', ')}. Göndermek için dosya yükleyin veya açıklama yazıp kaydedin.`
      : 'Gönderilecek evrak seçilmemiş.'), { eksikEvraklar: durum.eksikEvraklar });
  }
  const ozet = baglantiOzeti(token);
  if (!talep.uploadToken || talep.evrakTalepBaglantiOzeti !== ozet) throw hata(409, 'Talebi açıp sayfayı yenileyin.');
  const yanitSurumu = talep.evrakTalepYanitSurumu || 0;
  const simdi = new Date();
  const guncel = await IslemTalebi.findOneAndUpdate({ ...filtre, ...evrakTalepIslemKosulu(talep),
    uploadToken: talep.uploadToken, evrakTalepBaglantiOzeti: ozet,
    evrakTalepYayinSurumu: talep.evrakTalepYayinSurumu,
    evrakTalepGonderimTarihi: talep.evrakTalepGonderimTarihi || { $exists: false },
    $or: yanitSurumu ? [{ evrakTalepYanitSurumu: yanitSurumu }]
      : [{ evrakTalepYanitSurumu: 0 }, { evrakTalepYanitSurumu: { $exists: false } }]
  }, { $set: { evrakTalepGonderimTarihi: simdi,
    evrakTalepGonderilenYayinSurumu: talep.evrakTalepYayinSurumu,
    evrakTalepGonderilenYanitSurumu: yanitSurumu, durum: 'tamamlandi' } }, { new: true });
  if (!guncel) {
    const mevcut = await IslemTalebi.findOne({ ...filtre, uploadToken: talep.uploadToken, evrakTalepBaglantiOzeti: ozet });
    await publicDosya(token);
    if (mevcut && evrakTalepOzeti(mevcut).gonderildi) return sonuc(mevcut);
    throw hata(409, 'Talep veya belgeler değişti. Sayfayı yenileyip yeniden gönderin.');
  }
  try { await publicDosya(token); }
  catch (error) {
    await IslemTalebi.updateOne({ _id: talepId, evrakTalepGonderimTarihi: simdi,
      evrakTalepYanitSurumu: yanitSurumu, evrakTalepYayinSurumu: talep.evrakTalepYayinSurumu }, {
      $unset: { evrakTalepGonderimTarihi: 1, evrakTalepGonderilenYayinSurumu: 1, evrakTalepGonderilenYanitSurumu: 1 }, $set: { durum: 'kismi_geldi' }
    });
    throw error;
  }
  const sonDurum = await IslemTalebi.findOne({ ...filtre, ...evrakTalepIslemKosulu(talep),
    uploadToken: talep.uploadToken, evrakTalepBaglantiOzeti: ozet,
    evrakTalepYanitSurumu: yanitSurumu, evrakTalepGonderimTarihi: simdi });
  if (!sonDurum) throw hata(409, 'Talep veya belgeler değişti. Sayfayı yenileyin.');
  return sonuc(sonDurum);
}

async function publicDosya(token) {
  if (typeof token !== 'string' || token.length > 150) throw hata(404, 'Bağlantı bulunamadı veya geçersiz.');
  const dosya = await DosyaTakip.findOne({ 'evrakTalepBaglantisi.token': token, 'evrakTalepBaglantisi.aktif': true, aktif: { $ne: false } }).select('+evrakTalepBaglantisi.token');
  if (!dosya) throw hata(404, 'Bağlantı bulunamadı veya geçersiz.');
  return dosya;
}

async function publicListe(token, { ip = '' } = {}) {
  const dosya = await publicDosya(token);
  const simdi = new Date();
  const onceki = await DosyaTakip.findOneAndUpdate({ _id: dosya._id, 'evrakTalepBaglantisi.token': token, 'evrakTalepBaglantisi.aktif': true }, {
    $set: { 'evrakTalepBaglantisi.sonTarih': simdi, 'evrakTalepBaglantisi.sonIp': String(ip).slice(0, 100) },
    $inc: { 'evrakTalepBaglantisi.sayac': 1 }, $min: { 'evrakTalepBaglantisi.ilkTarih': simdi }
  }, { new: false });
  if (!onceki) throw hata(404, 'Bağlantı bulunamadı veya geçersiz.');
  if (!onceki.evrakTalepBaglantisi?.ilkTarih && onceki.olusturanKullanici) {
    await Notification.createNotification({ userId: onceki.olusturanKullanici, title: 'Evrak talep formu açıldı',
      message: `${String(dosya.firmaUnvan || 'Firma').slice(0, 300)} — evrak talep bağlantısı açıldı.`, category: 'general',
      actionButton: { text: 'Talebi aç', url: `/dosya-takip/${dosya._id}?sekme=evrak-talep`, action: 'navigate' }
    }).catch((e) => console.error('Evrak talep bağlantı bildirimi:', e.message));
  }
  const talepler = await IslemTalebi.find({ dosyaTakip: dosya._id, firma: dosya.firma, evrakTalepSistemi: true, evrakTalepYayinda: true, aktif: true })
    .select('firmaAdi evrakTalepNo evrakTalepTarihi evrakTalepYayinSurumu evrakTalepGorulenSurum durum createdAt aktif evrakTalepPasif evrakTalepYayinda evrakTalepGonderimTarihi evrakTalepGonderilenYayinSurumu evrakTalepYanitSurumu evrakTalepGonderilenYanitSurumu istenenEvraklar yuklenenEvraklar').sort({ evrakTalepNo: 1 }).lean();
  return { firmaAdi: dosya.firmaUnvan || talepler[0]?.firmaAdi || '', takipId: dosya.takipId,
    talepler: talepler.map((t) => ({ _id: t._id, talepNo: t.evrakTalepNo, talepTarihi: t.evrakTalepTarihi || t.createdAt,
      yeni: !t.evrakTalepPasif && t.evrakTalepYayinSurumu > t.evrakTalepGorulenSurum,
      pasif: t.evrakTalepPasif === true, durum: t.durum, ...evrakTalepOzeti(t) })) };
}

async function paylasilanTalep(token, talepId) {
  const dosya = await publicDosya(token);
  if (!idGecerli(talepId)) throw hata(404, 'Evrak talebi bulunamadı.');
  const filtre = { _id: talepId, dosyaTakip: dosya._id, firma: dosya.firma, evrakTalepSistemi: true, evrakTalepYayinda: true, aktif: true };
  const talep = await IslemTalebi.findOne(filtre);
  if (!talep) throw hata(404, 'Evrak talebi bulunamadı.');
  return { filtre, talep };
}

// Gizlenen evraklara ve listeden kaldırılmış firma eklerine ait dosyalar
// personel arşivinde kalır. Listeleme ve indirmede aynı kapsamı uygula.
function paylasilanYuklemeler(talep) {
  const izinli = new Set([...(talep.istenenEvraklar || []).filter((e) => e.zorunlu !== false), ...(talep.firmaEkBelgeleri || [])]
    .map((e) => String(e._id)));
  return (talep.yuklenenEvraklar || []).filter((d) => !d.istenenEvrakId || izinli.has(String(d.istenenEvrakId)));
}

async function musteriYuklemesiBul({ token, dosyaId }, kaldirmaKayitlari = false) {
  if (!idGecerli(dosyaId)) throw hata(404, 'Dosya bulunamadı.');
  const sonuc = await ortak.resolveByToken(token, { kaldirmaKayitlari });
  if (sonuc?.expired) throw hata(410, 'Bağlantının süresi dolmuş.');
  const talep = sonuc?.talep;
  if (!talep?.evrakTalepSistemi || talep.durum === 'iptal') throw hata(404, 'Bağlantı bulunamadı veya geçersiz.');
  const dosya = paylasilanYuklemeler(talep).find((d) => String(d._id) === dosyaId);
  if (!dosya) throw hata(404, 'Dosya bulunamadı.');
  return { talep, dosya };
}

// Gönderimden sonra da aktif talep düzeltilebilir. Dosya değiştiğinde
// IslemTalebi kayıt kancası gönderim işaretini kaldırıp ilerlemeyi günceller.
function yuklemeSilinebilir(talep) {
  return talep.aktif === true && talep.evrakTalepSistemi === true && talep.evrakTalepYayinda === true
    && !talep.evrakTalepPasif && talep.durum !== 'iptal';
}

async function musteriYuklemesiniKaldir(params) {
  const { talep, dosya } = await musteriYuklemesiBul(params, true);
  if (!yuklemeSilinebilir(talep)) {
    throw hata(409, 'Talep artık düzenlemeye açık değil.');
  }
  // Gönderim veya başka bir değişiklik araya girdiyse eski görünümle silme.
  // Token ve pasiflik de modelin kayıt kancalarında tekrar doğrulanır.
  talep.$where = {
    'yuklenenEvraklar._id': dosya._id,
    durum: talep.durum,
    evrakTalepYayinSurumu: talep.evrakTalepYayinSurumu || { $in: [0, null] },
    evrakTalepYanitSurumu: talep.evrakTalepYanitSurumu || { $in: [0, null] },
    evrakTalepGonderimTarihi: talep.evrakTalepGonderimTarihi || null
  };
  talep.musterininKaldirdigiEvraklar.push({ dosya: dosya.toObject() });
  dosya.deleteOne();
  talep.durumTazele();
  await talep.save();
  return talep;
}

async function pasifDosyaBul({ token, id, tur, dosyaId }, indeks = 0) {
  const { talep } = await paylasilanTalep(token, id);
  if (!talep.evrakTalepPasif || !idGecerli(dosyaId)) throw hata(404, 'Dosya bulunamadı.');
  let dosya;
  if (tur === 'ek') dosya = talep.mailEkleri.id(dosyaId);
  if (tur === 'yuklenen') dosya = paylasilanYuklemeler(talep).find((d) => String(d._id) === dosyaId);
  if (tur === 'ornek') {
    const evrak = talep.istenenEvraklar.id(dosyaId);
    if (evrak && evrak.zorunlu !== false) dosya = ortak.ornekDosyayiSec(evrak, indeks);
  }
  if (!dosya || !(dosya.fileUrl || dosya.filePath)) throw hata(404, 'Dosya bulunamadı.');
  return { fileUrl: dosya.fileUrl, filePath: dosya.filePath, mimeType: dosya.mimeType,
    originalName: dosya.orijinalAd || dosya.dosyaAdi, fileName: dosya.dosyaAdi };
}

async function publicAc(token, talepId, { ip = '', kullaniciAraci = '' } = {}) {
  const { filtre, talep } = await paylasilanTalep(token, talepId);
  // Pasif içerik salt okunur. Görüldü bilgisini veya yükleme anahtarını değiştirme.
  if (talep.evrakTalepPasif) return talep;
  Object.assign(filtre, evrakTalepIslemKosulu(talep));
  const simdi = new Date();
  const degisim = { $set: { evrakTalepGorulenSurum: talep.evrakTalepYayinSurumu,
    'evrakTalepErisim.sonTarih': simdi, 'evrakTalepErisim.sonIp': String(ip).slice(0, 100),
    'evrakTalepErisim.kullaniciAraci': String(kullaniciAraci).slice(0, 300) }, $inc: { 'evrakTalepErisim.sayac': 1 }, $min: { 'evrakTalepErisim.ilkTarih': simdi } };
  const onceki = await IslemTalebi.findOneAndUpdate(filtre, degisim, { new: false });
  if (!onceki) throw hata(404, 'Evrak talebi bulunamadı.');
  const ilk = !onceki.evrakTalepErisim?.ilkTarih;
  let guncel = await IslemTalebi.findById(talepId).select('+evrakTalepBaglantiOzeti');
  // Alt bağlantı yalnız açılan talebe aittir; grup kapatılır veya yenilenirse geçersizleşir.
  const beklenenOzet = baglantiOzeti(token);
  if (!guncel.uploadToken || guncel.evrakTalepBaglantiOzeti !== beklenenOzet) {
    await IslemTalebi.updateOne({ ...filtre,
      uploadToken: guncel.uploadToken === undefined ? { $exists: false } : guncel.uploadToken,
      evrakTalepBaglantiOzeti: guncel.evrakTalepBaglantiOzeti === undefined ? { $exists: false } : guncel.evrakTalepBaglantiOzeti
    }, {
      $set: { uploadToken: yeniToken(), uploadTokenExpiresAt: null, evrakTalepBaglantiOzeti: beklenenOzet }
    });
    guncel = await IslemTalebi.findById(talepId).select('+evrakTalepBaglantiOzeti');
  }
  await publicDosya(token);
  if (guncel?.evrakTalepPasif || (guncel?.evrakTalepPasifSurumu || 0) !== (talep.evrakTalepPasifSurumu || 0)
    || !guncel?.uploadToken || guncel.evrakTalepBaglantiOzeti !== beklenenOzet) throw hata(409, 'Bağlantı veya talep değişti. Sayfayı yenileyin.');
  if (ilk && guncel.olusturanKullanici) {
    await Notification.createNotification({ userId: guncel.olusturanKullanici, title: 'Evrak talebi açıldı',
      message: `${guncel.firmaAdi.slice(0, 300)} — Talep ${guncel.evrakTalepNo} açıldı.`, category: 'general',
      actionButton: { text: 'Talebi aç', url: `/dosya-takip/${guncel.dosyaTakip}?sekme=evrak-talep`, action: 'navigate' }
    }).catch((e) => console.error('Evrak talep giriş bildirimi:', e.message));
  }
  return guncel;
}

async function erisimler(limit = 10) {
  const adet = Math.min(50, Math.max(1, Number(limit) || 10));
  const talepler = await IslemTalebi.find({ evrakTalepSistemi: true, aktif: true, 'evrakTalepErisim.sonTarih': { $exists: true } })
    .select('dosyaTakip firmaAdi evrakTalepNo evrakTalepErisim').sort({ 'evrakTalepErisim.sonTarih': -1 }).limit(adet).lean();
  const roots = await DosyaTakip.find({ aktif: { $ne: false }, 'evrakTalepBaglantisi.sonTarih': { $exists: true } })
    .select('firmaUnvan evrakTalepBaglantisi').sort({ 'evrakTalepBaglantisi.sonTarih': -1 }).limit(adet).lean();
  const satirlar = talepler.map((t) => ({ _id: t._id, dosyaTakip: t.dosyaTakip, firmaAdi: t.firmaAdi, talepNo: t.evrakTalepNo,
    sonAcilmaTarihi: t.evrakTalepErisim.sonTarih, ilkAcilmaTarihi: t.evrakTalepErisim.ilkTarih,
    acilmaSayisi: t.evrakTalepErisim.sayac, ip: t.evrakTalepErisim.sonIp }));
  satirlar.push(...roots.map((d) => ({ _id: `dosya-${d._id}`, dosyaTakip: d._id, firmaAdi: d.firmaUnvan, talepNo: null,
    sonAcilmaTarihi: d.evrakTalepBaglantisi.sonTarih, ilkAcilmaTarihi: d.evrakTalepBaglantisi.ilkTarih,
    acilmaSayisi: d.evrakTalepBaglantisi.sayac, ip: d.evrakTalepBaglantisi.sonIp })));
  return satirlar.sort((a, b) => new Date(b.sonAcilmaTarihi) - new Date(a.sonAcilmaTarihi)).slice(0, adet);
}

module.exports = { hata, yazi, metinOku, talepBul, dosyaVerisi, linkUret, linkKapat, talepOlustur, talepGuncelle, yayinla, talepKaldir, pasifGuncelle, publicGonder, publicListe, publicAc, pasifDosyaBul, paylasilanYuklemeler, yuklemeSilinebilir, musteriYuklemesiBul, musteriYuklemesiniKaldir, gorunum, erisimler, EvrakTalepMetni, ornekOzeti, ornekleriDogrula, EvrakTalepOrnegi };
