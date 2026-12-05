export const dosyayiGoster = (response, dosya, pencere) => {
  const adres = URL.createObjectURL(new Blob([response.data], { type: dosya.mimeType || response.headers?.['content-type'] || 'application/octet-stream' }));
  if (pencere) {
    pencere.location.href = adres;
    setTimeout(() => URL.revokeObjectURL(adres), 60000);
  } else {
    const a = document.createElement('a'); a.href = adres; a.download = dosya.dosyaAdi || dosya.orijinalAd || 'evrak';
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(adres);
  }
};
