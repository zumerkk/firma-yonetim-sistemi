import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Grid, IconButton, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DownloadIcon from '@mui/icons-material/Download';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import TutarAlani from '../../components/common/TutarAlani';
import svc from '../../services/tesvikMakineService';
import { hataMesaji } from '../../utils/hataMesaji';
import { ARSIV_ACCEPT, uzantiUygun } from '../../utils/yuklemeTurleri';
import { formatMoney, saveBlobResponse } from './helpers';
import useMusteriGirenAdi from '../../hooks/useMusteriGirenAdi';

const PLAN_UZANTILARI = '.pdf,.xlsx,.xls,' + ARSIV_ACCEPT;
const BOS_FORM = { krediTuru: 'kredi', bankaAdi: '', kullanimTarihi: '', kullanimMiktariTl: 0, dovizCinsi: '', dovizTutari: null, krediKaynagi: 'ic' };
const TUR_ADLARI = { kredi: 'Kredi', finansalKiralama: 'Finansal Kiralama' };
const KAYNAK_ADLARI = { ic: 'İç Kredi', dis: 'Dış Kredi' };
const YAYGIN_DOVIZLER = ['USD', 'EUR', 'GBP', 'CHF', 'JPY', 'CNY', 'AED', 'SAR'].map((kod) => ({ kod }));
const yeniIstekId = () => window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const tarihMetni = (tarih) => tarih ? String(tarih).slice(0, 10).split('-').reverse().join('.') : '–';
const dosyaKimligi = (dosya) => `${dosya.name}:${dosya.size}:${dosya.lastModified}`;
const tutarGecerli = (tutar) => Number.isFinite(tutar) && tutar > 0
  && /^\d{1,13}(?:\.\d{1,2})?$/.test(String(tutar));
const kayitTutarlari = (kayit) => {
  const kod = String(kayit.dovizCinsi || '').toUpperCase();
  const eskiTlKaydi = ['TRY', 'TL', 'TRL'].includes(kod);
  const dovizCinsi = kod && !eskiTlKaydi ? kod : '';
  const yeniAlanlarVar = Object.hasOwn(kayit, 'kullanimMiktariTl');
  return {
    kullanimMiktariTl: yeniAlanlarVar ? kayit.kullanimMiktariTl : (eskiTlKaydi ? kayit.kullanimMiktari : null),
    dovizCinsi,
    dovizTutari: dovizCinsi ? (Object.hasOwn(kayit, 'dovizTutari') ? kayit.dovizTutari : (!yeniAlanlarVar ? kayit.kullanimMiktari : null)) : null
  };
};
const kayitFormu = (kayit) => kayit ? {
  ...Object.fromEntries(Object.keys(BOS_FORM).map((alan) => [alan,
    alan === 'kullanimTarihi' ? String(kayit[alan] || '').slice(0, 10) : kayit[alan]
  ])), ...kayitTutarlari(kayit)
} : { ...BOS_FORM };
const formGovdesi = (form) => ({
  ...form, bankaAdi: form.bankaAdi.trim(), dovizCinsi: form.dovizCinsi || null,
  dovizTutari: form.dovizCinsi ? form.dovizTutari : null
});

