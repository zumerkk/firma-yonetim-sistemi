import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Chip, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import DownloadIcon from '@mui/icons-material/Download';
import VisibilityIcon from '@mui/icons-material/Visibility';
import svc from '../../services/evrakTalepService';
import eskiSvc from '../../services/islemEvrakService';
import IslemEvrakPublicUpload from '../IslemEvrak/IslemEvrakPublicUpload';
import DosyaOnizlemeDialog from '../../components/common/DosyaOnizlemeDialog';
import { editoreHazirla, htmlTemizle } from '../../utils/mailHtml';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { hataMesaji } from '../../utils/hataMesaji';

const kimlik = (v) => String(v?._id || v?.id || v || '');
const tarih = (d) => d ? new Date(d).toLocaleString('tr-TR') : '';

function PasifEvraklar({ detay, dosyaAc }) {
  const dosyaDugmeleri = (dosya, tur, id) => <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
    <Button startIcon={<VisibilityIcon />} size="small" onClick={() => dosyaAc(detay, dosya, true, tur, id)}>{dosya.dosyaAdi}</Button>
    <Button startIcon={<DownloadIcon />} size="small" aria-label={`${dosya.dosyaAdi} indir`}
      onClick={() => dosyaAc(detay, dosya, false, tur, id)}>İndir</Button>
  </Stack>;
  return <Paper variant="outlined" sx={{ p: 2, overflowWrap: 'anywhere' }}>
    <Typography variant="subtitle2" fontWeight={700}>İstenen Evraklar</Typography>
    {(detay.istenenEvraklar || []).map((e) => <Box key={e.id} sx={{ py: 1, borderBottom: '1px solid #e2e8f0' }}>
      <Typography variant="body2" fontWeight={600}>{e.ad}</Typography>
      {e.aciklama && <Typography variant="body2" color="text.secondary">{e.aciklama}</Typography>}
      {e.yuklenememeNedeni && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>Bilgi notu: {e.yuklenememeNedeni}</Typography>}
      {e.tekrarIstemeNotu && <Typography variant="body2">Tekrar isteme notu: {e.tekrarIstemeNotu}</Typography>}
      {(e.ornekDosyalar || []).map((o) => <Box key={o.indeks}>{dosyaDugmeleri(o, 'ornek', e.id)}</Box>)}
    </Box>)}
    {!!detay.ekBelgeler?.length && <Typography variant="subtitle2" fontWeight={700} sx={{ mt: 2 }}>Ek Belgeler</Typography>}
    {(detay.ekBelgeler || []).map((e) => <Typography key={e.id} variant="body2">{e.ad}</Typography>)}
    <Typography variant="subtitle2" fontWeight={700} sx={{ mt: 2 }}>Yüklediğiniz Evraklar ({detay.yuklenenEvraklar?.length || 0})</Typography>
    {(detay.yuklenenEvraklar || []).map((d) => <Box key={d.id} sx={{ py: 1 }}>
      <Typography variant="body2">{d.istenenEvrakAdi}</Typography>
      {dosyaDugmeleri(d, 'yuklenen', d.id)}
    </Box>)}
  </Paper>;
}

