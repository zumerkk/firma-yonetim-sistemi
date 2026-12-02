import { useState } from 'react';

const ESKI_ORTAK_ANAHTAR = 'musteriBelge.giren';
const anahtar = (token) => typeof token === 'string' && token.trim()
  ? `${ESKI_ORTAK_ANAHTAR}:${encodeURIComponent(token)}` : null;

const ortakKaydiTemizle = () => {
  try { localStorage.removeItem(ESKI_ORTAK_ANAHTAR); } catch { /* Depolama kapalı olabilir. */ }
};

const oku = (token) => {
  const kapsam = anahtar(token);
  if (!kapsam) return '';
  ortakKaydiTemizle();
  try { return localStorage.getItem(kapsam) || ''; } catch { return ''; }
};

export default function useMusteriGirenAdi(token) {
  const [deger, setDeger] = useState(() => ({ token, ad: oku(token) }));
  // Bağlantı değiştiği çizimde bile önceki firmanın taslağını gösterme.
  const giren = deger.token === token ? deger.ad : oku(token);
  const setGiren = (ad) => setDeger({ token, ad });
  const gireniKaydet = () => {
    const kapsam = anahtar(token);
    if (!kapsam) return;
    ortakKaydiTemizle();
    try {
      if (giren.trim()) localStorage.setItem(kapsam, giren.trim());
      else localStorage.removeItem(kapsam);
    } catch { /* İsim alanı depolama olmadan da kullanılabilir. */ }
  };
  return [giren, setGiren, gireniKaydet];
}