export default function FinansmanTakip({ tesvikModel, tesvikId, musteriToken, duzenlenebilir, yenileme }) {
  const [veri, setVeri] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState('');
  const [listeHatasi, setListeHatasi] = useState(false);
  const [yeniden, setYeniden] = useState(0);
  const [pencere, setPencere] = useState(null);
  const [form, setForm] = useState({ ...BOS_FORM });
  const [dosyalar, setDosyalar] = useState([]);
  const [pencereHatasi, setPencereHatasi] = useState('');
  const [islem, setIslem] = useState('');
  const [giren, setGiren, gireniKaydet] = useMusteriGirenAdi(musteriToken);
  const istekId = useRef(null);
  const devamEden = useRef(null);
  const listeIstegi = useRef(null);
  const kayitlar = veri?.kalemler || [];
  const secili = kayitlar.find((kayit) => kayit._id === pencere?.id);
  const eklenebilir = !!musteriToken || !!duzenlenebilir;
  const duzeltilebilir = (kayit) => musteriToken ? kayit?.duzenlenebilir === true : !!duzenlenebilir;
  const silinebilir = (kayit) => musteriToken ? kayit?.silinebilir === true : !!duzenlenebilir;
  const kaynakDovizler = veri?.dovizler?.length ? veri.dovizler : YAYGIN_DOVIZLER;
  const dovizler = [...new Map([...kayitlar.map(({ dovizCinsi }) => ({ kod: dovizCinsi })), ...kaynakDovizler]
    .filter(({ kod }) => /^[A-Z]{3}$/.test(kod) && kod !== 'TRY').map((doviz) => [doviz.kod, doviz])).values()];
  const dovizGecerli = !form.dovizCinsi || (dovizler.some(({ kod }) => kod === form.dovizCinsi) && tutarGecerli(form.dovizTutari));
  const formGecerli = TUR_ADLARI[form.krediTuru] && KAYNAK_ADLARI[form.krediKaynagi]
    && form.bankaAdi.trim() && /^\d{4}-\d{2}-\d{2}$/.test(form.kullanimTarihi)
    && tutarGecerli(form.kullanimMiktariTl) && dovizGecerli
    && (!musteriToken || secili || giren.trim());

  useEffect(() => () => devamEden.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    listeIstegi.current = controller;
    setYukleniyor(true); setHata(''); setListeHatasi(false);
    const istek = musteriToken
      ? svc.musteriFinansmanlariniGetir(musteriToken, { signal: controller.signal })
      : svc.finansmanlariGetir(tesvikModel, tesvikId, { signal: controller.signal });
    istek.then((sonuc) => { if (!controller.signal.aborted) setVeri(sonuc); })
      .catch(async (error) => {
        const mesaj = await hataMesaji(error, 'Finansman kayıtları yüklenemedi.');
        if (!controller.signal.aborted) { setHata(mesaj); setListeHatasi(true); }
      })
      .finally(() => { if (!controller.signal.aborted) setYukleniyor(false); });
    return () => { controller.abort(); if (listeIstegi.current === controller) listeIstegi.current = null; };
  }, [tesvikModel, tesvikId, musteriToken, yenileme, yeniden]);

  const formDegisti = () => { istekId.current = null; setPencereHatasi(''); };
  const alan = (ad, deger) => {
    setForm((onceki) => ({ ...onceki, [ad]: deger, ...(ad === 'dovizCinsi' && deger !== onceki.dovizCinsi && { dovizTutari: null }) }));
    formDegisti();
  };
  const pencereAc = (tur, kayit) => {
    istekId.current = null; setPencereHatasi(''); setDosyalar([]);
    const ilkForm = kayitFormu(kayit);
    setForm(ilkForm); setPencere({ tur, id: kayit?._id, ilkForm });
  };
  const kapat = () => { if (!devamEden.current) setPencere(null); };

  const islemYap = async (tur, fn, hataGoster = setPencereHatasi) => {
    if (devamEden.current) return;
    const controller = new AbortController();
    devamEden.current = controller; setIslem(tur); hataGoster('');
    if (tur !== 'indir') { listeIstegi.current?.abort(); setYukleniyor(false); }
    try { await fn(controller.signal); }
    catch (error) {
      const mesaj = await hataMesaji(error, 'Finansman işlemi tamamlanamadı. Lütfen tekrar deneyin.');
      if (!controller.signal.aborted) hataGoster(mesaj);
    } finally {
      if (devamEden.current === controller) devamEden.current = null;
      if (!controller.signal.aborted) setIslem('');
    }
  };

  const dosyaSec = (event) => {
    const secilen = Array.from(event.target.files || []); event.target.value = '';
    const yeni = [...new Map([...dosyalar, ...secilen].map((dosya) => [dosyaKimligi(dosya), dosya])).values()];
    if (yeni.length > 6) { setPencereHatasi('Bir seferde en fazla 6 itfa planı yüklenebilir.'); return; }
    const gecersiz = yeni.find((dosya) => !uzantiUygun(dosya.name, PLAN_UZANTILARI) || dosya.size === 0 || dosya.size > 10 * 1024 * 1024);
    if (gecersiz) { setPencereHatasi(`${gecersiz.name}: PDF, Excel, ZIP veya RAR dosyası seçin. Her dosya boş olmamalı ve en fazla 10 MB olmalıdır.`); return; }
    setDosyalar(yeni); formDegisti();
  };

  const kaydet = (event) => {
    event.preventDefault();
    if (!eklenebilir || !formGecerli || (secili && !duzeltilebilir(secili))) return;
    if (!dosyalar.length && !secili?.evraklar?.length) { setPencereHatasi('İtfa Planı yüklenmemiştir. En az bir PDF, Excel, ZIP veya RAR dosyası yükleyin.'); return; }
    const govde = formGovdesi(form);
    const ilkGovde = formGovdesi(pencere.ilkForm);
    const degisen = secili ? Object.fromEntries(Object.entries(govde).filter(([ad, deger]) => deger !== ilkGovde[ad])) : govde;
    if (secili && govde.dovizCinsi !== ilkGovde.dovizCinsi) degisen.dovizTutari = govde.dovizTutari;
    if (secili && !Object.keys(degisen).length && !dosyalar.length) { setPencere(null); return; }
    if (!istekId.current) istekId.current = yeniIstekId();
    const veriGovdesi = { ...degisen, istekId: istekId.current, ...(musteriToken && { giren: giren.trim() }) };
    let gonderilecek = veriGovdesi;
    if (dosyalar.length) {
      gonderilecek = new FormData(); gonderilecek.append('veri', JSON.stringify(veriGovdesi));
      dosyalar.forEach((dosya) => gonderilecek.append('itfaPlani', dosya));
    }
    islemYap('kaydet', async (signal) => {
      const options = { signal };
      const sonuc = musteriToken
        ? await (secili ? svc.musteriFinansmanGuncelle(musteriToken, secili._id, gonderilecek, options) : svc.musteriFinansmanEkle(musteriToken, gonderilecek, options))
        : await (secili ? svc.finansmanGuncelle(tesvikModel, tesvikId, secili._id, gonderilecek, options) : svc.finansmanEkle(tesvikModel, tesvikId, gonderilecek, options));
      if (signal.aborted) return;
      setVeri((onceki) => ({ ...onceki, kalemler: onceki.kalemler.some(({ _id }) => _id === sonuc._id)
        ? onceki.kalemler.map((kayit) => kayit._id === sonuc._id ? sonuc : kayit) : [...onceki.kalemler, sonuc] }));
      if (musteriToken) gireniKaydet();
      setPencere(null);
    });
  };

  const indir = (kayit, evrak) => islemYap('indir', async (signal) => {
    const response = musteriToken
      ? await svc.musteriFinansmanEvrakiIndir(musteriToken, kayit._id, evrak._id, { signal })
      : await svc.finansmanEvrakiIndir(tesvikModel, tesvikId, kayit._id, evrak._id, { signal });
    if (!signal.aborted) saveBlobResponse(response, evrak.dosyaAdi);
  }, pencere?.tur === 'form' ? setPencereHatasi : setHata);

  const sil = () => islemYap('sil', async (signal) => {
    if (!silinebilir(secili)) return;
    if (musteriToken) await svc.musteriFinansmanSil(musteriToken, secili._id, { signal });
    else await svc.finansmanSil(tesvikModel, tesvikId, secili._id, { signal });
    if (signal.aborted) return;
    setVeri((onceki) => ({ ...onceki, kalemler: onceki.kalemler.filter(({ _id }) => _id !== secili._id) }));
    setPencere(null);
  });

  const evrakDugmeleri = (kayit) => <Stack spacing={0.5} alignItems="flex-start">
    {kayit.evraklar?.length ? kayit.evraklar.map((evrak) => <Button key={evrak._id} size="small" startIcon={<DownloadIcon />}
      onClick={() => indir(kayit, evrak)} disabled={!!islem} sx={{ textTransform: 'none', textAlign: 'left', overflowWrap: 'anywhere' }}>
      {evrak.dosyaAdi}
    </Button>) : <Typography variant="body2" color="text.secondary">İtfa planı bulunmuyor.</Typography>}
  </Stack>;

  return <Paper component="section" aria-label="Finansman Takip" variant="outlined" sx={{ p: { xs: 1.5, sm: 2 } }}>
    <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1} flexWrap="wrap" sx={{ mb: 2 }}>
      <Typography component="h2" variant="h6" fontWeight={700}>Finansman Takip</Typography>
      {eklenebilir && <Button variant="contained" startIcon={<AddIcon />} onClick={() => pencereAc('form')}
        disabled={yukleniyor || listeHatasi || !!islem}>Finansman Ekle</Button>}
    </Stack>
    {hata && <Alert severity="error" sx={{ mb: 2 }} onClose={listeHatasi ? undefined : () => setHata('')}
      action={listeHatasi ? <Button color="inherit" onClick={() => setYeniden((n) => n + 1)}>Tekrar Dene</Button> : undefined}>{hata}</Alert>}
    {!yukleniyor && kayitlar.some((kayit) => !tutarGecerli(kayitTutarlari(kayit).kullanimMiktariTl)) && <Alert severity="warning" sx={{ mb: 2 }}>
      TL tutarı eksik olan kayıtları düzenleyerek tamamlayın.
    </Alert>}
    {yukleniyor ? <Box sx={{ py: 3, textAlign: 'center' }}><CircularProgress size={26} aria-label="Finansman kayıtları yükleniyor" /></Box>
      : veri && <TableContainer><Table size="small" aria-label="Finansman kayıtları" sx={{ minWidth: 900 }}>
        <TableHead><TableRow>{['Kredi / Finansal Kiralama', 'Banka Adı', 'Kullanım Tarihi', 'Kullanım Miktarı TL', 'Döviz Cinsi', 'Döviz Tutarı', 'İç Kredi / Dış Kredi', 'İtfa Planı', 'İşlem'].map((baslik) => <TableCell key={baslik}>{baslik}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {kayitlar.map((kayit) => { const tutarlar = kayitTutarlari(kayit); return <TableRow key={kayit._id}>
            <TableCell>{TUR_ADLARI[kayit.krediTuru] || kayit.krediTuru}</TableCell>
            <TableCell sx={{ overflowWrap: 'anywhere', minWidth: 140 }}>{kayit.bankaAdi}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{tarihMetni(kayit.kullanimTarihi)}</TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{tutarGecerli(tutarlar.kullanimMiktariTl)
              ? formatMoney(tutarlar.kullanimMiktariTl, 'TRY') : <Typography variant="body2" color="warning.main">TL tutarı girilmeli</Typography>}</TableCell>
            <TableCell>{tutarlar.dovizCinsi || '–'}</TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{tutarlar.dovizCinsi && tutarGecerli(tutarlar.dovizTutari)
              ? formatMoney(tutarlar.dovizTutari, tutarlar.dovizCinsi) : '–'}</TableCell>
            <TableCell>{KAYNAK_ADLARI[kayit.krediKaynagi] || kayit.krediKaynagi}</TableCell>
            <TableCell sx={{ minWidth: 160 }}>{evrakDugmeleri(kayit)}</TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>
              {duzeltilebilir(kayit) && <IconButton size="small" aria-label={`${kayit.bankaAdi} finansmanını düzenle`} disabled={!!islem} onClick={() => pencereAc('form', kayit)}><EditIcon fontSize="small" /></IconButton>}
              {silinebilir(kayit) && <IconButton size="small" aria-label={`${kayit.bankaAdi} finansmanını sil`} disabled={!!islem} onClick={() => pencereAc('sil', kayit)}><DeleteOutlineIcon fontSize="small" /></IconButton>}
              {!duzeltilebilir(kayit) && !silinebilir(kayit) && '–'}
            </TableCell>
          </TableRow>; })}
          {!kayitlar.length && <TableRow><TableCell colSpan={9}><Typography color="text.secondary" sx={{ py: 2 }}>Henüz finansman kaydı yok.</Typography></TableCell></TableRow>}
        </TableBody>
      </Table></TableContainer>}

    <Dialog open={pencere?.tur === 'form'} onClose={kapat} fullWidth maxWidth="md" aria-labelledby="finansman-form-baslik">
      <Box component="form" onSubmit={kaydet} noValidate>
        <DialogTitle id="finansman-form-baslik">{secili ? 'Finansman Kaydını Düzenle' : 'Yeni Finansman Kaydı'}</DialogTitle>
        <DialogContent dividers>
          {pencereHatasi && <Alert severity="error" sx={{ mb: 2 }}>{pencereHatasi}</Alert>}
          {secili && !tutarGecerli(pencere.ilkForm.kullanimMiktariTl) && <Alert severity="warning" sx={{ mb: 2 }}>
            Bu kaydın Kullanım Miktarı TL alanını doldurun.
          </Alert>}
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}><TextField select fullWidth required label="Kredi / Finansal Kiralama" value={form.krediTuru} disabled={!!islem} onChange={(e) => alan('krediTuru', e.target.value)}>
              {Object.entries(TUR_ADLARI).map(([deger, etiket]) => <MenuItem key={deger} value={deger}>{etiket}</MenuItem>)}
            </TextField></Grid>
            <Grid item xs={12} sm={6}><TextField fullWidth required label="Banka Adı" value={form.bankaAdi} disabled={!!islem} inputProps={{ maxLength: 200 }} onChange={(e) => alan('bankaAdi', e.target.value)} /></Grid>
            <Grid item xs={12} sm={6}><TextField fullWidth required type="date" label="Kullanım Tarihi" InputLabelProps={{ shrink: true }} value={form.kullanimTarihi} disabled={!!islem} onChange={(e) => alan('kullanimTarihi', e.target.value)} /></Grid>
            <Grid item xs={12} sm={6}><TutarAlani fullWidth required label="Kullanım Miktarı TL" value={form.kullanimMiktariTl} simge="TL" disabled={!!islem} onChange={(deger) => alan('kullanimMiktariTl', deger)} /></Grid>
            <Grid item xs={12} sm={6}><TextField select fullWidth label="Döviz Cinsi" value={form.dovizCinsi} disabled={!!islem} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }} onChange={(e) => alan('dovizCinsi', e.target.value)}>
              <MenuItem value="">Döviz seçilmedi</MenuItem>
              {dovizler.map(({ kod, aciklama }) => <MenuItem key={kod} value={kod}>{kod}{aciklama ? ` — ${aciklama}` : ''}</MenuItem>)}
            </TextField></Grid>
            {form.dovizCinsi && <Grid item xs={12} sm={6}><TutarAlani key={form.dovizCinsi} fullWidth required label="Döviz Tutarı" value={form.dovizTutari} simge={form.dovizCinsi} disabled={!!islem} onChange={(deger) => alan('dovizTutari', deger)} /></Grid>}
            <Grid item xs={12} sm={6}><TextField select fullWidth required label="İç Kredi / Dış Kredi" value={form.krediKaynagi} disabled={!!islem} onChange={(e) => alan('krediKaynagi', e.target.value)}>
              {Object.entries(KAYNAK_ADLARI).map(([deger, etiket]) => <MenuItem key={deger} value={deger}>{etiket}</MenuItem>)}
            </TextField></Grid>
            {musteriToken && <Grid item xs={12}><TextField fullWidth label="Adınız Soyadınız" required={!secili} value={giren} disabled={!!islem} autoComplete="off" inputProps={{ maxLength: 120 }} onChange={(e) => { setGiren(e.target.value); formDegisti(); }} /></Grid>}
            {secili?.evraklar?.length > 0 && <Grid item xs={12}><Typography variant="subtitle2">Kayıtlı İtfa Planları</Typography>{evrakDugmeleri(secili)}</Grid>}
            <Grid item xs={12}><TextField fullWidth type="file" label="İtfa Planı" required={!secili?.evraklar?.length} InputLabelProps={{ shrink: true }} disabled={!!islem}
              inputProps={{ multiple: true, accept: PLAN_UZANTILARI }} onChange={dosyaSec} helperText="PDF, Excel, ZIP veya RAR. Her dosya en fazla 10 MB, bir seferde en fazla 6 dosya. Kayıtlı planlar korunur." />
              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>{dosyalar.map((dosya) => <Chip key={dosyaKimligi(dosya)} label={dosya.name} disabled={!!islem}
                onDelete={() => { setDosyalar((onceki) => onceki.filter((ek) => ek !== dosya)); formDegisti(); }} />)}</Stack>
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions><Button onClick={kapat} disabled={!!islem}>Kapat</Button><Button variant="contained" type="submit" disabled={!!islem || !formGecerli}>{islem === 'kaydet' ? 'Kaydediliyor…' : 'Kaydet'}</Button></DialogActions>
      </Box>
    </Dialog>
    <Dialog open={pencere?.tur === 'sil' && !!secili} onClose={kapat} aria-labelledby="finansman-sil-baslik">
      <DialogTitle id="finansman-sil-baslik">Finansman Kaydını Sil</DialogTitle><DialogContent>
        {pencereHatasi && <Alert severity="error" sx={{ mb: 2 }}>{pencereHatasi}</Alert>}
        <Typography>{secili?.bankaAdi} finansman kaydı ve itfa planları silinsin mi?</Typography>
      </DialogContent><DialogActions><Button onClick={kapat} disabled={!!islem}>Vazgeç</Button><Button color="error" variant="contained" onClick={sil} disabled={!!islem}>{islem === 'sil' ? 'Siliniyor…' : 'Sil'}</Button></DialogActions>
    </Dialog>
  </Paper>;
}
