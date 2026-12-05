import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Grid, List, ListItemButton, ListItemText, Paper, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import LayoutWrapper from '../../components/Layout/LayoutWrapper';
import ZenginMetinEditoru from '../../components/common/ZenginMetinEditoru';
import EvrakListesiEditoru from '../../components/EvrakTalep/EvrakListesiEditoru';
import { useAuth } from '../../contexts/AuthContext';
import { htmlMetin } from '../../utils/mailHtml';
import svc from '../../services/evrakTalepService';
import eskiSvc from '../../services/islemEvrakService';
import { ornekDosyalari } from '../../utils/islemEvrakOrnekleri';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { hataMesaji } from '../../utils/hataMesaji';

const bos = (tur) => tur === 'metin' ? { ad: '', metin: '' } : { ad: '', istenenEvraklar: [] };
const listeyiOku = (r) => Array.isArray(r) ? r : r?.data || r?.rows || [];

export default function EvrakTalepSistemi() {
  const { user } = useAuth();
  const duzenlenebilir = ['admin', 'kullanici'].includes(user?.rol);
  const [tur, setTur] = useState('metin');
  const [kayitlar, setKayitlar] = useState([]);
  const [form, setForm] = useState(bos('metin'));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [ornekBusy, setOrnekBusy] = useState(false);
  const [hata, setHata] = useState('');
  const [mesaj, setMesaj] = useState('');
  const govdeRef = useRef('');
  const yukle = useCallback(async (signal) => {
    setLoading(true); setHata('');
    try {
      const veri = await (tur === 'metin' ? svc.metinler({ signal }) : svc.listeler({ signal }));
      if (!signal?.aborted) setKayitlar(listeyiOku(veri));
    } catch (error) { if (!signal?.aborted) setHata(error?.response?.data?.message || 'Kayıtlar yüklenemedi.'); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [tur]);
  useEffect(() => {
    const controller = new AbortController(); setForm(bos(tur)); govdeRef.current = ''; setMesaj('');
    yukle(controller.signal); return () => controller.abort();
  }, [tur, yukle]);

  const sec = (kayit) => { setForm({ ...kayit }); govdeRef.current = kayit.metin || ''; setHata(''); setMesaj(''); };
  const kilitli = loading || busy || ornekBusy;
  const kaydet = async () => {
    if (!duzenlenebilir || kilitli) return;
    setBusy(true); setHata(''); setMesaj('');
    try {
      const govde = tur === 'metin' ? { ...form, metin: govdeRef.current } : form;
      const kayit = await (tur === 'metin' ? svc.metinKaydet(govde) : svc.listeKaydet(govde));
      sec(kayit); await yukle(); setMesaj(tur === 'metin' ? 'Metin kaydedildi.' : 'Evrak listesi kaydedildi.');
    } catch (error) { setHata(error?.response?.data?.message || 'Kayıt kaydedilemedi.'); }
    finally { setBusy(false); }
  };
  const sil = async () => {
    if (!form._id || !duzenlenebilir || kilitli || !window.confirm(`“${form.ad}” kaldırılsın mı? Mevcut taleplerin içeriği korunur.`)) return;
    setBusy(true); setHata('');
    try {
      await (tur === 'metin' ? svc.metinSil(form._id) : svc.listeSil(form._id));
      setForm(bos(tur)); govdeRef.current = ''; await yukle(); setMesaj('Kayıt kaldırıldı.');
    } catch (error) { setHata(error?.response?.data?.message || 'Kayıt kaldırılamadı.'); }
    finally { setBusy(false); }
  };
  const ornekIndir = async (evrak, _i, _j, ornek) => {
    const onceki = kayitlar.find((k) => k._id === form._id);
    const i = (onceki?.istenenEvraklar || []).findIndex((e) => e._id === evrak._id);
    const anahtar = (o) => o.filePath || o.fileUrl || o.dosyaAdi;
    const j = i >= 0 ? ornekDosyalari(onceki.istenenEvraklar[i]).findIndex((o) => anahtar(o) === anahtar(ornek)) : -1;
    if (i < 0 || j < 0) { setHata('Örneği indirmek için önce değişiklikleri kaydedin.'); return; }
    try { dosyayiGoster(await eskiSvc.turOrnekIndir(form._id, { i, ornek: j }), ornek); }
    catch (error) { setHata(await hataMesaji(error, 'Örnek indirilemedi.')); }
  };
  const gecerli = form.ad?.trim() && (tur === 'metin' ? htmlMetin(form.metin).trim() : form.istenenEvraklar?.some((e) => e.ad?.trim()));

  return <LayoutWrapper><Box sx={{ p: { xs: 1.5, md: 3 } }}>
    <Typography component="h1" variant="h5" fontWeight={700}>Evrak Talep Sistemi</Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>
      Talep Takip içindeki evrak taleplerinde kullanılacak metinleri ve evrak listelerini hazırlayın.
    </Typography>
    <Tabs value={tur} onChange={(_, value) => !kilitli && setTur(value)} sx={{ mb: 2 }}>
      <Tab label="Metin Kutusu" value="metin" disabled={busy || ornekBusy} /><Tab label="Evrak Listeleri" value="liste" disabled={busy || ornekBusy} />
    </Tabs>
    {hata && <Alert severity="error" sx={{ mb: 2 }}>{hata}</Alert>}
    {mesaj && <Alert severity="success" sx={{ mb: 2 }}>{mesaj}</Alert>}
    <Grid container spacing={2}>
      <Grid item xs={12} md={3}><Paper variant="outlined" sx={{ p: 1 }}>
        {duzenlenebilir && <Button fullWidth disabled={kilitli} startIcon={<AddIcon />} onClick={() => sec(bos(tur))}>
          {tur === 'metin' ? 'Yeni Metin' : 'Yeni Evrak Listesi'}
        </Button>}
        {loading ? <CircularProgress size={24} sx={{ m: 2 }} /> : <List aria-label={tur === 'metin' ? 'Kayıtlı metinler' : 'Kayıtlı evrak listeleri'}>
          {kayitlar.map((k) => <ListItemButton key={k._id} selected={form._id === k._id} disabled={busy || ornekBusy} onClick={() => sec(k)}><ListItemText primary={k.ad} /></ListItemButton>)}
          {!kayitlar.length && <Typography variant="body2" color="text.secondary" sx={{ p: 1 }}>Henüz kayıt yok.</Typography>}
        </List>}
      </Paper></Grid>
      <Grid item xs={12} md={9}><Paper variant="outlined" sx={{ p: { xs: 1.5, md: 2 } }}>
        <TextField fullWidth label={tur === 'metin' ? 'Metin adı' : 'Evrak listesi adı'} value={form.ad || ''} required
          disabled={!duzenlenebilir || kilitli} inputProps={{ maxLength: 200 }} onChange={(e) => setForm((f) => ({ ...f, ad: e.target.value }))} />
        {tur === 'metin' ? <Box sx={{ mt: 2 }}><ZenginMetinEditoru etiket="Matbu metin" value={form.metin || ''}
          disabled={!duzenlenebilir || kilitli} onDuzenleme={(metin) => { govdeRef.current = metin; setForm((f) => ({ ...f, metin })); }}
          onChange={(metin) => { govdeRef.current = metin; setForm((f) => ({ ...f, metin })); }} /></Box>
          : <EvrakListesiEditoru value={form.istenenEvraklar || []} turAd={form.ad} disabled={!duzenlenebilir || loading || busy}
            onBusy={setOrnekBusy} onOrnekIndir={ornekIndir} onChange={(istenenEvraklar) => setForm((f) => ({ ...f, istenenEvraklar }))} />}
        {duzenlenebilir && <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button variant="contained" startIcon={<SaveIcon />} disabled={kilitli || !gecerli} onClick={kaydet}>Kaydet</Button>
          {form._id && <Button color="error" startIcon={<DeleteOutlineIcon />} disabled={kilitli} onClick={sil}>Kaldır</Button>}
        </Stack>}
      </Paper></Grid>
    </Grid>
  </Box></LayoutWrapper>;
}
