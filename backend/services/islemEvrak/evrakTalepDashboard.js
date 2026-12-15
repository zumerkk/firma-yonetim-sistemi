const mongoose = require('mongoose');
const DosyaTakip = require('../../models/DosyaTakip');
const IslemTalebi = require('../../models/IslemTalebi');
const Gizleme = require('../../models/EvrakTalepDashboardGizleme');
const { takipEdenKosulu } = require('../dosyaTakip/takipEdenler');
const { evrakTalepOzeti } = require('../../utils/evrakTalepDurumu');

const hata = (status, message) => Object.assign(new Error(message), { status });
const asama = (d) => d.anaAsama === 'MURACAAT_SONRASI' ? 'KURUM_DEGERLENDIRME' : d.anaAsama;
const personelKosulu = (id) => ({ $or: [
  { 'muraacatOncesi.muraacatHazirlayanPersonel': id }, ...takipEdenKosulu(id).$or
] });
const kapsam = (id) => ({ aktif: { $ne: false }, ...personelKosulu(id) });
const etiketler = (dosya) => {
  const belge = DosyaTakip.hydrate({ durum: dosya.durum, anaAsama: dosya.anaAsama });
  return { durumEtiketi: belge.durumEtiketi, anaAsamaEtiketi: belge.anaAsamaEtiketi };
};
const kimlik = (deger) => String(deger?._id || deger);
const satir = (d) => ({ _id: d._id, dosyaTakipId: d._id, takipId: d.takipId,
  firmaUnvan: d.firmaUnvan || d.firma?.tamUnvan || '', talepTuru: d.talepTuru,
  anaAsama: asama(d), durum: d.durum, ...etiketler(d), ytbNo: d.ytbNo || '',
  firmaIl: d.firma?.firmaIl || '', firmaIlce: d.firma?.firmaIlce || '', etuysTakip: d.etuysTakip || {} });

async function dashboard(kullaniciId, { kapama = '0', gizlileriGoster = '0' } = {}) {
  const filtre = { ...kapsam(kullaniciId),
    anaAsama: { $in: ['MURACAAT_ONCESI', 'KURUM_DEGERLENDIRME', 'MURACAAT_SONRASI', 'KURUM_EKSIK'] },
    talepTuru: ['1', 'true'].includes(String(kapama))
      ? { $in: DosyaTakip.KAPAMA_TALEP_TURLERI } : { $nin: DosyaTakip.KAPAMA_TALEP_TURLERI } };
  const [dosyalar, gizlemeler] = await Promise.all([
    DosyaTakip.find(filtre).select('takipId firma firmaUnvan talepTuru anaAsama durum ytbNo etuysTakip updatedAt')
      .populate('firma', 'tamUnvan firmaIl firmaIlce').sort({ updatedAt: -1, _id: 1 }).lean(),
    Gizleme.find({ kullanici: kullaniciId }).select('kaynak kayit').lean()
  ]);
  const gizli = new Set(gizlemeler.map((g) => `${g.kaynak}:${g.kayit}`));
  const goster = ['1', 'true'].includes(String(gizlileriGoster));
  const ekle = (kaynak, veri) => {
    const gizlendi = gizli.has(`${kaynak}:${veri._id}`);
    return gizlendi && !goster ? null : { ...veri, gizli: gizlendi };
  };
  const sonuc = { evrakBeklenenler: [], muracaatOncesi: [], kurumDegerlendirme: [], kurumEksik: [] };
  for (const d of dosyalar) {
    const veri = ekle('talep', satir(d));
    const anahtar = { MURACAAT_ONCESI: 'muracaatOncesi', KURUM_DEGERLENDIRME: 'kurumDegerlendirme', KURUM_EKSIK: 'kurumEksik' }[asama(d)];
    if (veri && anahtar) sonuc[anahtar].push(veri);
  }
  const beklenenDosyalar = dosyalar.filter((d) => ['MURACAAT_ONCESI', 'KURUM_EKSIK'].includes(asama(d)));
  const dosyaHaritasi = new Map(beklenenDosyalar.map((d) => [kimlik(d), d]));
  const talepler = await IslemTalebi.find({ dosyaTakip: { $in: beklenenDosyalar.map((d) => d._id) },
    evrakTalepSistemi: true, aktif: true, evrakTalepPasif: { $ne: true } }).select('dosyaTakip firma evrakTalepNo evrakTalepYayinda evrakTalepYayinSurumu evrakTalepGonderimTarihi evrakTalepGonderilenYayinSurumu evrakTalepYanitSurumu evrakTalepGonderilenYanitSurumu evrakTalepErisim istenenEvraklar yuklenenEvraklar aktif').lean();
  for (const talep of talepler) {
    const d = dosyaHaritasi.get(kimlik(talep.dosyaTakip));
    if (!d || kimlik(d.firma) !== kimlik(talep.firma)) continue;
    const veri = ekle('evrak', { ...satir(d), _id: talep._id, talepNo: talep.evrakTalepNo,
      yayinda: talep.evrakTalepYayinda === true, ...evrakTalepOzeti(talep),
      sonGirisTarihi: talep.evrakTalepErisim?.sonTarih || null });
    if (veri) sonuc.evrakBeklenenler.push(veri);
  }
  sonuc.evrakBeklenenler.sort((a, b) => new Date(b.sonGirisTarihi || 0) - new Date(a.sonGirisTarihi || 0)
    || a.talepNo - b.talepNo || String(a._id).localeCompare(String(b._id)));
  return sonuc;
}

async function gizle(kullaniciId, kaynak, id, gizli) {
  if (!['talep', 'evrak'].includes(kaynak) || !mongoose.isObjectIdOrHexString(id)) throw hata(404, 'Dashboard kaydı bulunamadı.');
  if (typeof gizli !== 'boolean') throw hata(400, 'Gizleme seçimi geçersiz.');
  let dosyaId = id;
  if (kaynak === 'evrak') {
    const talep = await IslemTalebi.findOne({ _id: id, evrakTalepSistemi: true, aktif: true }).select('dosyaTakip firma').lean();
    if (!talep) throw hata(404, 'Dashboard kaydı bulunamadı.');
    const dosya = await DosyaTakip.findOne({ _id: talep.dosyaTakip, firma: talep.firma, ...kapsam(kullaniciId) }).select('_id').lean();
    if (!dosya) throw hata(404, 'Dashboard kaydı bulunamadı.');
    dosyaId = dosya._id;
  }
  if (!await DosyaTakip.exists({ _id: dosyaId, ...kapsam(kullaniciId) })) throw hata(404, 'Dashboard kaydı bulunamadı.');
  const filtre = { kullanici: kullaniciId, kaynak, kayit: id };
  if (gizli) await Gizleme.updateOne(filtre, { $setOnInsert: filtre }, { upsert: true });
  else await Gizleme.deleteOne(filtre);
  return { gizli };
}

module.exports = { dashboard, gizle };
