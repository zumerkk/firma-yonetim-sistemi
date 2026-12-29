// 🌐 İŞLEM EVRAK PUBLIC YÜKLEME - /evrak/:token (AUTH YOK)
// Firma, maildeki bağlantıdan istenen evrakları yükler.
// Müşteri yüklemeleri yalnız ilgili talebin bağlantısıyla açılır.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EVRAK_ACCEPT } from '../../utils/yuklemeTurleri';
import { useParams } from 'react-router-dom';
import {
  Box, Paper, Typography, Stack, Button, TextField, Chip, Alert,
  CircularProgress, Divider,
  Accordion, AccordionSummary, AccordionDetails, IconButton, Tooltip
} from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import DownloadIcon from '@mui/icons-material/Download';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import AddIcon from '@mui/icons-material/Add';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import VisibilityIcon from '@mui/icons-material/Visibility';
import UploadProgress from '../../components/common/UploadProgress';
import DosyaOnizlemeDialog from '../../components/common/DosyaOnizlemeDialog';
import usePanoDosyaYapistir from '../../hooks/usePanoDosyaYapistir';
import svc from '../../services/islemEvrakService';
import { editoreHazirla, htmlTemizle } from '../../utils/mailHtml';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { hataMesaji } from '../../utils/hataMesaji';

const dosyaBilgisi = (dosya) => [
  dosya.yuklemeTarihi && new Date(dosya.yuklemeTarihi).toLocaleString('tr-TR'),
  dosya.fileSize > 0 && `${Math.ceil(dosya.fileSize / 1024).toLocaleString('tr-TR')} KB`
].filter(Boolean).join(' · ');

const aciklamaDurumu = (bilgi, nedenler) => {
  const evraklar = bilgi?.istenenEvraklar || [];
  const satirlar = evraklar.map((e) => {
    const taslakVar = Object.prototype.hasOwnProperty.call(nedenler, e.id);
    const kayitli = e.yuklenememeNedeni || '';
    const metin = taslakVar ? nedenler[e.id] : kayitli;
    const degisti = taslakVar && (metin !== kayitli || e.aciklamaGecerli !== true) && (!!metin.trim() || e.dosyaGeldi !== true);
    return { id: e.id, neden: metin, degisti,
      hazir: e.dosyaGeldi === true || (taslakVar ? !!metin.trim() : e.aciklamaGecerli === true) };
  });
  return {
    taslakHazir: satirlar.length > 0 && satirlar.every((s) => s.hazir),
    degisiklikVar: satirlar.some((s) => s.degisti),
    kaydedilecek: satirlar.filter((s) => s.degisti && s.neden.trim()).map(({ id, neden }) => ({ id, neden }))
  };
};

