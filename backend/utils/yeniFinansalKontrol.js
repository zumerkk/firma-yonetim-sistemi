// Arşivdeki YeniTesvik kayıtlarını okur. Sıfır varsayılan değerdir. Tanınmayan
// biçimleri sessizce sıfıra çevirmek yerine inceleme listesine al.
function dolu(deger) {
  if (deger == null || deger === 0) return false;
  if (typeof deger !== 'string') return true;
  const metin = deger.trim();
  return metin !== '' && !/^[+-]?0+(?:[.,]0+)?$/.test(metin);
}

function finansalKontrol(belgeler) {
  if (!Array.isArray(belgeler)) throw new Error('Yeni teşvik listesi okunamadı.');
  const sonuc = { taranan: 0, yardimciBina: 0, yardimciMakine: 0, eskiIdare: 0, incelemeGereken: 0, numarasiz: 0, belgeler: [] };
  for (const kayit of belgeler) {
    const no = String(kayit?.belgeYonetimi?.belgeNo ?? '').trim() || String(kayit?.belgeNo ?? '').trim();
    if (!no) sonuc.numarasiz++;
    if (!no.startsWith('6')) continue;
    sonuc.taranan++;
    const mali = kayit.maliHesaplamalar || {};
    const finansal = kayit.finansalBilgiler || {};
    const bina = [mali.binaInsaatGideri, mali.binaInsaatGiderleri, finansal.binaInsaatGiderleri]
      .some((b) => [b?.yardimciBinaGideri, b?.yardimciIsBinaVeTesisleri, b?.yardimciBina,
        b?.yardimciIsBinaVeIcareBinalari, b?.yardimciIsBinaVeIdareBinalari].some(dolu));
    const makine = [mali.yatirimHesaplamalari, mali.digerYatirimHarcamalari, finansal.digerYatirimHarcamalari]
      .some((d) => [d?.et, d?.yardimciIslMakTeçGid, d?.yardimciIslMakTecGid, d?.yardimciIsletmeMakine].some(dolu));
    // Eski revizyon Excel'i "so" değerini idare binası olarak gösterebiliyordu.
    // Birleşik bina tutarına ekleme veya kendiliğinden yeniden sınıflandırma.
    const eskiIdare = dolu(mali.binaInsaatGideri?.so);
    if (bina) sonuc.yardimciBina++;
    if (makine) sonuc.yardimciMakine++;
    if (eskiIdare) sonuc.eskiIdare++;
    if (bina || makine || eskiIdare) sonuc.belgeler.push({ belgeNo: no, bina, makine, eskiIdare });
  }
  sonuc.incelemeGereken = sonuc.belgeler.length;
  return sonuc;
}

module.exports = { finansalKontrol };
