const { sayiyaCevir } = require('./sayiFormat');

// Bu modül sadece YeniTesvik modeli içindir.
const ekGiderler = {
  faizKarPayi: 'Faiz ve Kâr Payı Giderleri',
  kurFarki: 'Kur Farkı Giderleri',
  maddiOlmayanVarlik: 'Maddi Olmayan Duran Varlık (Marka, Lisans, Know-How vb.) Giderleri'
};

function yeniFinansEtkin(belgeNo, mali) {
  return process.env.REACT_APP_YENI_FINANSAL_ALANLAR !== 'false'
    && String(belgeNo ?? '').trim().startsWith('6')
    && Number(mali?.binaInsaatGideri?.yardimciBinaGideri ?? 0) === 0
    && Number(mali?.yatirimHesaplamalari?.et ?? 0) === 0;
}

function yeniAlanVar(mali) {
  const bina = mali?.binaInsaatGideri;
  return bina?.yardimciBinaVeTesisleri != null || bina?.idareBinalari != null ||
    Object.keys(ekGiderler).some(k => mali?.yatirimHesaplamalari?.[k] != null);
}

// Eski istemcinin tam form kaydı, yeni satırları içermediğinden tutarları silebilir.
// Geçmiş bir birleşik tutar da yeni alanlara otomatik dağıtılmamalıdır.
function finansalKayitUygun(veri, onceki) {
  const mali = veri.maliHesaplamalar;
  const belgeNo = veri.belgeYonetimi ? veri.belgeYonetimi.belgeNo : onceki?.belgeYonetimi?.belgeNo;
  if (!yeniAlanVar(mali) && !yeniAlanVar(onceki?.maliHesaplamalar)) return true;
  if (!mali) return !veri.belgeYonetimi || yeniFinansEtkin(belgeNo, onceki?.maliHesaplamalar);
  return yeniFinansEtkin(belgeNo, mali) && yeniFinansEtkin(belgeNo, onceki?.maliHesaplamalar)
    && mali.binaInsaatGideri?.yardimciBinaVeTesisleri != null && mali.binaInsaatGideri?.idareBinalari != null
    && Object.keys(ekGiderler).every(k => mali.yatirimHesaplamalari?.[k] != null);
}

// Yalnız yeni biçim olduğu bilinen bir kaynakta bina satırlarını ayrıştır.
// Resmî toplam verilmediyse alt tutarlardan hesapla.
function yeniFinansiAktar(mali, { idareBinalari, faizKarPayi, kurFarki, maddiOlmayanVarlik, toplamSabitYatirim }) {
  const bina = mali.binaInsaatGideri;
  const giderler = mali.yatirimHesaplamalari;
  if (sayiyaCevir(giderler.et)) throw new Error('Yardımcı işletme makine tutarı bulunan belgeyi içe aktarmadan önce kontrol edin.');
  bina.anaBinaGideri = sayiyaCevir(bina.anaBinaGideri);
  bina.yardimciBinaVeTesisleri = sayiyaCevir(bina.yardimciBinaGideri);
  delete bina.yardimciBinaGideri;
  bina.idareBinalari = idareBinalari;
  bina.toplamBinaGideri = bina.anaBinaGideri + bina.yardimciBinaVeTesisleri + idareBinalari;
  Object.assign(giderler, { faizKarPayi, kurFarki, maddiOlmayanVarlik });
  for (const k of ['eu', 'ev', 'ew', 'ex', 'ey']) giderler[k] = sayiyaCevir(giderler[k]);
  giderler.ez = ['eu', 'ev', 'ew', 'ex', 'ey', ...Object.keys(ekGiderler)].reduce((t, k) => t + (giderler[k] || 0), 0);
  if (!toplamSabitYatirim) {
    const makine = mali.makinaTechizat;
    mali.toplamSabitYatirim = sayiyaCevir(mali.maliyetlenen.sn) + bina.toplamBinaGideri + giderler.ez +
      (sayiyaCevir(makine.toplamMakina) || sayiyaCevir(makine.ithalMakina) + sayiyaCevir(makine.yerliMakina));
  }
}

module.exports = { ekGiderler, yeniFinansEtkin, finansalKayitUygun, yeniFinansiAktar };
