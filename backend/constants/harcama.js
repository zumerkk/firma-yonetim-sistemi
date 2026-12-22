const ortakKategoriler = {
  faizKarPayi: 'Faiz veya Kar Payı Giderleri',
  kurFarki: 'Kur Farkı Giderleri',
  maddiOlmayanVarlik: 'Maddi Olmayan Varlık Giderleri'
};

const liste = (turler) => Object.entries(turler).map(([id, etiket]) => ({ id, etiket }));
const kategori = (etiket, altKategoriler, eski = {}) => ({
  etiket,
  altKategoriler: liste(altKategoriler),
  // Artık seçilemeyen türlerdeki eski faturalar listede ve toplamda korunur.
  eskiAltKategoriler: liste(eski)
});

const HARCAMA_KATEGORILERI = {
  diger: kategori('Diğer Harcamalar', {
    diger: 'Diğer Giderler',
    etutProje: 'Etüt ve Proje Giderleri',
    faizKarPayi: ortakKategoriler.faizKarPayi,
    ithalatGumrukleme: 'İthalat ve Gümrükleme Giderleri',
    kurFarki: ortakKategoriler.kurFarki,
    maddiOlmayanVarlik: ortakKategoriler.maddiOlmayanVarlik,
    montaj: 'Montaj Giderleri',
    tasimaSigorta: 'Taşıma ve Sigorta Giderleri',
    yardimciMakine: 'Yardımcı Makine Teçhizat Giderleri'
  }, {
    harcamaBelgesi: 'Harcama Belgesi Giderleri (eski kayıt)'
  }),
  bina: kategori('Bina İnşaat Giderleri', {
    anaBina: 'Ana Bina ve Tesisleri',
    faizKarPayi: ortakKategoriler.faizKarPayi,
    idareBinalari: 'İdare Binaları',
    kurFarki: ortakKategoriler.kurFarki,
    maddiOlmayanVarlik: ortakKategoriler.maddiOlmayanVarlik,
    yardimciIsletmeler: 'Yardımcı İşletmeler Bina ve Tesisleri'
  }, {
    yerAltiGalerileri: 'Yeraltı Ana Galerileri (eski kayıt)'
  }),
  arazi: kategori('Arazi - Arsa', {
    arazi: 'Arazi Giderleri',
    ...ortakKategoriler
  })
};

function harcamaTuru(kategori, altKategori, eskiDahil = false) {
  if (!Object.hasOwn(HARCAMA_KATEGORILERI, kategori)) return undefined;
  const grup = HARCAMA_KATEGORILERI[kategori];
  return grup.altKategoriler.find(({ id }) => id === altKategori)
    || (eskiDahil ? grup.eskiAltKategoriler.find(({ id }) => id === altKategori) : undefined);
}

module.exports = { HARCAMA_KATEGORILERI, harcamaTuru };
