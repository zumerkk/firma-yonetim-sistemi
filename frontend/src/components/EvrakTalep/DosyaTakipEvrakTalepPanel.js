import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EVRAK_ACCEPT } from '../../utils/yuklemeTurleri';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Paper, Stack, TextField, Typography
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import { useAuth } from '../../contexts/AuthContext';
import ZenginMetinEditoru from '../common/ZenginMetinEditoru';
import DosyaOnizlemeDialog from '../common/DosyaOnizlemeDialog';
import EvrakListesiEditoru from './EvrakListesiEditoru';
import svc from '../../services/evrakTalepService';
import eskiSvc from '../../services/islemEvrakService';
import { editoreHazirla, htmlTemizle, htmlMetin } from '../../utils/mailHtml';
import { hataMesaji } from '../../utils/hataMesaji';
import { istenenEvrakDurumlari } from '../../utils/istenenEvrakDurumlari';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { ornekDosyalari } from '../../utils/islemEvrakOrnekleri';

const kimlik = (v) => String(v?._id || v || '');
const tarih = (d) => d ? new Date(d).toLocaleString('tr-TR') : 'Henüz açılmadı';
const liste = (v) => Array.isArray(v) ? v : v?.data || v?.rows || [];
const bos = () => ({ metin: '', istenenEvraklar: [], islemTuruId: '', varyantKod: '' });
const istenenVar = (talep) => (talep.istenenEvraklar || []).some((e) => e.zorunlu !== false);
const secimUyarisi = 'Müşteriye paylaşmak için en az bir evrakta Talepte iste seçin.';
const ekAnahtari = () => window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

