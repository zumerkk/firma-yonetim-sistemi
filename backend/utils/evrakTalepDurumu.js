// Dosya sayısını değil, istenen farklı evrak yuvalarını sayar. Bilgi notu
// dosyanın yerine geçmez; tekrar istenmiş evrakta eski yüklemeler sayılmaz.
function evrakTalepDurumu(talep) {
  const istenenler = (talep.istenenEvraklar || []).filter((e) => e.zorunlu !== false && String(e.ad || '').trim());
  const dosyalar = talep.yuklenenEvraklar || [];
  const eksikler = istenenler.filter((e) => {
    const esik = e.tekrarIstemeTarihi ? new Date(e.tekrarIstemeTarihi).getTime() : 0;
    return !dosyalar.some((d) => String(d.istenenEvrakId || '') === String(e._id)
      && (!esik || (d.yuklemeTarihi && new Date(d.yuklemeTarihi).getTime() > esik)));
  });
  const istenen = istenenler.length, gelen = istenen - eksikler.length;
  const gonderildi = talep.aktif !== false && talep.evrakTalepYayinda === true
    && !!talep.evrakTalepGonderimTarihi && istenen > 0 && !eksikler.length
    && talep.evrakTalepGonderilenYayinSurumu === talep.evrakTalepYayinSurumu
    && talep.evrakTalepGonderilenYanitSurumu === (talep.evrakTalepYanitSurumu || 0);
  return { tamamlanma: { gelen, istenen, oran: istenen ? Math.round(100 * gelen / istenen) : 0 },
    gonderildi, gonderimTarihi: gonderildi ? talep.evrakTalepGonderimTarihi : null,
    eksikEvraklar: eksikler.map((e) => e.ad) };
}

function evrakTalepOzeti(talep) {
  const { eksikEvraklar, ...ozet } = evrakTalepDurumu(talep);
  return ozet;
}

module.exports = { evrakTalepDurumu, evrakTalepOzeti };
