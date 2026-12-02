// Dosya sayısı yerine istenen evrak satırlarını karşılaştırır. Aynı evrağa
// yüklenen birden fazla dosya tek satırı karşılar; tekrar istenen evraklarda
// yalnız tekrar isteme tarihinden sonraki yükleme/not geçerlidir.
export const istenenEvrakDurumlari = (istenenEvraklar, yuklenenEvraklar) => {
  const dosyalar = Array.isArray(yuklenenEvraklar) ? yuklenenEvraklar : [];
  return (Array.isArray(istenenEvraklar) ? istenenEvraklar : [])
    .map((evrak, i) => ({ evrak, sira: i + 1 }))
    .filter(({ evrak }) => evrak && evrak.zorunlu !== false && String(evrak.ad || '').trim())
    .map(({ evrak, sira }) => {
      const id = evrak._id ? String(evrak._id) : '';
      const esik = evrak.tekrarIstemeTarihi ? new Date(evrak.tekrarIstemeTarihi).getTime() : 0;
      const sonra = (tarih) => !esik || (!!tarih && new Date(tarih).getTime() > esik);
      const dosyaGeldi = !!id && dosyalar.some((dosya) => dosya
        && String(dosya.istenenEvrakId || '') === id && sonra(dosya.yuklemeTarihi));
      const nedenBildirildi = !!String(evrak.yuklenememeNedeni || '').trim() && sonra(evrak.nedenBildirimTarihi);
      return { evrak, sira, dosyaGeldi, nedenBildirildi };
    });
};
