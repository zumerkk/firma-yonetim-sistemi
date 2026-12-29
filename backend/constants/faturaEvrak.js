const EVRAK_BOYUTU = 10 * 1024 * 1024;
const EVRAK_SAYISI = 6;

const pdf = (tur) => ({ tur, uzanti: '.pdf', mimeType: 'application/pdf' });
// Arşivler ek belge olarak saklanır, zorunlu PDF/XML belgelerinin yerine geçmez.
const arsiv = { tur: 'arsiv', istegeBagli: true };
const EVRAK_ALANLARI = {
  local: {
    faturaPdf: pdf('fatura_pdf'),
    faturaXml: { tur: 'fatura_xml', uzanti: '.xml', mimeType: 'application/xml' },
    yevmiyePdf: pdf('yevmiye_pdf'),
    arsiv
  },
  import: {
    beyannamePdf: pdf('beyanname_pdf'),
    yurtdisiFaturaPdf: pdf('yurtdisi_fatura_pdf'),
    yevmiyePdf: pdf('yevmiye_pdf'),
    arsiv
  }
};

const EVRAK_TURLERI = [...new Set(Object.values(EVRAK_ALANLARI).flatMap((alanlar) => Object.values(alanlar).map((e) => e.tur)))];

const EVRAK_ETIKETLERI = {
  fatura_pdf: 'Fatura PDF', fatura_xml: 'Fatura XML', yevmiye_pdf: 'Yevmiye Kaydı PDF',
  beyanname_pdf: 'Beyanname PDF', yurtdisi_fatura_pdf: 'Yurt Dışı Fatura PDF'
};

function eksikEvraklariBul(listType, evraklar = [], { finansalKiralamaMi = false } = {}) {
  return Object.entries(EVRAK_ALANLARI[listType]).filter(([, { tur, istegeBagli }]) =>
    !istegeBagli && !(listType === 'local' && finansalKiralamaMi === true && tur === 'fatura_xml') && !evraklar.some((e) => e.tur === tur))
    .map(([alan, { tur }]) => ({ alan, tur, etiket: EVRAK_ETIKETLERI[tur] }));
}

function zorunluEvraklariDogrula(listType, evraklar, secenekler) {
  const eksikEvraklar = eksikEvraklariBul(listType, evraklar, secenekler);
  if (eksikEvraklar.length) throw Object.assign(new Error(`Eksik evraklar: ${eksikEvraklar.map((e) => e.etiket).join(', ')} yükleyin.`), {
    status: 400, code: 'ZORUNLU_EVRAK_EKSIK', eksikEvraklar
  });
}

module.exports = { EVRAK_BOYUTU, EVRAK_SAYISI, EVRAK_ALANLARI, EVRAK_TURLERI, eksikEvraklariBul, zorunluEvraklariDogrula };
