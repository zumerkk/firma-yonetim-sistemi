import {
  OFFICE_DOSYA_SINIRI, OFFICE_HTML_SINIRI, OFFICE_METIN_SINIRI, OFFICE_SAYFA_SINIRI,
  OFFICE_SATIR_SINIRI, OFFICE_SUTUN_SINIRI, OFFICE_HUCRE_SINIRI, OFFICE_SURE_SINIRI
} from './officeOnizlemeSinirlari';

const izinli = new Set(['P', 'DIV', 'SPAN', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'UL', 'OL', 'LI',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'SUB', 'SUP', 'HR']);
const atilan = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE',
  'SVG', 'MATH', 'IMG', 'PICTURE', 'AUDIO', 'VIDEO', 'SOURCE', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT']);
const sinirHatasi = () => new Error('Bu belge önizleme sınırını aşıyor. Dosyayı indirerek açabilirsiniz.');
const iptalHatasi = () => new DOMException('Önizleme kapatıldı.', 'AbortError');
const bytesOku = (blob, signal) => new Promise((resolve, reject) => {
  const okuyucu = new FileReader();
  const iptal = () => { okuyucu.abort(); reject(iptalHatasi()); };
  const temizle = () => signal?.removeEventListener('abort', iptal);
  okuyucu.onload = () => { temizle(); resolve(new Uint8Array(okuyucu.result)); };
  okuyucu.onerror = () => { temizle(); reject(new Error('Dosya okunamadı.')); };
  okuyucu.onabort = () => { temizle(); reject(iptalHatasi()); };
  signal?.addEventListener('abort', iptal, { once: true });
  okuyucu.readAsArrayBuffer(blob);
});

// Mammoth güvenilmeyen belgeyi temizlemez. Worker çıktısı yalnız izinli belge
// öğelerine indirgenir; tüm URL, stil, olay ve kimlik nitelikleri çıkarılır.
export const officeHtmlTemizle = (html) => {
  if (typeof html !== 'string' || html.length > OFFICE_HTML_SINIRI) throw sinirHatasi();
  const belge = document.createElement('template');
  belge.innerHTML = html;
  const ogeler = [...belge.content.querySelectorAll('*')];
  if (ogeler.length > 12000 || (belge.content.textContent || '').length > OFFICE_METIN_SINIRI) throw sinirHatasi();
  ogeler.reverse().forEach((oge) => {
    if (atilan.has(oge.tagName)) { oge.remove(); return; }
    if (!izinli.has(oge.tagName)) { oge.replaceWith(...oge.childNodes); return; }
    [...oge.attributes].forEach((nitelik) => {
      const ad = nitelik.name.toLowerCase();
      if (['TD', 'TH'].includes(oge.tagName) && ['colspan', 'rowspan'].includes(ad) && /^\d{1,3}$/.test(nitelik.value)) {
        oge.setAttribute(ad, Math.max(1, Math.min(ad === 'colspan' ? OFFICE_SUTUN_SINIRI : OFFICE_SATIR_SINIRI, Number(nitelik.value))));
      } else oge.removeAttribute(nitelik.name);
    });
  });
  return belge.innerHTML;
};

const sonucuDogrula = (sonuc, tur) => {
  if (tur === 'docx' && sonuc?.tur === 'docx') return { tur, html: officeHtmlTemizle(sonuc.html) };
  if (tur !== 'excel' || sonuc?.tur !== 'excel' || !Array.isArray(sonuc.sayfalar) || sonuc.sayfalar.length > OFFICE_SAYFA_SINIRI) throw sinirHatasi();
  let toplam = 0;
  sonuc.sayfalar.forEach((sayfa) => {
    if (typeof sayfa.ad !== 'string' || sayfa.ad.length > 100 || !Array.isArray(sayfa.sutunlar) || sayfa.sutunlar.length > OFFICE_SUTUN_SINIRI
      || !Array.isArray(sayfa.satirlar) || sayfa.satirlar.length > OFFICE_SATIR_SINIRI) throw sinirHatasi();
    if (!sayfa.sutunlar.every((s) => typeof s === 'string' && /^[A-Z]{1,3}$/.test(s))) throw sinirHatasi();
    sayfa.satirlar.forEach((satir) => {
      if (!Number.isInteger(satir.no) || satir.no < 1 || satir.no > OFFICE_SATIR_SINIRI || !Array.isArray(satir.degerler) || satir.degerler.length > OFFICE_SUTUN_SINIRI) throw sinirHatasi();
      satir.degerler.forEach((deger) => {
        if (typeof deger !== 'string' || deger.length > OFFICE_HUCRE_SINIRI) throw sinirHatasi();
        toplam += deger.length;
        if (toplam > OFFICE_METIN_SINIRI) throw sinirHatasi();
      });
    });
  });
  return sonuc;
};

export const officeOnizlemeHazirla = async (blob, tur, { signal } = {}) => {
  if (signal?.aborted) throw iptalHatasi();
  if (blob.size > OFFICE_DOSYA_SINIRI) throw new Error('10 MB üzerindeki Office dosyaları önizlenemiyor. Dosyayı indirerek açabilirsiniz.');
  const bytes = await bytesOku(blob, signal);
  if (signal?.aborted) throw iptalHatasi();
  const { officeWorkerOlustur } = await import('./officeOnizlemeWorkerFactory');
  if (signal?.aborted) throw iptalHatasi();
  return new Promise((resolve, reject) => {
    const worker = officeWorkerOlustur();
    let bitti = false;
    let zamanlayici;
    const bitir = (hata, sonuc) => {
      if (bitti) return;
      bitti = true; clearTimeout(zamanlayici); signal?.removeEventListener('abort', iptal);
      worker.terminate(); hata ? reject(hata) : resolve(sonuc);
    };
    const iptal = () => bitir(iptalHatasi());
    signal?.addEventListener('abort', iptal, { once: true });
    zamanlayici = setTimeout(() => bitir(new Error('Belge önizlemesi zaman aşımına uğradı. Dosyayı indirerek açabilirsiniz.')), OFFICE_SURE_SINIRI);
    worker.onmessage = ({ data }) => {
      if (bitti) return;
      if (data?.hata) { bitir(new Error(data.hata)); return; }
      try { bitir(null, sonucuDogrula(data?.sonuc, tur)); }
      catch (error) { bitir(error); }
    };
    worker.onerror = () => bitir(new Error('Office önizlemesi açılamadı. Dosyayı indirerek açabilirsiniz.'));
    try {
      const veri = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      worker.postMessage({ veri, tur }, [veri]);
    } catch (error) { bitir(new Error('Office önizlemesi açılamadı. Dosyayı indirerek açabilirsiniz.')); }
  });
};