const IslemEvrakPublicUpload = ({ token: verilenToken, gomulu = false, bilgiNotu = false, onBilgi, onIslemDurumu, onGonderimHazirligi, gonderimSuruyor = false, talepGonderildi = false }) => {
  const params = useParams();
  const token = verilenToken || params.token;
  const [bilgi, setBilgi] = useState(null);
  const [loading, setLoading] = useState(true);
  const [hata, setHata] = useState('');
  const [yukleniyor, setYukleniyor] = useState(false);
  const [silinenDosyaId, setSilinenDosyaId] = useState(null);
  const [dosyaHatasi, setDosyaHatasi] = useState(null);
  const [sonuc, setSonuc] = useState('');
  const [seciliEvrak, setSeciliEvrak] = useState('');
  const [nedenler, setNedenler] = useState({});
  const [nedenAcik, setNedenAcik] = useState({});
  const [yukleyenAdi, setYukleyenAdi] = useState('');
  // Firma tarafı en çok burada bekliyor: belirsiz bar yerine gerçek yüzde gösterilir
  const [yukleme, setYukleme] = useState(null);
  // ➕ Firmanın kendi eklediği belge — müşteri (13.10.2026): "en alt kısma + işareti ile Ek belge ekleme
  // koyalım firma isterse ekleyebilsin. Belge ismi yazıp kaydetsin > sonra yüklesin"
  const [ekFormAcik, setEkFormAcik] = useState(false);
  const [ekAd, setEkAd] = useState('');
  const [onizleme, setOnizleme] = useState(null);
  const bilgiBildirimRef = useRef(onBilgi); bilgiBildirimRef.current = onBilgi;
  const islemBildirimRef = useRef(onIslemDurumu); islemBildirimRef.current = onIslemDurumu;
  const hazirlikBildirimRef = useRef(onGonderimHazirligi); hazirlikBildirimRef.current = onGonderimHazirligi;
  const gonderimKaydetRef = useRef(null);
  const notKayitRef = useRef(false);
  const bilgiRef = useRef(bilgi); bilgiRef.current = bilgi;
  const nedenlerRef = useRef(nedenler); nedenlerRef.current = nedenler;
  const tokenRef = useRef(token); tokenRef.current = token;
  const yasiyorRef = useRef(true);
  const onizlemeEtkin = gomulu && bilgiNotu;
  const kilitli = yukleniyor || !!silinenDosyaId || gonderimSuruyor;

  useEffect(() => {
    yasiyorRef.current = true;
    return () => { yasiyorRef.current = false; islemBildirimRef.current?.(false); hazirlikBildirimRef.current?.(null); };
  }, []);
  useEffect(() => { islemBildirimRef.current?.(loading || yukleniyor || !!silinenDosyaId); }, [loading, yukleniyor, silinenDosyaId]);

  const yukle = useCallback(async (sessiz = false, hatayiIlet = false) => {
    if (!sessiz) setLoading(true);
    try {
      const veri = await svc.publicBilgi(token);
      if (!yasiyorRef.current || tokenRef.current !== token) return;
      setBilgi(veri);
      bilgiBildirimRef.current?.(veri);
      setHata(''); setDosyaHatasi(null);
      return veri;
    } catch (e) {
      if (yasiyorRef.current && tokenRef.current === token) {
        if ([403, 404, 410].includes(e?.response?.status)) { setBilgi(null); setOnizleme(null); }
        setHata(e?.response?.data?.message || 'Bağlantı geçersiz veya süresi dolmuş.');
      }
      if (hatayiIlet) throw e;
    } finally { if (yasiyorRef.current && tokenRef.current === token) setLoading(false); }
  }, [token]);

  useEffect(() => {
    setBilgi(null); setOnizleme(null); setSeciliEvrak(''); setNedenler({}); setNedenAcik({}); setYukleyenAdi('');
    setSilinenDosyaId(null); setDosyaHatasi(null); setSonuc('');
    yukle();
  }, [yukle]);
  useEffect(() => {
    if (onizlemeEtkin) hazirlikBildirimRef.current?.({ ...aciklamaDurumu(bilgi, nedenler), kaydet: () => gonderimKaydetRef.current() });
  }, [bilgi, nedenler, onizlemeEtkin]);

  // Dosya seçimi ve panodan yapıştırma aynı yükleme yolunu kullanır
  const dosyalariYukle = async (files, evrakId = seciliEvrak) => {
    if (!files.length) return;
    setYukleniyor(true); setSonuc(''); setHata('');
    const toplamBayt = files.reduce((s, f) => s + (f.size || 0), 0);
    setYukleme({ fileName: files.length > 1 ? `${files.length} dosya` : files[0].name, pct: 0, loaded: 0, total: toplamBayt });
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('dosyalar', f));
      if (evrakId) fd.append('istenenEvrakId', evrakId);
      if (yukleyenAdi.trim()) fd.append('yukleyenAdi', yukleyenAdi.trim());
      const r = await svc.publicYukle(token, fd, (p) => setYukleme((o) => (o ? { ...o, ...p } : o)));
      setSonuc(r.message || 'Dosyanız yüklendi.');
      await yukle(true); // durum işaretleri tazelensin
    } catch (err) {
      setSonuc('');
      setHata(err?.kullaniciMesaji || err?.response?.data?.message || 'Dosya yüklenemedi. Lütfen tekrar deneyin.');
    } finally {
      setYukleniyor(false);
      setYukleme(null);
    }
  };

  // Blob'u tarayıcıda dosya olarak indir
  const blobIndir = (data, ad) => {
    const adres = URL.createObjectURL(new Blob([data]));
    const bag = document.createElement('a');
    bag.href = adres;
    bag.download = ad;
    document.body.appendChild(bag);
    bag.click();
    bag.remove();
    URL.revokeObjectURL(adres);
  };

  // Mailde gönderilen (maile özel) ek — müşteri (23.10.2026): linkte de indirilebilsin
  const mailEkiIndir = async (ek) => {
    try {
      const yanit = await svc.publicMailEkiIndir(token, ek.id);
      blobIndir(yanit.data, ek.dosyaAdi || 'ek');
    } catch (_) {
      setHata('Ek indirilemedi. Lütfen yetkiliyle iletişime geçin.');
    }
  };

  // Firmanın eklediği belge satırını kaldır (yüklediği dosya danışmanda kalır)
  const ekBelgeSil = async (ek) => {
    if (!window.confirm(`"${ek.ad}" listeden kaldırılsın mı?${ek.geldiMi ? ' Yüklediğiniz dosya danışmanınızda kalır.' : ''}`)) return;
    setYukleniyor(true); setHata(''); setSonuc('');
    try {
      const r = await svc.publicEkBelgeSil(token, ek.id);
      setSonuc(r.message || 'Belge kaldırıldı.');
      await yukle(true);
    } catch (err) {
      setHata(err?.response?.data?.message || 'Belge kaldırılamadı.');
    } finally { setYukleniyor(false); }
  };

  // Maildeki ek ile aynı dosya: tarayıcıda indir
  const ornekIndir = async (evrak, ornek) => {
    try {
      const yanit = await svc.publicOrnekIndir(token, evrak.id, ornek.indeks ?? 0);
      const adres = URL.createObjectURL(new Blob([yanit.data]));
      const bag = document.createElement('a');
      bag.href = adres;
      bag.download = ornek.dosyaAdi || evrak.ornekDosyaAdi || `${evrak.ad}.pdf`;
      document.body.appendChild(bag);
      bag.click();
      bag.remove();
      URL.revokeObjectURL(adres);
    } catch (_) {
      setHata('Örnek dosya indirilemedi. Lütfen yetkiliyle iletişime geçin.');
    }
  };

  const ornekOnizle = (evrak, ornek) => setOnizleme({
    ad: ornek.dosyaAdi || evrak.ornekDosyaAdi || `${evrak.ad}.pdf`, mimeType: ornek.mimeType,
    yukle: (signal) => svc.publicOrnekIndir(token, evrak.id, ornek.indeks ?? 0, { signal })
  });

  const yuklenenIndir = async (dosya) => {
    setDosyaHatasi(null);
    try {
      const yanit = await svc.publicYuklenenIndir(token, dosya.id);
      if (yasiyorRef.current && tokenRef.current === token) dosyayiGoster(yanit, dosya);
    } catch (e) {
      const mesaj = await hataMesaji(e, 'Dosya indirilemedi.');
      if (yasiyorRef.current && tokenRef.current === token) setDosyaHatasi({ id: dosya.id, mesaj });
    }
  };

  const silinebilir = bilgi?.yuklemeSilinebilir === true && !bilgi.pasif;
  const yuklenenSil = async (dosya) => {
    if (kilitli || !silinebilir || !dosya.id) return;
    const bilgiMetni = [dosya.istenenEvrakAdi, dosya.dosyaAdi, dosyaBilgisi(dosya)].filter(Boolean).join('\n');
    const uyari = talepGonderildi || bilgi.gonderildi
      ? 'Bu dosyayı silerseniz talebi yeniden göndermeniz gerekecek.\n' : '';
    if (!window.confirm(`${bilgiMetni}\n\n${uyari}Bu dosya evrak talebinden silinsin mi?`)) return;
    setSilinenDosyaId(dosya.id); setDosyaHatasi(null); setSonuc(''); setHata('');
    try {
      // Notlar ve tekrar istenen belgeler de durumu etkiler. Sunucunun
      // hesapladığı güncel satırları ve gönderim bilgisini birlikte kullan.
      const guncel = await svc.publicYuklenenSil(token, dosya.id);
      if (!yasiyorRef.current || tokenRef.current !== token) return;
      if (guncel?.istenenEvraklar) {
        setBilgi(guncel);
        bilgiBildirimRef.current?.(guncel);
      } else if (!await yukle(true)) return;
      setSonuc('Dosya silindi.');
    } catch (e) {
      if (!yasiyorRef.current || tokenRef.current !== token) return;
      if ([403, 404, 409, 410].includes(e?.response?.status)) {
        const guncel = await yukle(true);
        if (!guncel) return;
        setHata(e.response.data?.message || 'Talep güncellendi. Lütfen dosyaları kontrol edin.');
      } else {
        setDosyaHatasi({ id: dosya.id, mesaj: e?.response?.data?.message || 'Dosya silinemedi. Lütfen tekrar deneyin.' });
      }
    } finally {
      if (yasiyorRef.current && tokenRef.current === token) setSilinenDosyaId(null);
    }
  };

  const dosyaSec = async (e, evrakId) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setSeciliEvrak(evrakId);
    await dosyalariYukle(files, evrakId);
  };

  const nedenKaydet = async (evrakId) => {
    if (gonderimSuruyor || notKayitRef.current) return;
    notKayitRef.current = true;
    setYukleniyor(true); setHata(''); setSonuc('');
    try {
      const neden = nedenler[evrakId] ?? bilgi?.istenenEvraklar?.find((e) => e.id === evrakId)?.yuklenememeNedeni ?? '';
      const r = await svc.publicNedenKaydet(token, { istenenEvrakId: evrakId, neden });
      if (!yasiyorRef.current || tokenRef.current !== token) return;
      setSonuc(r.message);
      await yukle(true, onizlemeEtkin);
      if (!yasiyorRef.current || tokenRef.current !== token) return;
      if (onizlemeEtkin) setNedenler((onceki) => { const yeni = { ...onceki }; if (yeni[evrakId] === neden) delete yeni[evrakId]; return yeni; });
      setNedenAcik(prev => ({ ...prev, [evrakId]: false }));
    } catch (err) {
      if (yasiyorRef.current && tokenRef.current === token) setHata(err?.response?.data?.message || 'Neden kaydedilemedi.');
    } finally { notKayitRef.current = false; if (yasiyorRef.current && tokenRef.current === token) setYukleniyor(false); }
  };

  const gonderimIcinKaydet = async () => {
    if (notKayitRef.current) throw new Error('Açıklama kaydı sürüyor. Lütfen tamamlanmasını bekleyin.');
    const durum = aciklamaDurumu(bilgiRef.current, nedenlerRef.current);
    if (!durum.taslakHazir) throw new Error('İstenen evrakları yükleyin veya yükleyemediklerinizin yanına açıklama yazın.');
    notKayitRef.current = true; setYukleniyor(true); setHata(''); setSonuc('');
    try {
      for (const kayit of durum.kaydedilecek) {
        await svc.publicNedenKaydet(token, { istenenEvrakId: kayit.id, neden: kayit.neden });
        if (!yasiyorRef.current || tokenRef.current !== token) throw new DOMException('Talep kapatıldı.', 'AbortError');
      }
      const guncel = await yukle(true, true);
      if (!yasiyorRef.current || tokenRef.current !== token || !guncel) throw new DOMException('Talep kapatıldı.', 'AbortError');
      if (guncel.gonderimeHazir !== true) throw new Error('İstenen evrakları yükleyin veya yükleyemediklerinizin yanına açıklama yazın.');
      setNedenler((onceki) => {
        const yeni = { ...onceki };
        durum.kaydedilecek.forEach((kayit) => { if (yeni[kayit.id] === kayit.neden) delete yeni[kayit.id]; });
        return yeni;
      });
      return guncel;
    } catch (e) {
      if (yasiyorRef.current && tokenRef.current === token) setHata(e?.response?.data?.message || e?.message || 'Açıklamalar kaydedilemedi. Lütfen yeniden deneyin.');
      throw e;
    } finally { notKayitRef.current = false; if (yasiyorRef.current && tokenRef.current === token) setYukleniyor(false); }
  };
  gonderimKaydetRef.current = gonderimIcinKaydet;

  const ekBelgeKaydet = async () => {
    setYukleniyor(true); setHata(''); setSonuc('');
    try {
      const r = await svc.publicEkBelgeEkle(token, { ad: ekAd, ekleyenAdi: yukleyenAdi.trim() });
      setSonuc(r.message || 'Belge eklendi.');
      setEkAd(''); setEkFormAcik(false);
      await yukle(true);
    } catch (err) {
      setHata(err?.response?.data?.message || 'Belge eklenemedi.');
    } finally { setYukleniyor(false); }
  };

  // 📋 Panodan yapıştırma (müşteri: kopyalanan görseli direkt yapıştırma)
  usePanoDosyaYapistir(dosyalariYukle, { aktif: !kilitli && !onizleme && !!seciliEvrak });

  if (loading) {
    return <Box sx={{ p: 6, display: 'flex', justifyContent: 'center' }}><CircularProgress /></Box>;
  }

  if (hata && !bilgi) {
    return (
      <Box sx={{ p: 3, maxWidth: 640, mx: 'auto' }}>
        <Alert severity="error">{hata}</Alert>
      </Box>
    );
  }

  const yuklemeler = new Map();
  for (const d of bilgi.yuklenenEvraklar || []) {
    if (!d.id) continue;
    const id = String(d.istenenEvrakId || '');
    if (!yuklemeler.has(id)) yuklemeler.set(id, []);
    yuklemeler.get(id).push(d);
  }
  const yuklenenleriGoster = (evrak) => {
    const dosyalar = yuklemeler.get(String(evrak?.id || ''));
    if (!dosyalar?.length) return null;
    return <Box component="section" aria-label={evrak ? `${evrak.ad} için yüklediğiniz dosyalar` : 'Diğer yüklediğiniz dosyalar'}
      sx={{ mt: 1, p: 1.25, bgcolor: '#f0f7ff', borderRadius: 1 }}>
      <Typography variant="caption" fontWeight={700}>{evrak ? 'Yüklediğiniz dosyalar' : 'Diğer yüklediğiniz dosyalar'} ({dosyalar.length})</Typography>
      {dosyalar.map((d) => (
        <Box key={d.id} sx={{ '& + &': { borderTop: '1px solid #dbeafe' } }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'flex-start', sm: 'center' }} sx={{ py: 0.5 }}>
            <Box sx={{ flex: 1, minWidth: 0, maxWidth: '100%' }}>
              <Button size="small" startIcon={<VisibilityIcon />} disabled={kilitli} sx={{ textTransform: 'none', textAlign: 'left', overflowWrap: 'anywhere' }}
                onClick={() => setOnizleme({ ad: d.dosyaAdi, mimeType: d.mimeType, yukle: (signal) => svc.publicYuklenenIndir(token, d.id, { signal }) })}>
                {d.dosyaAdi}
              </Button>
              <Typography component="div" color="text.secondary" variant="caption">{dosyaBilgisi(d)}</Typography>
            </Box>
            <Stack direction="row" spacing={1}>
              <Button size="small" startIcon={<DownloadIcon />} disabled={kilitli} aria-label={`${d.dosyaAdi} indir`} onClick={() => yuklenenIndir(d)}>İndir</Button>
              {silinebilir && <Button size="small" color="error" variant="outlined" startIcon={<DeleteOutlineIcon />} disabled={kilitli} aria-label={`${d.dosyaAdi} sil`}
                onClick={() => yuklenenSil(d)}>{silinenDosyaId === d.id ? 'Siliniyor…' : 'Sil'}</Button>}
            </Stack>
          </Stack>
          {dosyaHatasi?.id === d.id && <Alert severity="error" onClose={() => setDosyaHatasi(null)}>{dosyaHatasi.mesaj}</Alert>}
        </Box>
      ))}
    </Box>;
  };

  // Gönderilmiş mailler (en yeni önce); eski sunucu cevabında yalnız son mail var
  const mailler = Array.isArray(bilgi.gonderilenMailler) && bilgi.gonderilenMailler.length
    ? bilgi.gonderilenMailler
    : (bilgi.gonderilenMail ? [{ ...bilgi.gonderilenMail, ekler: [] }] : []);

  return (
    <Box sx={{ p: gomulu ? 0 : { xs: 2, md: 4 }, maxWidth: gomulu ? 'none' : 720, mx: 'auto' }}>
      {!gomulu && <Paper sx={{ p: 3, mb: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>{bilgi.islemAdi}</Typography>
        <Typography variant="body2" color="text.secondary">
          {bilgi.firmaAdi}{bilgi.varyantAd ? ` · ${bilgi.varyantAd}` : ''}
        </Typography>
        <Typography variant="body2" sx={{ mt: 1.5 }}>
          Aşağıda listelenen evrakları bu sayfadan yükleyebilirsiniz.
        </Typography>
      </Paper>}

      {!gomulu && mailler.length > 0 && (
        // Müşteri (23.10.2026): "linkte en güncel mail içeriği görünüyor birde ama eski/önceki gönderilen
        // mailleri de kapalı bir şekilde gösterme … bir bütün olarak" — en yenisi açık, öncekiler kapalı.
        <Paper component="section" aria-label="Gönderilen mail" sx={{ p: 3, mb: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Gönderilen mail{mailler.length > 1 ? `ler (${mailler.length})` : ''}
          </Typography>
          <MailIcerigi mail={mailler[0]} onEkIndir={mailEkiIndir} />
          {mailler.slice(1).map((m, i) => (
            <Accordion key={`${m.tarih}-${i}`} disableGutters elevation={0}
              sx={{ mt: 1.5, border: '1px solid #e2e8f0', '&:before': { display: 'none' } }}>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {m.tur === 'devam' ? 'Devam maili' : 'İlk talep'}
                  {m.tarih ? ` · ${new Date(m.tarih).toLocaleDateString('tr-TR')}` : ''} · {m.konu}
                </Typography>
              </AccordionSummary>
              <AccordionDetails sx={{ pt: 0 }}>
                <MailIcerigi mail={m} konuGizle onEkIndir={mailEkiIndir} />
              </AccordionDetails>
            </Accordion>
          ))}
        </Paper>
      )}

      <Paper sx={{ p: 3, mb: 2 }}>
        {onizlemeEtkin && <Typography sx={{ color: 'error.main', fontWeight: 800, fontSize: { xs: 18, sm: 22 }, lineHeight: 1.5, mb: 2 }}>YÜKLEDİĞİNİZ EVRAKLAR KAPATILDIĞINDA KAYITLI KALIR, DAHA SONRA DEVAM EDEBİLİRSİNİZ.</Typography>}
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>İstenen Evraklar</Typography>
        <Stack spacing={1}>
          {(bilgi.istenenEvraklar || []).map((e) => (
            <Box key={e.id} sx={{ borderBottom: '1px solid #e2e8f0', py: 1.5 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                {e.geldiMi
                  ? <CheckCircleIcon sx={{ color: '#059669', fontSize: 20 }} />
                  : <RadioButtonUncheckedIcon sx={{ color: '#cbd5e1', fontSize: 20 }} />}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{e.ad}</Typography>
                  {e.aciklama && <Typography variant="caption" color="text.secondary">{e.aciklama}</Typography>}
                  {e.yuklenememeNedeni && !e.tekrarIstendi && <Typography variant="body2" sx={{ mt: 0.5 }}>{bilgiNotu ? 'Bilgi notu' : 'Yüklenememe nedeni'}: {e.yuklenememeNedeni}</Typography>}
                  {/* Müşteri (09.10.2026): eksik / hatalı gelen evrak aynı bağlantıdan yeniden istenir */}
                  {e.tekrarIstendi && (
                    <Typography variant="body2" sx={{ mt: 0.5, color: '#b91c1c', fontWeight: 600 }}>
                      Eksik / hatalı iletildi, lütfen tekrar yükleyin{e.tekrarIstemeNotu ? `: ${e.tekrarIstemeNotu}` : '.'}
                    </Typography>
                  )}
                </Box>
                {e.tekrarIstendi && <Chip label="Tekrar yükleyin" size="small" color="error" />}
                {e.geldiMi && <Chip label={e.yuklenememeNedeni ? (bilgiNotu ? 'Bilgi notu eklendi' : 'Neden bildirildi') : 'Yüklendi'} size="small" color="success" />}
                <Button component="label" variant="contained" size="small" startIcon={<CloudUploadIcon />} disabled={kilitli}
                  onClick={() => setSeciliEvrak(e.id)}>
                  Dosya yükle
                  <input hidden type="file" accept={EVRAK_ACCEPT} multiple disabled={kilitli} aria-label={`${e.ad} yükle`} onChange={(event) => dosyaSec(event, e.id)} />
                </Button>
                {!bilgiNotu && <Button size="small" disabled={yukleniyor} onClick={() => {
                  setNedenAcik(prev => ({ ...prev, [e.id]: !prev[e.id] }));
                  setNedenler(prev => ({ ...prev, [e.id]: prev[e.id] ?? e.yuklenememeNedeni ?? '' }));
                }}>Yükleyemiyorum</Button>}
              </Stack>
              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 0.5 }}>
                {/* Müşteri (29.09.2026): "Bu belge yükleme linkinde mailde gönderdiğimiz ekleri de
                    gösterme/gönderme şansımız var mı? Bazen mail gönderilmiyor, linki whatsapptan
                    yolluyoruz." — maile eklenen örnek dosya burada da indirilebilir. */}
                {(Array.isArray(e.ornekDosyalar) ? e.ornekDosyalar
                  : (e.ornekDosyaVar ? [{ indeks: 0, dosyaAdi: e.ornekDosyaAdi }] : [])).map((ornek, i) => onizlemeEtkin
                  ? <Stack key={ornek.indeks ?? i} direction="row" spacing={0.5} alignItems="center" useFlexGap flexWrap="wrap">
                    <Button size="small" startIcon={<VisibilityIcon />} disabled={kilitli} sx={{ overflowWrap: 'anywhere' }} onClick={() => ornekOnizle(e, ornek)}>{ornek.dosyaAdi || 'Örnek önizle'}</Button>
                    <Button size="small" startIcon={<DownloadIcon />} disabled={kilitli} aria-label={`${ornek.dosyaAdi || 'Örnek'} indir`} onClick={() => ornekIndir(e, ornek)}>İndir</Button>
                  </Stack>
                  : <Button key={ornek.indeks ?? i} size="small" startIcon={<DownloadIcon />} disabled={yukleniyor}
                    sx={{ overflowWrap: 'anywhere' }} onClick={() => ornekIndir(e, ornek)}>{ornek.dosyaAdi || 'Örnek indir'}</Button>)}
              </Stack>
              {yuklenenleriGoster(e)}
              {bilgiNotu && <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1 }}>
                <TextField size="small" label="Bilgi notu ekle" value={nedenler[e.id] ?? e.yuklenememeNedeni ?? ''}
                  sx={{ width: { xs: '100%', sm: '5cm' } }} inputProps={{ maxLength: 2000, 'aria-label': `${e.ad} bilgi notu` }} disabled={kilitli}
                  onChange={(event) => { const value = event.target.value; setNedenler(prev => ({ ...prev, [e.id]: value })); }} />
                <Button size="small" variant="outlined" disabled={kilitli || !(nedenler[e.id] ?? e.yuklenememeNedeni)?.trim()}
                  onClick={() => nedenKaydet(e.id)}>Notu Kaydet</Button>
              </Stack>}
              {!bilgiNotu && nedenAcik[e.id] && <Stack spacing={1} sx={{ mt: 1 }}>
                <TextField multiline minRows={2} size="small" label={`${e.ad} yüklenememe nedeni`}
                  value={nedenler[e.id] || ''} inputProps={{ maxLength: 2000 }} disabled={yukleniyor}
                  onChange={event => { const value = event.target.value; setNedenler(prev => ({ ...prev, [e.id]: value })); }} />
                <Button variant="outlined" disabled={yukleniyor || !nedenler[e.id]?.trim()} onClick={() => nedenKaydet(e.id)}>Nedeni kaydet</Button>
              </Stack>}
            </Box>
          ))}
        </Stack>
      </Paper>

      {/* ➕ Ek belgeler: firmanın eklediği, yalnız bu talepte görünen belgeler */}
      <Paper sx={{ p: 3, mb: 2 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>Ek Belgeler</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Listede olmayan bir belge göndermek isterseniz adını yazıp ekleyin, ardından dosyasını yükleyin.
        </Typography>
        <Stack spacing={1}>
          {(bilgi.ekBelgeler || []).map((e) => (
            <Box key={e.id} sx={{ borderBottom: '1px solid #e2e8f0', py: 1 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                {e.geldiMi
                  ? <CheckCircleIcon sx={{ color: '#059669', fontSize: 20 }} />
                  : <RadioButtonUncheckedIcon sx={{ color: '#cbd5e1', fontSize: 20 }} />}
                <Typography variant="body2" sx={{ flex: 1, fontWeight: 600, overflowWrap: 'anywhere' }}>{e.ad}</Typography>
                {e.geldiMi && <Chip label="Yüklendi" size="small" color="success" />}
                <Button component="label" variant="contained" size="small" startIcon={<CloudUploadIcon />} disabled={kilitli}
                  onClick={() => setSeciliEvrak(e.id)}>
                  Dosya yükle
                  <input hidden type="file" accept={EVRAK_ACCEPT} multiple disabled={kilitli} aria-label={`${e.ad} yükle`} onChange={(event) => dosyaSec(event, e.id)} />
                </Button>
                <Tooltip title="Ek belge satırını listeden kaldır">
                  <span>
                    <IconButton size="small" color="error" aria-label={`${e.ad} kaldır`} disabled={kilitli} onClick={() => ekBelgeSil(e)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Stack>
              {yuklenenleriGoster(e)}
            </Box>
          ))}
          {ekFormAcik ? (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
              <TextField size="small" fullWidth autoFocus disabled={kilitli} label="Belge adı" placeholder="ör. Kira sözleşmesi"
                value={ekAd} onChange={(e) => setEkAd(e.target.value)} inputProps={{ maxLength: 200 }}
                onKeyDown={(e) => { if (e.key === 'Enter' && ekAd.trim().length >= 2) ekBelgeKaydet(); }} />
              <Button variant="contained" disabled={kilitli || ekAd.trim().length < 2} onClick={ekBelgeKaydet}>Kaydet</Button>
              <Button disabled={kilitli} onClick={() => { setEkFormAcik(false); setEkAd(''); }}>Vazgeç</Button>
            </Stack>
          ) : (
            <Box>
              <Button size="small" startIcon={<AddIcon />} disabled={kilitli || (bilgi.ekBelgeler || []).length >= (bilgi.ekBelgeSiniri || 20)}
                onClick={() => setEkFormAcik(true)}>
                Ek belge ekle
              </Button>
            </Box>
          )}
        </Stack>
      </Paper>

      {yuklemeler.has('') && <Paper sx={{ p: 2, mb: 2 }}>{yuklenenleriGoster()}</Paper>}
      <Paper sx={{ p: 3 }}>
        <Stack spacing={2}>
          <TextField size="small" disabled={kilitli} label="Adınız (opsiyonel)" value={yukleyenAdi}
            onChange={(e) => setYukleyenAdi(e.target.value)} />
          <UploadProgress active={yukleniyor} {...(yukleme || {})} />
          {sonuc && <Alert severity="success">{sonuc}</Alert>}
          {hata && <Alert severity="error" onClose={() => setHata('')}>{hata}</Alert>}
          <Typography variant="caption" color="text.secondary">
            Her evrakın yanındaki düğmeden birden fazla dosya seçebilirsiniz. ZIP ve RAR arşivleri de yükleyebilirsiniz. Dosya başına en fazla {bilgi.maxUploadMB} MB.{' '}
            {bilgiNotu ? 'Evrak hakkında bilgi notu ekleyebilirsiniz.' : 'Yükleyemediğiniz evrak için neden belirtmeniz yanıt olarak kabul edilir.'}
          </Typography>
        </Stack>
      </Paper>

      {!gomulu && <><Divider sx={{ my: 3, opacity: 0 }} />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center' }}>
        GM Planlama Yatırım Danışmanlık
      </Typography></>}
      <DosyaOnizlemeDialog dosya={onizleme} onClose={() => setOnizleme(null)} />
    </Box>
  );
};

// Tek bir gönderilmiş mail: konu, (temizlenmiş) içerik ve linke konmuş ekleri
function MailIcerigi({ mail, konuGizle = false, onEkIndir }) {
  return (
    <Box>
      {!konuGizle && (
        <Typography variant="body1" sx={{ fontWeight: 600, mt: 1, overflowWrap: 'anywhere' }}>
          {mail.konu}
        </Typography>
      )}
      <Box sx={{ mt: 1.5, overflowWrap: 'anywhere', '& p': { my: 1 } }}
        dangerouslySetInnerHTML={{ __html: htmlTemizle(editoreHazirla(mail.govde)) }} />
      {(mail.ekler || []).length > 0 && (
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
          {mail.ekler.map((ek) => (
            <Button key={ek.id} size="small" variant="outlined" startIcon={<AttachFileIcon />}
              sx={{ overflowWrap: 'anywhere', textTransform: 'none' }} onClick={() => onEkIndir(ek)}>
              {ek.dosyaAdi}
            </Button>
          ))}
        </Stack>
      )}
    </Box>
  );
}

export default IslemEvrakPublicUpload;
