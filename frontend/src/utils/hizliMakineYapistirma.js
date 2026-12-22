import { parseDateText } from './dateUtils';

// Excel'den gelen bir satırı önce birleştir; miktar/fiyat ayrı kur işleriyle birbirini ezmesin.
export function yapistirilanMakineSatiri(satir, hucreler, sutunlar, baslangic, sayiyaCevir) {
  const yeni = { ...satir };
  hucreler.forEach((hucre, indeks) => {
    const sutun = sutunlar[baslangic + indeks];
    if (!sutun || sutun.computed || sutun.type === 'display') return;
    let deger = hucre.trim();
    if (sutun.type === 'number') deger = sayiyaCevir(deger);
    // S.Tarih Türkiye biçiminde yapıştırıldığında ay ve gün yer değiştirmesin.
    if (sutun.key === 'silinmeTarihi') {
      const tarih = parseDateText(deger);
      if (!deger || tarih) yeni.silinmeTarihi = tarih;
      return;
    }
    if (sutun.options) deger = ({ E: 'EVET', H: 'HAYIR', A: 'Ana Makine', Y: 'Yardımcı Makine' })[deger] || deger;
    const hedefler = {
      talepDurum: ['talep', 'durum'], talepTarihi: ['talep', 'talepTarihi'],
      kararDurum: ['karar', 'kararDurumu'], kararTarihi: ['karar', 'kararTarihi']
    };
    const hedef = hedefler[sutun.key];
    if (hedef) yeni[hedef[0]] = { ...yeni[hedef[0]], [hedef[1]]: deger || null };
    else yeni[sutun.key] = deger;
    if (sutun.key === 'birim') yeni.birimAciklamasi = sutun.optionLabels?.[deger] || '';
  });
  return yeni;
}