export default function DosyaTakipEvrakTalepPanel({ dosyaTakipId, firma, onMesaj }) {
  const { user } = useAuth();
  const duzenlenebilir = ['admin', 'kullanici'].includes(user?.rol);
  const [veri, setVeri] = useState(null);
  const [metinler, setMetinler] = useState([]);
  const [listeler, setListeler] = useState([]);
  const [hata, setHata] = useState('');
  const [mesaj, setMesaj] = useState('');
  const [mesajSeviyesi, setMesajSeviyesi] = useState('success');
  const [busy, setBusy] = useState(false);
  const [ornekBusy, setOrnekBusy] = useState(false);
  const [pencere, setPencere] = useState(false);
  const [form, setForm] = useState(bos());
  const [ekAciklama, setEkAciklama] = useState('');
  const [ekDosyalar, setEkDosyalar] = useState([]);
  const [ekKuyrugu, setEkKuyrugu] = useState([]);
  const ekKuyruguRef = useRef([]);
  const [ekDuzenlemeleri, setEkDuzenlemeleri] = useState({});
  const [acik, setAcik] = useState(false);
  const [onizleme, setOnizleme] = useState(null);
  const [silinecek, setSilinecek] = useState(null);
  const [silmeAcik, setSilmeAcik] = useState(false);
  const kapsam = useRef(dosyaTakipId); kapsam.current = dosyaTakipId;
  const kapsamSurumu = useRef(0);
  const govde = useRef('');
  const mesajRef = useRef(onMesaj); mesajRef.current = onMesaj;
  const bildir = (metin, severity = 'success') => { setMesaj(metin); setMesajSeviyesi(severity); mesajRef.current?.(metin, severity); };
  const yukle = useCallback(async (signal) => {
    const sonuc = await svc.dosya(dosyaTakipId, { signal });
    if (!signal?.aborted && kapsam.current === dosyaTakipId) setVeri(sonuc);
    return sonuc;
  }, [dosyaTakipId]);
  useEffect(() => {
    kapsamSurumu.current += 1;
    const controller = new AbortController(); setVeri(null); setHata(''); setMesaj(''); setPencere(false); setAcik(false); setBusy(false); setOnizleme(null); setSilinecek(null); setSilmeAcik(false); ekKuyruguRef.current = []; setEkKuyrugu([]); setEkDosyalar([]); setEkAciklama('');
    Promise.all([yukle(controller.signal), svc.metinler({ signal: controller.signal }), svc.listeler({ signal: controller.signal })])
      .then(([, m, l]) => { if (!controller.signal.aborted) { setMetinler(liste(m)); setListeler(liste(l)); } })
      .catch((error) => { if (!controller.signal.aborted) setHata(error?.response?.data?.message || 'Evrak talepleri yüklenemedi.'); });
    return () => controller.abort();
  }, [dosyaTakipId, yukle]);

  const islem = async (fn) => {
    if (busy) return;
    const dosyaId = dosyaTakipId; const surum = kapsamSurumu.current;
    const aktifMi = () => kapsam.current === dosyaId && kapsamSurumu.current === surum;
    setBusy(true); setHata(''); setMesaj('');
    try { await fn(aktifMi); }
    catch (error) { if (aktifMi()) { const mesaj = await hataMesaji(error, 'İşlem tamamlanamadı.'); if (aktifMi()) setHata(mesaj); } }
    finally { if (aktifMi()) setBusy(false); }
  };
  const duzenle = (talep) => {
    const yeni = talep ? { ...talep, islemTuruId: kimlik(talep.islemTuru), metin: talep.metin || '', istenenEvraklar: talep.istenenEvraklar || [] } : bos();
    setForm(yeni); govde.current = yeni.metin; setEkAciklama(''); setEkDosyalar([]); ekKuyruguRef.current = []; setEkKuyrugu([]); setEkDuzenlemeleri({}); setPencere(true); setHata(''); setMesaj('');
  };
  const kuyruguAyarla = (kuyruk) => { ekKuyruguRef.current = kuyruk; setEkKuyrugu(kuyruk); };
  const secimiSirayaAl = () => {
    if (!ekDosyalar.length) return;
    const gruplar = [];
    for (let i = 0; i < ekDosyalar.length; i += 6) gruplar.push({ anahtar: ekAnahtari(), dosyalar: ekDosyalar.slice(i, i + 6), aciklama: ekAciklama.trim() });
    kuyruguAyarla([...ekKuyruguRef.current, ...gruplar]); setEkDosyalar([]); setEkAciklama('');
  };
  const bekleyenEkleriYukle = async (talepId, aktifMi) => {
    let sonKayit = null;
    while (ekKuyruguRef.current.length && aktifMi()) {
      const grup = ekKuyruguRef.current[0];
      const fd = new FormData(); grup.dosyalar.forEach((f) => fd.append('dosyalar', f));
      fd.append('aciklama', grup.aciklama); fd.append('yuklemeAnahtari', grup.anahtar);
      const kayit = await svc.ekYukle(talepId, fd); sonKayit = kayit;
      if (!aktifMi()) return null;
      setForm((f) => ({ ...f, ekler: kayit.ekler || [], yayinda: kayit.yayinda }));
      kuyruguAyarla(ekKuyruguRef.current.filter((g) => g.anahtar !== grup.anahtar));
    }
    return sonKayit;
  };
  const kaydet = (yayinla) => islem(async (aktifMi) => {
    secimiSirayaAl();
    const body = { metin: govde.current, istenenEvraklar: form.istenenEvraklar, islemTuruId: form.islemTuruId, varyantKod: form.varyantKod || '' };
    let kayit = form._id ? await svc.talepKaydet(form._id, body) : await svc.talepOlustur(dosyaTakipId, body);
    if (!aktifMi()) return;
    govde.current = kayit.metin ?? body.metin;
    setForm((f) => ({ ...f, ...kayit, islemTuruId: kimlik(kayit.islemTuru) || f.islemTuruId }));
    await yukle();
    if (!aktifMi()) return;
    const ekliKayit = await bekleyenEkleriYukle(kayit._id, aktifMi);
    if (!aktifMi()) return;
    if (ekliKayit) { kayit = ekliKayit; await yukle(); }
    if (yayinla) {
      try { kayit = await svc.talepYayinla(kayit._id); }
      catch (error) {
        const detay = await hataMesaji(error, 'Paylaşım tamamlanamadı.');
        if (aktifMi()) setHata(`Talep taslak olarak kaydedildi ve müşteri bağlantısında görünmüyor. Yeniden paylaşın. ${detay}`);
        return;
      }
    }
    if (!aktifMi()) return;
    setForm((f) => ({ ...f, ...kayit, islemTuruId: kimlik(kayit.islemTuru) || f.islemTuruId }));
    if (yayinla) await yukle();
    bildir(yayinla ? 'Talep müşteri bağlantısında paylaşıldı.' : 'Talep taslağı kaydedildi. Müşteriye görünmesi için paylaşın.', yayinla ? 'success' : 'warning');
    if (yayinla) setPencere(false);
  });
  const talepSil = (talep) => {
    if (duzenlenebilir && !busy) {
      const kayitli = veri?.talepler?.find((t) => t._id === talep._id);
      setSilinecek({ ...talep, talepNo: talep.talepNo || kayitli?.talepNo });
      setSilmeAcik(true); setHata('');
    }
  };
  const kaldirmayiOnayla = () => silmeAcik && silinecek && islem(async (aktifMi) => {
    const talepId = silinecek._id;
    await svc.talepSil(talepId);
    if (!aktifMi()) return;
    setVeri((v) => v ? { ...v, talepler: (v.talepler || []).filter((t) => t._id !== talepId) } : v);
    if (form._id === talepId) { setPencere(false); setForm(bos()); govde.current = ''; }
    setAcik((v) => v === talepId ? false : v); setOnizleme(null); setSilmeAcik(false);
    await yukle();
    if (aktifMi()) bildir('Talep kaldırıldı. Müşteri bağlantısında artık görünmez.');
  });
  const talepPaylas = (talep) => istenenVar(talep) && islem(async (aktifMi) => {
    await svc.talepYayinla(talep._id);
    if (!aktifMi()) return;
    await yukle();
    if (aktifMi()) bildir(`Talep ${talep.talepNo} müşteri bağlantısında paylaşıldı.`);
  });
  const pasifDegistir = (talep) => islem(async (aktifMi) => {
    await svc.talepPasif(talep._id, !talep.pasif);
    if (!aktifMi()) return;
    setAcik((id) => id === talep._id ? false : id); setOnizleme(null);
    if (form._id === talep._id) setPencere(false);
    await yukle();
    if (aktifMi()) bildir(talep.pasif ? 'Talep aktifleştirildi.' : 'Talep pasife alındı. İçerik okunabilir ve dosyalar indirilebilir.');
  });
  const linkKopyala = () => islem(async (aktifMi) => {
    const guncel = await yukle();
    if (!aktifMi()) return;
    const paylasilanlar = (guncel.talepler || []).filter((t) => t.yayinda);
    if (!paylasilanlar.length) {
      const taslaklar = guncel.talepler || [];
      if (taslaklar.length) setAcik(taslaklar[0]._id);
      bildir(taslaklar.length
        ? duzenlenebilir
          ? 'Henüz paylaşılmış talep yok; bağlantı kopyalanmadı. İlgili taslağı inceleyin. Düzenle ile en az bir evrakta Talepte iste seçili olduğundan emin olun, ardından o talebin Müşteriye Paylaş düğmesini kullanın.'
          : 'Henüz paylaşılmış talep yok; bağlantı kopyalanmadı. Yetkili personelin ilgili taslağı müşteriye paylaşması gerekiyor.'
        : 'Henüz paylaşılmış talep yok; bağlantı kopyalanmadı. Önce yeni bir evrak talebi oluşturup müşteriye paylaşın.', 'warning');
      return;
    }
    const link = guncel.link?.aktif && guncel.link.url ? guncel.link : duzenlenebilir ? await svc.link(dosyaTakipId) : null;
    if (!aktifMi()) return;
    if (!link?.url) throw new Error('Müşteri bağlantısı henüz oluşturulmamış.');
    await navigator.clipboard.writeText(link.url); await yukle(); bildir('Müşteri bağlantısı kopyalandı.');
  });
  const ekiYukle = () => {
    secimiSirayaAl();
    if (!form._id) { bildir('Ekler sıraya alındı. Talebi kaydettiğinizde yüklenecek.', 'info'); return; }
    islem(async (aktifMi) => {
      await bekleyenEkleriYukle(form._id, aktifMi);
      if (!aktifMi()) return;
      await yukle(); bildir('Ekler yüklendi. Müşteriye görünmesi için talebi yeniden paylaşın.', 'warning');
    });
  };
  const ekIslemi = (fn) => islem(async (aktifMi) => {
    const kayit = await fn();
    if (aktifMi()) {
      setForm((f) => ({ ...f, ekler: kayit.ekler || [], yayinda: kayit.yayinda })); await yukle();
      if (aktifMi()) bildir('Ek değişikliği kaydedildi. Talep taslak durumunda; müşteriye görünmesi için yeniden paylaşın.', 'warning');
    }
  });
  const dosyaIndir = (talep, dosya, ek, onizle) => {
    if (onizle) {
      setOnizleme({
        ad: dosya.orijinalAd || dosya.dosyaAdi || 'Evrak', mimeType: dosya.mimeType,
        yukle: (signal) => ek ? svc.ekIndir(talep._id, kimlik(dosya), { signal }) : eskiSvc.dosyaIndir(talep._id, dosya._id, signal)
      });
      return;
    }
    islem(async () => {
      const response = ek ? await svc.ekIndir(talep._id, kimlik(dosya)) : await eskiSvc.dosyaIndir(talep._id, dosya._id);
      dosyayiGoster(response, dosya);
    });
  };
  const ornekOnizle = (talepId, evrakId, ornek, sira) => setOnizleme({
    ad: ornek.dosyaAdi || 'Örnek dosya', mimeType: ornek.mimeType,
    yukle: (signal) => eskiSvc.dosyaIndir(talepId, evrakId, signal, sira)
  });
  const ornekIndir = (evrak, _i, j, ornek) => {
    if (!form._id || !evrak._id) { setHata('Örneği indirmek için önce taslağı kaydedin.'); return; }
    const kayitli = veri?.talepler?.find((t) => t._id === form._id)?.istenenEvraklar?.find((e) => e._id === evrak._id);
    const anahtar = (o) => o.filePath || o.fileUrl || o.dosyaAdi;
    const sira = ornekDosyalari(kayitli).findIndex((o) => anahtar(o) === anahtar(ornek));
    if (sira < 0) { setHata('Örneği indirmek için önce değişiklikleri kaydedin.'); return; }
    ornekOnizle(form._id, evrak._id, ornek, sira);
  };
  const kilitli = busy || ornekBusy;
  const paylasilanSayisi = (veri?.talepler || []).filter((t) => t.yayinda).length;
  const taslakSayisi = (veri?.talepler || []).length - paylasilanSayisi;
  const seciliGrup = listeler.find((l) => l._id === form.islemTuruId);
  const gecerli = !!(form.islemTuruId || form._id) && !!htmlMetin(form.metin).trim()
    && (!seciliGrup?.varyantlar?.length || !!form.varyantKod)
    && form.istenenEvraklar.length > 0 && form.istenenEvraklar.every((e) => e.ad?.trim());

  return <Box component="section" aria-label="Evrak Talep" sx={{ p: { xs: 1, md: 2 } }}>
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
      <Typography component="h2" variant="h6" fontWeight={700} sx={{ flex: 1 }}>Evrak Talep</Typography>
      <Button disabled={kilitli} onClick={() => islem(async () => { await yukle(); })}>Yenile</Button>
      {(duzenlenebilir || veri?.link?.aktif) && <Button disabled={kilitli || !veri} startIcon={<ContentCopyIcon />} onClick={linkKopyala}>Müşteri Linkini Kopyala</Button>}
      {duzenlenebilir && <Button variant="contained" startIcon={<AddIcon />} disabled={kilitli || !veri} onClick={() => duzenle()}>Yeni Evrak Talebi</Button>}
    </Stack>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Bu dosyanın yalnız paylaşılan evrak talepleri aynı müşteri bağlantısında gösterilir.</Typography>
    {veri && <Typography variant="body2" fontWeight={600} sx={{ mb: 2 }}>Paylaşılan: {paylasilanSayisi} · Taslak: {taslakSayisi}</Typography>}
    {taslakSayisi > 0 && <Alert severity="warning" sx={{ mb: 2 }}>{taslakSayisi} taslak müşteri bağlantısında görünmüyor. {duzenlenebilir ? 'İlgili talebi açıp inceleyin ve Müşteriye Paylaş düğmesini kullanın.' : 'Yetkili personelin ilgili taslağı müşteriye paylaşması gerekiyor.'}</Alert>}
    {veri?.link?.aktif && veri.link.url && <TextField size="small" fullWidth label="Müşteri bağlantısı" value={veri.link.url} InputProps={{ readOnly: true }} sx={{ mb: 2 }} />}
    {hata && <Alert severity="error" sx={{ mb: 2 }}>{hata}</Alert>}
    {mesaj && <Alert severity={mesajSeviyesi} sx={{ mb: 2 }}>{mesaj}</Alert>}
    {!veri && !hata && <CircularProgress size={24} />}
    {veri && !veri.talepler?.length && <Typography color="text.secondary">Henüz evrak talebi oluşturulmadı.</Typography>}
    {(veri?.talepler || []).map((talep) => {
      const erisim = talep.erisim || {};
      const dosyalar = talep.yuklenenEvraklar || [];
      const evrakDurumlari = istenenEvrakDurumlari(talep.istenenEvraklar, dosyalar);
      const notSayisi = evrakDurumlari.filter((e) => e.nedenBildirildi).length;
      const eksikler = evrakDurumlari.filter((e) => !e.dosyaGeldi);
      const tamamlanma = talep.tamamlanma || { gelen: evrakDurumlari.filter((e) => e.dosyaGeldi).length, istenen: evrakDurumlari.length };
      return <Stack key={talep._id} direction="row" alignItems="flex-start" spacing={1}>
        <Accordion sx={{ flex: 1, minWidth: 0 }} expanded={acik === talep._id}
          onChange={(_, expanded) => !kilitli && setAcik(expanded ? talep._id : false)} disableGutters>
        <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={talep.pasif ? { bgcolor: '#979797', color: '#111827' } : undefined}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography fontWeight={700}>Talep No: {talep.talepNo}</Typography><Typography variant="body2">{tarih(talep.talepTarihi || talep.createdAt)}</Typography>
            <Chip size="small" color={talep.yayinda ? 'success' : 'default'} label={talep.yayinda ? 'Paylaşıldı' : 'Taslak'} />
            {talep.pasif && <Chip size="small" label="Pasif" />}
            {!talep.pasif && <Chip size="small" variant="outlined" label={`${tamamlanma.gelen}/${tamamlanma.istenen} evrak`} aria-label={`Talep ${talep.talepNo}: ${tamamlanma.gelen}/${tamamlanma.istenen} evrak yüklendi`} />}
            {notSayisi > 0 && <Chip size="small" color="info" label={`${notSayisi} bilgi notu`} />}
            {talep.gonderildi === true && <Chip size="small" color="error" label="TAMAMLANDI" sx={{ fontWeight: 700 }} />}
            {!talep.pasif && <Typography variant="caption" color="text.secondary">{erisim.sonTarih ? `Son açılış: ${tarih(erisim.sonTarih)}` : 'Müşteri henüz açmadı'}</Typography>}
          </Stack>
        </AccordionSummary>
        <AccordionDetails>
          {talep.pasif && <Alert severity="info" sx={{ mb: 2 }}>Bu talep pasif. İçeriği okuyabilir ve dosyaları indirebilirsiniz.</Alert>}
          {talep.gonderildi === true && <Alert severity="success" sx={{ mb: 2 }}>Müşteri evrakları gönderdi{talep.gonderimTarihi ? `: ${tarih(talep.gonderimTarihi)}` : '.'}</Alert>}
          <Typography variant="body2" sx={{ mb: 2 }}>İlk açılış: {tarih(erisim.ilkTarih)} · Son açılış: {tarih(erisim.sonTarih)} · Açılma sayısı: {erisim.sayac || 0}{erisim.sonIp ? ` · Son IP: ${erisim.sonIp}` : ''}</Typography>
          <Box sx={{ overflowWrap: 'anywhere', mb: 2 }} dangerouslySetInnerHTML={{ __html: htmlTemizle(editoreHazirla(talep.metin || '')) }} />
          {!talep.pasif && !talep.yayinda && !istenenVar(talep) && <Alert severity="warning" sx={{ mb: 2 }}>{secimUyarisi}{duzenlenebilir && ' Düzenle düğmesinden evrakları seçebilirsiniz.'}</Alert>}
          {duzenlenebilir && !talep.pasif && <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
            {!talep.yayinda && <Button variant="contained" disabled={kilitli || !istenenVar(talep)} onClick={() => talepPaylas(talep)}>Müşteriye Paylaş</Button>}
            <Button disabled={kilitli} startIcon={<EditIcon />} onClick={() => duzenle(talep)}>Düzenle</Button>
            <Button disabled={kilitli} color="error" startIcon={<DeleteOutlineIcon />} onClick={() => talepSil(talep)}>Talebi Kaldır</Button>
          </Stack>}
          <Typography variant="subtitle2" fontWeight={700}>İstenen Evraklar</Typography>
          {evrakDurumlari.map(({ evrak: e, nedenBildirildi }, i) => <Box key={kimlik(e) || i} sx={{ py: 1, borderBottom: '1px solid #e2e8f0' }}>
            <Typography variant="body2" fontWeight={600}>{i + 1}. {e.ad}</Typography>
            {e.aciklama && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{e.aciklama}</Typography>}
            {(nedenBildirildi || (talep.pasif && e.yuklenememeNedeni?.trim())) && (
              <Box role="note" aria-label={`${e.ad} için müşteri bilgi notu`}
                sx={{ mt: 0.75, px: 1.5, py: 1, bgcolor: '#f0f7ff', borderLeft: '3px solid', borderColor: 'info.main', overflowWrap: 'anywhere' }}>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="baseline">
                  <Typography variant="caption" color="info.dark" fontWeight={700}>
                    {nedenBildirildi ? 'Müşteri bilgi notu' : 'Önceki bilgi notu'}
                  </Typography>
                  {e.nedenBildirimTarihi && <Typography variant="caption" color="text.secondary">{tarih(e.nedenBildirimTarihi)}</Typography>}
                </Stack>
                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{e.yuklenememeNedeni}</Typography>
              </Box>
            )}
            {talep.pasif && e.tekrarIstemeNotu && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>Tekrar isteme notu: {e.tekrarIstemeNotu}</Typography>}
            {ornekDosyalari(e).map((o, j) => <Button key={`${o.dosyaAdi}-${j}`} size="small" disabled={kilitli}
              onClick={() => ornekOnizle(talep._id, e._id, o, j)}>{o.dosyaAdi}</Button>)}
          </Box>)}
          <Typography variant="subtitle2" fontWeight={700}>Ekler</Typography>
          {(talep.ekler || []).map((e) => <Stack key={kimlik(e)} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ py: 0.5 }}>
            <Typography variant="body2">{e.dosyaAdi}</Typography><Typography variant="body2" color="text.secondary">{e.aciklama}</Typography>
            <Button size="small" disabled={kilitli} onClick={() => dosyaIndir(talep, e, true, true)}>Önizle</Button><Button size="small" disabled={kilitli} onClick={() => dosyaIndir(talep, e, true, false)}>İndir</Button>
          </Stack>)}
          <Typography variant="subtitle2" fontWeight={700} sx={{ mt: 2 }}>Firmadan Gelen Evraklar ({dosyalar.length})</Typography>
          {dosyalar.map((d) => <Stack key={d._id} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ py: 0.5 }}>
            <Typography variant="body2">{d.istenenEvrakAdi} — {d.orijinalAd || d.dosyaAdi}</Typography>
            <Typography variant="caption" color="text.secondary">{tarih(d.yuklemeTarihi)}</Typography>
            <Button size="small" disabled={kilitli} onClick={() => dosyaIndir(talep, d, false, true)}>Önizle</Button><Button size="small" disabled={kilitli} onClick={() => dosyaIndir(talep, d, false, false)}>İndir</Button>
          </Stack>)}
          {!talep.pasif && eksikler.length > 0 && <Box sx={{ mt: 1 }}>{eksikler.map(({ evrak, nedenBildirildi }) => <Stack key={kimlik(evrak)} direction="row" spacing={1} sx={{ py: 0.5 }}>
            <Typography variant="body2">{evrak.ad}</Typography><Chip size="small" variant="outlined" label={nedenBildirildi ? 'Bilgi notu eklendi' : 'Boş'} />
          </Stack>)}</Box>}
        </AccordionDetails>
        </Accordion>
        {duzenlenebilir && <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" sx={{ mt: 1, flexShrink: 0 }}>
          <Button size="small" disabled={kilitli} aria-label={`Talep ${talep.talepNo} ${talep.pasif ? 'aktifleştir' : 'pasife al'}`} onClick={() => pasifDegistir(talep)}>{talep.pasif ? 'Aktifleştir' : 'Pasif'}</Button>
          <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} disabled={kilitli}
            aria-label={`Talep ${talep.talepNo} talebini kaldır`} onClick={() => talepSil(talep)}>Kaldır</Button>
        </Stack>}
      </Stack>;
    })}

    {duzenlenebilir && veri?.link?.aktif && <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
      <Button size="small" disabled={kilitli} onClick={() => {
        if (window.confirm('Önceki müşteri bağlantısı kapatılıp yeni bağlantı oluşturulsun mu?')) islem(async () => { await svc.link(dosyaTakipId, { yenile: true }); await yukle(); bildir('Müşteri bağlantısı yenilendi.'); });
      }}>Bağlantıyı Yenile</Button>
      <Button size="small" color="error" disabled={kilitli} onClick={() => {
        if (window.confirm('Müşteri bağlantısı kapatılsın mı?')) islem(async () => { await svc.linkKapat(dosyaTakipId); await yukle(); bildir('Müşteri bağlantısı kapatıldı.'); });
      }}>Bağlantıyı Kapat</Button>
    </Stack>}

    <Dialog open={pencere} onClose={() => !kilitli && setPencere(false)} fullWidth maxWidth="lg">
      <DialogTitle>{form._id ? `Talep ${form.talepNo || ''} Düzenle` : 'Yeni Evrak Talebi'}</DialogTitle>
      <DialogContent dividers>
        {form._id && <Alert severity={form.yayinda ? 'info' : 'warning'} sx={{ mb: 2 }}>{form.yayinda
          ? 'Bu talep paylaşılmış durumda. Taslak kaydetmek veya ekleri değiştirmek talebi müşteri bağlantısından gizler; ardından yeniden paylaşın.'
          : 'Bu talep taslak durumunda ve müşteri bağlantısında görünmüyor. Değişiklikleri tamamlayıp Kaydet ve Müşteriye Paylaş düğmesini kullanın.'}</Alert>}
        {!istenenVar(form) && <Alert severity="warning" sx={{ mb: 2 }}>{secimUyarisi}</Alert>}
        {hata && <Alert severity="error" sx={{ mb: 2 }}>{hata}</Alert>}
        {mesaj && <Alert severity={mesajSeviyesi} sx={{ mb: 2 }}>{mesaj}</Alert>}
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <TextField select fullWidth label="Metin Seçimi" value="" disabled={kilitli} onChange={(e) => {
            const metin = metinler.find((m) => m._id === e.target.value)?.metin || '';
            if (!govde.current || window.confirm('Seçilen metin mevcut içeriğin yerine uygulansın mı?')) { govde.current = metin; setForm((f) => ({ ...f, metin })); }
          }}><MenuItem value=""><em>Matbu metin seçin</em></MenuItem>{metinler.map((m) => <MenuItem key={m._id} value={m._id}>{m.ad}</MenuItem>)}</TextField>
          <TextField select fullWidth label="Evrak Listesi Seçimi" value={listeler.some((l) => l._id === form.islemTuruId) ? form.islemTuruId : ''} disabled={kilitli} onChange={(e) => {
            const grup = listeler.find((l) => l._id === e.target.value);
            if (!grup) return;
            if (!form.istenenEvraklar.length || window.confirm('Seçilen evrak listesi mevcut satırların yerine uygulansın mı?')) setForm((f) => ({ ...f, islemTuruId: grup._id, varyantKod: '', istenenEvraklar: (grup.istenenEvraklar || []).map(({ _id, ...satir }) => ({ ...satir })) }));
          }}><MenuItem value=""><em>Bir evrak listesi seçin</em></MenuItem>{listeler.map((l) => <MenuItem key={l._id} value={l._id}>{l.ad}</MenuItem>)}</TextField>
        </Stack>
        {seciliGrup?.varyantlar?.length > 0 && <TextField select fullWidth label="Liste Türü" sx={{ mt: 2 }} value={form.varyantKod || ''} disabled={kilitli} onChange={(event) => {
          const varyant = seciliGrup.varyantlar.find((v) => v.kod === event.target.value);
          if (varyant && (!form.istenenEvraklar.length || window.confirm('Seçilen türün evrakları mevcut satırların yerine uygulansın mı?'))) setForm((f) => ({ ...f, varyantKod: varyant.kod, istenenEvraklar: (varyant.istenenEvraklar || []).map(({ _id, ...satir }) => ({ ...satir })) }));
        }}><MenuItem value=""><em>Liste türünü seçin</em></MenuItem>{seciliGrup.varyantlar.map((v) => <MenuItem key={v.kod} value={v.kod}>{v.ad}</MenuItem>)}</TextField>}
        <Box sx={{ mt: 2 }}><ZenginMetinEditoru etiket="Talep metni" value={form.metin} disabled={kilitli}
          onDuzenleme={(metin) => { govde.current = metin; setForm((f) => ({ ...f, metin })); }} onChange={(metin) => { govde.current = metin; setForm((f) => ({ ...f, metin })); }} /></Box>
        <EvrakListesiEditoru value={form.istenenEvraklar} disabled={busy} turAd={firma?.tamUnvan || veri?.dosyaTakip?.firmaAdi || ''}
          onBusy={setOrnekBusy} onOrnekIndir={ornekIndir} onChange={(istenenEvraklar) => setForm((f) => ({ ...f, istenenEvraklar }))} />
        <Paper variant="outlined" sx={{ mt: 2, p: 1.5 }}>
          <Typography variant="subtitle2" fontWeight={700}>Ekler</Typography>
          {!form._id && <Typography variant="body2" color="text.secondary" sx={{ my: 1 }}>Ekleri şimdi seçebilirsiniz. Talebi kaydettiğinizde dosyalar da yüklenecek.</Typography>}
          {(form.ekler || []).map((e) => <Stack key={kimlik(e)} direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap" sx={{ my: 1 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '7cm', maxWidth: '100%' }}>
              <Button size="small" disabled={kilitli} title={e.dosyaAdi} onClick={() => dosyaIndir(form, e, true, true)} sx={{ width: '2cm', minWidth: 0 }}><Typography variant="caption" noWrap>{e.dosyaAdi}</Typography></Button>
              <TextField size="small" label="Açıklama" value={ekDuzenlemeleri[kimlik(e)] ?? e.aciklama ?? ''} disabled={kilitli}
                sx={{ flex: 1, minWidth: 0 }} inputProps={{ maxLength: 500, 'aria-label': `${e.dosyaAdi} açıklaması` }} onChange={(event) => setEkDuzenlemeleri((o) => ({ ...o, [kimlik(e)]: event.target.value }))} />
            </Stack>
            <Button size="small" disabled={kilitli} onClick={() => ekIslemi(() => svc.ekKaydet(form._id, kimlik(e), ekDuzenlemeleri[kimlik(e)] ?? e.aciklama ?? ''))}>Kaydet</Button>
            <IconButton size="small" color="error" aria-label={`${e.dosyaAdi} ekini kaldır`} disabled={kilitli} onClick={() => ekIslemi(() => svc.ekSil(form._id, kimlik(e)))}><DeleteOutlineIcon /></IconButton>
          </Stack>)}
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
            <Stack direction="row" spacing={1} sx={{ width: '7cm', maxWidth: '100%' }}>
              <Button component="label" variant="outlined" startIcon={<AttachFileIcon />} disabled={kilitli} sx={{ width: '2cm', minWidth: 0, fontSize: 11 }}>
                Dosya Ekle
                <input hidden type="file" accept={EVRAK_ACCEPT} multiple aria-label="Talep eki seç" disabled={kilitli} onChange={(event) => { const secilenler = Array.from(event.target.files || []); setEkDosyalar((onceki) => [...onceki, ...secilenler]); event.target.value = ''; }} />
              </Button>
              <TextField size="small" label="Ek açıklaması" value={ekAciklama} disabled={kilitli} sx={{ flex: 1, minWidth: 0 }} inputProps={{ maxLength: 500 }} onChange={(e) => setEkAciklama(e.target.value)} />
            </Stack>
            <Button disabled={kilitli || (!ekDosyalar.length && (!form._id || !ekKuyrugu.length))} startIcon={<AddIcon />} onClick={ekiYukle}>{form._id ? 'Eki Yükle' : 'Eki Sıraya Al'}</Button>
          </Stack>
          {ekDosyalar.length > 0 && <Typography variant="caption">{ekDosyalar.map((f) => f.name).join(', ')}</Typography>}
          {ekKuyrugu.length > 0 && <Box sx={{ mt: 1 }}>
            <Typography variant="subtitle2">Yüklenmeyi Bekleyen Ekler</Typography>
            {ekKuyrugu.map((grup) => <Stack key={grup.anahtar} direction="row" spacing={1} alignItems="center">
              <Box sx={{ flex: 1, minWidth: 0 }}><Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{grup.dosyalar.map((f) => f.name).join(', ')}</Typography><Typography variant="caption">{grup.aciklama}</Typography></Box>
              <IconButton size="small" disabled={kilitli} aria-label={`${grup.dosyalar.map((f) => f.name).join(', ')} yükleme sırasından kaldır`} onClick={() => kuyruguAyarla(ekKuyruguRef.current.filter((g) => g.anahtar !== grup.anahtar))}><DeleteOutlineIcon /></IconButton>
            </Stack>)}
          </Box>}
        </Paper>
      </DialogContent>
      <DialogActions>
        {form._id && <Button color="error" disabled={kilitli} startIcon={<DeleteOutlineIcon />} onClick={() => talepSil(form)} sx={{ mr: 'auto' }}>Talebi Kaldır</Button>}
        <Button disabled={kilitli} onClick={() => setPencere(false)}>Kapat</Button>
        <Button disabled={kilitli || !gecerli} onClick={() => kaydet(false)}>Taslak Kaydet</Button>
        <Button variant="contained" disabled={kilitli || !gecerli || !istenenVar(form)} onClick={() => kaydet(true)}>Kaydet ve Müşteriye Paylaş</Button>
      </DialogActions>
    </Dialog>
    <Dialog open={silmeAcik} onClose={() => !kilitli && setSilmeAcik(false)} fullWidth maxWidth="xs" aria-labelledby="evrak-talebi-kaldir-baslik">
      <DialogTitle id="evrak-talebi-kaldir-baslik">Evrak Talebini Kaldır</DialogTitle>
      <DialogContent>
        <Typography>Talep {silinecek?.talepNo} personel listesinden ve müşteri bağlantısından kaldırılacak. Yüklenmiş dosyalar kayıtlarda korunur.</Typography>
        {hata && <Alert severity="error" sx={{ mt: 2 }}>{hata}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button disabled={kilitli} onClick={() => setSilmeAcik(false)}>Vazgeç</Button>
        <Button color="error" variant="contained" disabled={kilitli} onClick={kaldirmayiOnayla}>Talebi Kaldır</Button>
      </DialogActions>
    </Dialog>
    <DosyaOnizlemeDialog dosya={onizleme} onClose={() => setOnizleme(null)} />
  </Box>;
}
