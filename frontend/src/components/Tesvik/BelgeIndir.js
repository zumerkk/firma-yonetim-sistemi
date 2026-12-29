import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, Radio, RadioGroup, Stack, TextField, Typography
} from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import svc from '../../services/tesvikMakineService';
import { aktifMakineler } from '../../utils/makineSirasi';
import { birimEtiketi } from '../../utils/makineFormat';
import { turkceIcerir } from '../../utils/turkceKatla';
import { silinenMakineleriGetir } from '../../utils/silinenMakineler';

export const BELGE_SEKMELERI = [
  { anahtar: 'kunye', baslik: 'Belge Künye Bilgileri' },
  { anahtar: 'cins', baslik: 'Yatırım Cinsi' },
  { anahtar: 'urun', baslik: 'Ürün Bilgileri' },
  { anahtar: 'yerli', baslik: 'Onaylı Yerli Liste' },
  { anahtar: 'ithal', baslik: 'Onaylı İthal Liste' },
  { anahtar: 'finansal', baslik: 'Finansal Bilgiler' },
  { anahtar: 'sart', baslik: 'Özel Şartlar' },
  { anahtar: 'destek', baslik: 'Destek Unsurları' }
];

function ListeSecimi({ tur, liste, secim, degistir }) {
  const [arama, setArama] = useState('');
  const ad = tur === 'yerli' ? 'Yerli' : 'İthal';
  const tekTek = Array.isArray(secim);
  // İndeks her zaman sıralanmış asıl listeye aittir. Arama ve tekrarlanan
  // makine numaraları, seçilen kaydın hangi satır olduğunu değiştirmez.
  const gorunen = useMemo(() => liste.map((m, i) => ({ m, i })).filter(({ m }) =>
    turkceIcerir([m.siraNo, m.makineId, m.gtipKodu, m.adiVeOzelligi].join(' '), arama)
  ), [liste, arama]);
  return (
    <Box sx={{ pl: { xs: 1, sm: 4 } }}>
      <RadioGroup row aria-label={ad + ' liste kapsamı'} value={tekTek ? 'sec' : 'tum'}
        onChange={e => degistir(e.target.value === 'sec' ? [] : true)}>
        <FormControlLabel value="tum" control={<Radio size="small" />} label="Listenin Tamamı" />
        <FormControlLabel value="sec" control={<Radio size="small" />} label={ad + ' Liste Kalem Seç'} />
      </RadioGroup>
      {tekTek && (
        <Box sx={{ my: 1 }}>
          <TextField label={ad + ' makine ara'} size="small" fullWidth value={arama} onChange={e => setArama(e.target.value)} />
          <Typography color={secim.length ? 'text.secondary' : 'error'} variant="caption">
            {secim.length ? secim.length + ' / ' + liste.length + ' kalem seçildi' : 'En az bir kalem seçin.'}
          </Typography>
          <Box sx={{ maxHeight: 220, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>
            {!gorunen.length && <Typography variant="body2" sx={{ p: 1 }}>Eşleşen makine yok.</Typography>}
            {gorunen.map(({ m, i }) => (
              <FormControlLabel key={i} sx={{ display: 'flex', mx: 0, py: 0.25, pr: 1, '&:hover': { bgcolor: 'action.hover' } }}
                control={<Checkbox size="small" checked={secim.includes(i)} onChange={e =>
                  degistir(e.target.checked ? [...secim, i] : secim.filter(k => k !== i))} />}
                label={<Box component="span" sx={{ overflowWrap: 'anywhere' }}>
                  <Typography component="span" variant="body2">{m.siraNo ?? i + 1}. {m.adiVeOzelligi || 'Makine'}</Typography>
                  <Typography component="span" variant="caption" display="block" color="text.secondary">
                    {[m.makineId && 'ID ' + m.makineId, m.gtipKodu && 'GTİP ' + m.gtipKodu,
                      [m.miktar, birimEtiketi(m.birim, m.birimAciklamasi)].join(' ').trim()].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>} />
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
}

function BelgePenceresi({ veri, tesvikModel, tesvikId, kapat }) {
  const [kayit, setKayit] = useState(veri);
  const [secmeli, setSecmeli] = useState(false);
  const [secim, setSecim] = useState({});
  const [hata, setHata] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const [deneme, setDeneme] = useState(0);
  useEffect(() => {
    // Müşteri ekranında yalnız açık bağlantının sunduğu belgeyi kullan.
    if (veri) return;
    const controller = new AbortController();
    const { signal } = controller;
    svc.getCertificateView(tesvikModel, tesvikId, { signal }).then(sonuc => {
      if (!sonuc?.belge) throw new Error();
      if (!signal.aborted) setKayit(sonuc);
    }).catch(() => { if (!signal.aborted) setHata('Belge bilgileri yüklenemedi.'); });
    return () => controller.abort();
  }, [veri, tesvikModel, tesvikId, deneme]);

  const { belge, etiketler = {} } = kayit || {};
  const listeler = useMemo(() => ({
    yerli: aktifMakineler(belge?.makineListeleri?.yerli),
    ithal: aktifMakineler(belge?.makineListeleri?.ithal)
  }), [belge]);
  const bolumler = Object.keys(secim).filter(k => secim[k]);
  const eksik = !bolumler.length || bolumler.some(k => Array.isArray(secim[k]) && !secim[k].length);
  const sec = (k, deger) => setSecim(onceki => ({ ...onceki, [k]: deger }));
  const indir = async () => {
    if (!belge || mesgul || (secmeli && eksik)) return;
    setMesgul(true);
    setHata('');
    try {
      const tur = kayit.tur || (tesvikModel === 'YeniTesvik' ? 'yeni' : 'eski');
      const [pdf, silinenler] = await Promise.all([
        import('../../utils/musteriGorunumPdf'),
        !veri && !secmeli ? silinenMakineleriGetir(tur === 'yeni' ? 'yeni-tesvik' : 'tesvik', tesvikId) : undefined
      ]);
      if (silinenler === null) {
        setHata('Son revizyon bilgileri alınamadı. Tam belgeyi indirmek için tekrar deneyin.');
        setMesgul(false);
        return;
      }
      const liste = k => {
        if (!secim[k]) return [];
        if (secim[k] === true) return listeler[k];
        return listeler[k].filter((_, i) => secim[k].includes(i));
      };
      const cikti = secmeli ? { ...belge, makineListeleri: { yerli: liste('yerli'), ithal: liste('ithal') } } : belge;
      await pdf.exportTesvikToPdf(cikti, {
        tur, silinenler, ...(secmeli && { bolumler }),
        oecdGoster: kod => etiketler.oecd || kod || '-',
        konuGoster: tur === 'yeni' ? kod => etiketler.konu ? kod + ' — ' + etiketler.konu : kod : undefined
      });
      kapat();
    } catch {
      setHata('PDF hazırlanamadı. Lütfen tekrar deneyin.');
      setMesgul(false);
    }
  };

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={mesgul ? undefined : kapat} aria-labelledby="belge-indir-baslik">
      <DialogTitle id="belge-indir-baslik">Belge İndir</DialogTitle>
      <DialogContent dividers>
        {hata && <Alert severity="error" sx={{ mb: 1 }} action={!belge &&
          <Button color="inherit" onClick={() => { setHata(''); setDeneme(n => n + 1); }}>Tekrar Dene</Button>}>{hata}</Alert>}
        {!belge && !hata && <CircularProgress size={24} aria-label="Belge yükleniyor" />}
        {belge && !secmeli && (
          <Stack spacing={1.5}>
            <Button variant="contained" startIcon={<DownloadIcon />} disabled={mesgul} onClick={indir}>
              {mesgul ? 'PDF hazırlanıyor…' : 'Tüm Belge İndir'}
            </Button>
            <Typography variant="body2" color="text.secondary">
              Belge künyesi, yatırım cinsi, ürünler, onaylı yerli ve ithal listeler, finansal bilgiler, özel şartlar ve destek unsurları tek PDF olarak indirilir.
            </Typography>
            <Button variant="outlined" disabled={mesgul} onClick={() => { setHata(''); setSecmeli(true); }}>Seçmeli Belge İndir</Button>
            <Typography variant="body2" color="text.secondary">PDF’ye eklenecek bölümleri ve makine kalemlerini seçebilirsiniz.</Typography>
          </Stack>
        )}
        {belge && secmeli && (
          <Box component="fieldset" disabled={mesgul} sx={{ m: 0, p: 0, border: 0, minWidth: 0 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Yalnızca işaretlediğiniz bölümler PDF’ye eklenir.</Typography>
            {BELGE_SEKMELERI.map(({ anahtar: k, baslik }) => (
              <Box key={k}>
                <FormControlLabel disabled={listeler[k]?.length === 0}
                  control={<Checkbox size="small" checked={!!secim[k]} onChange={e => sec(k, e.target.checked)} />}
                  label={listeler[k] ? baslik + ' (' + listeler[k].length + ')' : baslik} />
                {listeler[k] && secim[k] && <ListeSecimi tur={k} liste={listeler[k]} secim={secim[k]} degistir={deger => sec(k, deger)} />}
              </Box>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={kapat} disabled={mesgul}>Kapat</Button>
        {secmeli && <>
          <Button disabled={mesgul} onClick={() => { setHata(''); setSecmeli(false); }}>Geri</Button>
          <Button variant="contained" onClick={indir} disabled={mesgul || eksik} startIcon={<DownloadIcon />}>
            {mesgul ? 'PDF hazırlanıyor…' : 'Seçilenleri İndir'}
          </Button>
        </>}
      </DialogActions>
    </Dialog>
  );
}

export default function BelgeIndir(props) {
  const [acik, setAcik] = useState(false);
  return (
    <>
      <Button variant="outlined" size="small" startIcon={<DownloadIcon />} onClick={() => setAcik(true)}>Belge İndir</Button>
      {acik && <BelgePenceresi {...props} kapat={() => setAcik(false)} />}
    </>
  );
}