export default function EvrakTalepPublic() {
  const { token } = useParams();
  const [veri, setVeri] = useState(null);
  const [detaylar, setDetaylar] = useState({});
  const [acik, setAcik] = useState(false);
  const [busy, setBusy] = useState('');
  const [hata, setHata] = useState('');
  const [onizleme, setOnizleme] = useState(null);
  const [yuklemeDurumlari, setYuklemeDurumlari] = useState({});
  const [taslakDurumlari, setTaslakDurumlari] = useState({});
  const gonderimHazirliklari = useRef({});
  const istek = useRef(null);
  const satirlar = useRef({});
  const kaydirilan = useRef(null);

  useEffect(() => {
    const controller = new AbortController(); istek.current?.abort(); setVeri(null); setDetaylar({}); setAcik(false); setHata(''); setBusy(''); setOnizleme(null); setYuklemeDurumlari({}); setTaslakDurumlari({}); gonderimHazirliklari.current = {}; kaydirilan.current = null;
    svc.publicListe(token, { signal: controller.signal })
      .then((r) => { if (!controller.signal.aborted) setVeri(r); })
      .catch((e) => { if (!controller.signal.aborted) setHata(e?.response?.data?.message || 'Bağlantı geçersiz veya kapatılmış.'); });
    return () => { controller.abort(); istek.current?.abort(); };
  }, [token]);

  useEffect(() => {
    if (!acik) kaydirilan.current = null;
    if (acik && detaylar[acik] && kaydirilan.current !== acik) {
      kaydirilan.current = acik; satirlar.current[acik]?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }, [acik, detaylar]);

  const talebiAc = async (talepId, expanded) => {
    if (busy) return;
    if (!expanded) { setAcik(false); return; }
    // Yeniden açarken önceki yetkiyle yükleme formunu geçici olarak bile gösterme.
    setDetaylar({});
    setAcik(talepId); setHata(''); setYuklemeDurumlari((d) => ({ ...d, [talepId]: true }));
    const controller = new AbortController(); istek.current = controller; setBusy(talepId);
    try {
      const r = await svc.publicAc(token, talepId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setDetaylar((d) => ({ ...d, [talepId]: r }));
      setVeri((v) => ({ ...v, talepler: v.talepler.map((t) => kimlik(t) === talepId ? { ...t, pasif: r.pasif ?? t.pasif, yeni: false } : t) }));
    } catch (e) {
      if (!controller.signal.aborted) { setHata(e?.response?.data?.message || 'Talep açılamadı.'); setAcik(false); }
    } finally {
      if (!controller.signal.aborted) setBusy('');
      if (istek.current === controller) istek.current = null;
    }
  };

  const durumGuncelle = (talepId, bilgi) => {
    const guncel = {
      ...(bilgi.tamamlanma ? { tamamlanma: bilgi.tamamlanma } : {}),
      ...(typeof bilgi.gonderimeHazir === 'boolean' ? { gonderimeHazir: bilgi.gonderimeHazir } : {}),
      ...(typeof bilgi.gonderildi === 'boolean' ? { gonderildi: bilgi.gonderildi, gonderimTarihi: bilgi.gonderimTarihi || null } : {})
    };
    setDetaylar((d) => d[talepId] ? { ...d, [talepId]: { ...d[talepId], ...guncel } } : d);
    setVeri((v) => v ? { ...v, talepler: v.talepler.map((t) => kimlik(t) === talepId ? { ...t, ...guncel } : t) } : v);
  };

  const gonder = async (talepId) => {
    if (busy || detaylar[talepId]?.pasif || yuklemeDurumlari[talepId]) return;
    const hazirlik = gonderimHazirliklari.current[talepId];
    if (hazirlik && !hazirlik.taslakHazir) return;
    const controller = new AbortController(); istek.current = controller; setBusy(talepId); setHata('');
    try {
      if (hazirlik?.kaydet) {
        const guncel = await hazirlik.kaydet();
        if (controller.signal.aborted) return;
        durumGuncelle(talepId, guncel);
        if (guncel.gonderimeHazir !== true) throw new Error('İstenen evrakları yükleyin veya yükleyemediklerinizin yanına açıklama yazın.');
      }
      const sonuc = await svc.publicGonder(token, talepId, { signal: controller.signal });
      if (!controller.signal.aborted) durumGuncelle(talepId, sonuc);
    } catch (e) {
      if (!controller.signal.aborted) {
        const eksikler = e?.response?.data?.eksikEvraklar;
        setHata(eksikler?.length ? `Eksik evraklar: ${eksikler.join(', ')}. Bu evrakları yükleyin veya yanlarına açıklama yazın.`
          : e?.response?.data?.message || e?.message || 'Evraklar gönderilemedi. Lütfen yeniden deneyin.');
      }
    } finally {
      if (!controller.signal.aborted) setBusy('');
      if (istek.current === controller) istek.current = null;
    }
  };

  const dosyaAc = async (detay, dosya, onizle, tur = 'ek', id = kimlik(dosya)) => {
    const yukle = (signal) => {
      if (detay.pasif) return svc.publicPasifDosya(token, acik, tur, id, { signal, ornek: dosya.indeks });
      return signal ? eskiSvc.publicMailEkiIndir(detay.uploadToken, id, { signal }) : eskiSvc.publicMailEkiIndir(detay.uploadToken, id);
    };
    if (onizle) {
      setOnizleme({ ad: dosya.dosyaAdi || 'Ek', mimeType: dosya.mimeType, yukle });
      return;
    }
    setHata('');
    try {
      dosyayiGoster(await yukle(), dosya);
    } catch (e) { setHata(await hataMesaji(e, 'Dosya açılamadı.')); }
  };

  return <Box sx={{ bgcolor: '#f1f5f9', minHeight: '100vh', p: { xs: 1.5, md: 3 } }}>
    <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction="row" alignItems="center" spacing={1.5}>
          <Box component="img" src="/brandmark-20261123.png" alt="GM Planlama amblemi" sx={{ width: 44, height: 44, objectFit: 'contain' }} />
          <Box><Typography variant="h6" fontWeight={700}>GM Planlama</Typography><Typography variant="body2" color="text.secondary">Evrak Talep Sistemi</Typography></Box>
        </Stack>
        {veri && <Typography component="h1" variant="h6" fontWeight={700} sx={{ mt: 2 }}>{veri.firmaAdi}</Typography>}
        {veri?.takipId && <Typography variant="body2" color="text.secondary">Talep Takip No: {veri.takipId}</Typography>}
      </Paper>
      {hata && <Alert severity="error" sx={{ mb: 2 }}>{hata}</Alert>}
      {!veri && !hata && <CircularProgress aria-label="Evrak talepleri yükleniyor" size={28} />}
      {veri && !veri.talepler?.length && <Paper sx={{ p: 3 }}><Typography>Henüz paylaşılmış evrak talebi bulunmuyor.</Typography></Paper>}
      {veri?.talepler?.length > 0 && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>İçeriği görmek için ilgili talebi seçin.</Typography>}
      {(veri?.talepler || []).map((t) => {
        const talepId = kimlik(t); const detay = detaylar[talepId];
        const taslak = taslakDurumlari[talepId];
        const gonderildi = detay?.gonderildi === true && !taslak?.degisiklikVar;
        const hazir = taslak ? taslak.taslakHazir : detay?.gonderimeHazir === true;
        return <Accordion key={talepId} expanded={acik === talepId} disabled={!!busy && busy !== talepId}
          ref={(el) => { satirlar.current[talepId] = el; }} onChange={(_, expanded) => talebiAc(talepId, expanded)} disableGutters sx={{ mb: 1, scrollMarginTop: 16, '&.Mui-disabled': { opacity: 1 } }}>
          <AccordionSummary expandIcon={busy === talepId ? <CircularProgress size={20} /> : <ExpandMoreIcon />} id={`talep-${talepId}`} aria-controls={`talep-icerik-${talepId}`}
            sx={t.pasif ? { bgcolor: '#979797', color: '#111827', '&.Mui-disabled': { opacity: 1 } } : undefined}>
            <Stack direction="row" spacing={1.5} alignItems="center" useFlexGap flexWrap="wrap">
              <Typography variant="subtitle1" fontWeight={700}>Talep No: {t.talepNo}</Typography>
              <Typography variant="body2">{tarih(t.talepTarihi)}</Typography>
              {t.pasif && <Chip label="Pasif" size="small" />}
              {t.yeni && <Chip label="Yeni" size="small" color="error" sx={{ fontWeight: 700 }} />}
            </Stack>
          </AccordionSummary>
          <AccordionDetails id={`talep-icerik-${talepId}`}>
            {acik === talepId && detay && <>
              {t.pasif && <Alert severity="info" sx={{ mb: 2 }}>Bu talep pasif. İçeriği okuyabilir ve dosyaları indirebilirsiniz.</Alert>}
              <Box component="section" aria-label={`Talep ${t.talepNo} metni`} sx={{ overflowWrap: 'anywhere', '& p': { my: 1 }, mb: 2 }}
                dangerouslySetInnerHTML={{ __html: htmlTemizle(editoreHazirla(detay.metin || '')) }} />
              <Box component="section" aria-label={`Talep ${t.talepNo} ekleri`} sx={{ mb: 2 }}>
                <Typography variant="subtitle2" fontWeight={700}>Ekler</Typography>
                {(detay.ekler || detay.mailEkleri || []).map((ek) => <Stack key={kimlik(ek)} direction="row" alignItems="center" useFlexGap flexWrap="wrap" spacing={1} sx={{ py: 1, borderBottom: '1px solid #e2e8f0' }}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '7cm', maxWidth: '100%' }}>
                    <Button title={ek.dosyaAdi} size="small" sx={{ width: '2cm', minWidth: 0 }} onClick={() => dosyaAc(detay, ek, true)}><Typography variant="caption" noWrap>{ek.dosyaAdi}</Typography></Button>
                    <Typography variant="body2" color="text.secondary" noWrap={!t.pasif} title={ek.aciklama} sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{ek.aciklama}</Typography>
                  </Stack>
                  <Button size="small" startIcon={<VisibilityIcon />} onClick={() => dosyaAc(detay, ek, true)}>Önizle</Button>
                  <Button size="small" startIcon={<DownloadIcon />} onClick={() => dosyaAc(detay, ek, false)}>İndir</Button>
                </Stack>)}
                {!(detay.ekler || detay.mailEkleri || []).length && <Typography variant="body2" color="text.secondary">Bu talebe ek konulmamış.</Typography>}
              </Box>
              {t.pasif ? <PasifEvraklar detay={detay} dosyaAc={dosyaAc} /> : <IslemEvrakPublicUpload key={detay.uploadToken} token={detay.uploadToken} gomulu bilgiNotu
                gonderimSuruyor={busy === talepId} talepGonderildi={detay.gonderildi}
                onBilgi={(bilgi) => durumGuncelle(talepId, bilgi)} onIslemDurumu={(suruyor) => setYuklemeDurumlari((d) => ({ ...d, [talepId]: suruyor }))}
                onGonderimHazirligi={(durum) => {
                  gonderimHazirliklari.current[talepId] = durum;
                  setTaslakDurumlari((d) => ({ ...d, [talepId]: durum ? { taslakHazir: durum.taslakHazir, degisiklikVar: durum.degisiklikVar } : null }));
                }} />}
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2, flexWrap: 'wrap', mt: 2 }}>
                {!t.pasif && <Typography variant="body2" color="text.secondary">İstenen evrakların tamamını yükleyin. Yükleyemediğiniz evrakların yanına açıklama yazınız.</Typography>}
                {gonderildi && <Typography role="status" variant="body2" color="text.secondary">Evraklarınız gönderildi{detay.gonderimTarihi ? `: ${tarih(detay.gonderimTarihi)}` : '.'}</Typography>}
                <Button variant="contained" color="error" onClick={() => gonder(talepId)} disabled={!!t.pasif || gonderildi || !hazir || !!busy || !!yuklemeDurumlari[talepId]}
                  sx={{ width: '4cm', minHeight: '1.5cm', maxWidth: '100%', fontWeight: 700, fontSize: 16,
                    ...(t.pasif && { '&.Mui-disabled': { bgcolor: '#979797', color: '#111827' } }) }}>
                  {gonderildi ? 'Gönderildi' : busy === talepId ? 'Gönderiliyor…' : 'GÖNDER'}
                </Button>
              </Box>
            </>}
          </AccordionDetails>
        </Accordion>;
      })}
    </Box>
    <DosyaOnizlemeDialog dosya={onizleme} onClose={() => setOnizleme(null)} />
  </Box>;
}
