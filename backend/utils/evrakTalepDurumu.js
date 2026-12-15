// İlerleme gerçek dosyası gelen farklı evrak yuvalarını sayar. Gönderim için
// kaydedilmiş açıklama da yanıt kabul edilir; tekrar istenen evrakta eski
// dosyalar ve açıklamalar geçersizdir.
function evrakTalepYanitlari(talep) {
  const istenenler = (talep.istenenEvraklar || []).filter((e) => e.zorunlu !== false && String(e.ad || '').trim());
  const dosyalar = talep.yuklenenEvraklar || [];
  return istenenler.map((e) => {
    const esik = e.tekrarIstemeTarihi ? new Date(e.tekrarIstemeTarihi).getTime() : 0;
    const sonra = (tarih) => !esik || (!!tarih && new Date(tarih).getTime() > esik);
    const dosyaGeldi = dosyalar.some((d) => String(d.istenenEvrakId || '') === String(e._id) && sonra(d.yuklemeTarihi));
    const aciklamaGecerli = !!String(e.yuklenememeNedeni || '').trim() && sonra(e.nedenBildirimTarihi);
    return { evrak: e, dosyaGeldi, aciklamaGecerli };
  });
}

function evrakTalepDurumu(talep) {
  const yanitlar = evrakTalepYanitlari(talep);
  const eksikler = yanitlar.filter((y) => !y.dosyaGeldi && !y.aciklamaGecerli);
  const istenen = yanitlar.length, gelen = yanitlar.filter((y) => y.dosyaGeldi).length;
  const gonderimeHazir = talep.evrakTalepPasif !== true && istenen > 0 && !eksikler.length;
  const gonderildi = talep.aktif !== false && talep.evrakTalepYayinda === true
    && !!talep.evrakTalepGonderimTarihi && gonderimeHazir
    && talep.evrakTalepGonderilenYayinSurumu === talep.evrakTalepYayinSurumu
    && talep.evrakTalepGonderilenYanitSurumu === (talep.evrakTalepYanitSurumu || 0);
  return { tamamlanma: { gelen, istenen, oran: istenen ? Math.round(100 * gelen / istenen) : 0 },
    gonderimeHazir, gonderildi, gonderimTarihi: gonderildi ? talep.evrakTalepGonderimTarihi : null,
    eksikEvraklar: eksikler.map((y) => y.evrak.ad) };
}

function evrakTalepOzeti(talep) {
  const { eksikEvraklar, ...ozet } = evrakTalepDurumu(talep);
  return ozet;
}

const evrakTalepIslemKosulu = (talep) => ({ evrakTalepPasif: { $ne: true },
  evrakTalepPasifSurumu: talep.evrakTalepPasifSurumu || { $in: [0, null] } });

module.exports = { evrakTalepDurumu, evrakTalepOzeti, evrakTalepYanitlari, evrakTalepIslemKosulu };
