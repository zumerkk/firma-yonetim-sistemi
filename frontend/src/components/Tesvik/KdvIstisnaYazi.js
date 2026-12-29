import React, { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, LinearProgress, Paper, Stack, TextField, Typography
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useAuth } from '../../contexts/AuthContext';
import api, { uploadPost } from '../../utils/axios';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { ARSIV_ACCEPT, uzantiUygun } from '../../utils/yuklemeTurleri';
import { hataMesaji, hataMesajiSenkron } from '../../utils/hataMesaji';
import DosyaOnizlemeDialog from '../common/DosyaOnizlemeDialog';

const GRUPLAR = [
  {
    ad: 'Makine Ekipman Tarafı KDV İstisnası',
    turler: [
      { kod: 'resmi_muhurlu', ad: 'KDV Muafiyet Resmî Mühürlü Yazı', etiket: 'Mühürlü Yazı Ekle' },
      { kod: 'bildirim', ad: 'KDV Muafiyet Bildirim Yazısı', etiket: 'Resmî Yazı ve Ekleri' },
      { kod: 'vergi_dairesi', ad: 'KDV Muafiyet İnternet Vergi Dairesi Ekranı', etiket: 'Ekran Görüntüleri' }
    ]
  },
  {
    ad: 'İnşaat Tarafı KDV İstisnası',
    turler: [
      { kod: 'gecici_37', ad: 'Geçici 37. Madde Kapsamı İstisna Yazısı', etiket: 'Mühürlü Yazı Ekle' }
    ]
  }
];
const satir = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 };
const tarihYaz = (tarih) => tarih.slice(0, 10).split('-').reverse().join('.');

function YuklemePenceresi({ tur, bilgi, adres, kapat, yenile }) {
  const [tarih, setTarih] = useState('');
  const [dosyalar, setDosyalar] = useState([]);
  const [hata, setHata] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const [yuzde, setYuzde] = useState(null);
  const kabul = bilgi ? '.pdf' : '.pdf,.png,.jpg,.jpeg,' + ARSIV_ACCEPT;
  const etiket = bilgi ? 'Bilgilendirme PDF’i seç' : tur.etiket;

  const sec = (e) => {
    const liste = Array.from(e.target.files);
    e.target.value = '';
    if (!liste.length) return;
    setDosyalar([]);
    if (liste.length > (bilgi ? 1 : 6)) return setHata(bilgi ? 'Bir PDF seçin.' : 'En fazla 6 dosya seçin.');
    if (liste.some(f => !uzantiUygun(f.name, kabul))) return setHata(bilgi ? 'PDF seçin.' : 'PDF, PNG, JPEG, ZIP veya RAR seçin.');
    if (liste.some(f => !f.size || f.size > 10 * 1024 * 1024)) return setHata('Dosya boş olamaz ve 10 MB’ı geçemez.');
    setHata('');
    setDosyalar(liste);
  };

  const kaydet = async (e) => {
    e.preventDefault();
    if (mesgul || !dosyalar.length || (!bilgi && !tarih)) return;
    const veri = new FormData();
    veri.append('kategori', tur.kod);
    if (!bilgi) veri.append('tarih', tarih);
    dosyalar.forEach(dosya => veri.append(bilgi ? 'dosya' : 'dosyalar', dosya));
    setMesgul(true);
    setHata('');
    setYuzde(null);
    try {
      await uploadPost(`${adres}/${bilgi ? 'bilgi' : 'yazi'}`, veri, { onProgress: ({ pct }) => setYuzde(pct) });
      yenile();
    } catch (err) {
      setHata(hataMesajiSenkron(err));
      setMesgul(false);
    }
  };

  return (
    <Dialog open onClose={mesgul ? undefined : kapat} maxWidth="sm" fullWidth aria-labelledby="kdv-yukle-baslik">
      <Box component="form" onSubmit={kaydet}>
        <DialogTitle id="kdv-yukle-baslik">{tur.ad}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {bilgi ? (
              <Alert severity="info">Bu PDF bu kategorideki tüm teşvik belgeleri için kullanılır. Kaydettiğinizde varsa önceki bilgilendirme PDF’inin yerini alır.</Alert>
            ) : (
              <TextField size="small" type="date" label="Yazı Tarihi" required disabled={mesgul}
                InputLabelProps={{ shrink: true }} value={tarih} onChange={e => setTarih(e.target.value)} />
            )}
            <Box>
              <Button component="label" startIcon={<UploadFileIcon />} variant="outlined" disabled={mesgul}>
                {etiket}
                <input type="file" hidden aria-label={etiket} disabled={mesgul} multiple={!bilgi}
                  accept={kabul} onChange={sec} />
              </Button>
              <Typography display="block" variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
                {bilgi ? '1 PDF, en fazla 10 MB' : 'PDF, PNG, JPEG, ZIP veya RAR. En fazla 6 dosya, dosya başına 10 MB.'}
              </Typography>
              {dosyalar.map((d, i) => (
                <Typography key={i} variant="body2" sx={{ overflowWrap: 'anywhere', mt: 0.5 }}>{d.name}</Typography>
              ))}
            </Box>
            {hata && <Alert severity="error">{hata}</Alert>}
            {mesgul && <LinearProgress variant={yuzde == null ? 'indeterminate' : 'determinate'} value={yuzde ?? 0} />}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={kapat} disabled={mesgul}>Vazgeç</Button>
          <Button type="submit" variant="contained" disabled={mesgul || !dosyalar.length || (!bilgi && !tarih)}>
            {mesgul ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function SilmePenceresi({ tur, yazi, adres, kapat, yenile }) {
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState('');
  const sil = async () => {
    if (mesgul) return;
    setMesgul(true);
    setHata('');
    try {
      await api.delete(`${adres}/yazi/${encodeURIComponent(yazi._id)}`);
      yenile();
    } catch (err) {
      setHata(hataMesajiSenkron(err, 'Yazı silinemedi.'));
      setMesgul(false);
    }
  };
  return (
    <Dialog open onClose={mesgul ? undefined : kapat} maxWidth="xs" fullWidth aria-labelledby="kdv-sil-baslik">
      <DialogTitle id="kdv-sil-baslik">KDV istisna yazısı silinsin mi?</DialogTitle>
      <DialogContent>
        <Typography variant="subtitle2">{tarihYaz(yazi.tarih)} · {tur.ad}</Typography>
        <Typography variant="body2" sx={{ mt: 1 }}>
          Bu yazı ve bağlı {yazi.dosyalar.length} dosya hem personel ekranından hem de müşteri bağlantısından kaldırılacak.
        </Typography>
        <Box component="ul" sx={{ pl: 2.5, typography: 'body2', overflowWrap: 'anywhere' }}>
          {yazi.dosyalar.map(d => <li key={d._id}>{d.dosyaAdi}</li>)}
        </Box>
        {hata && <Alert severity="error">{hata}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button autoFocus onClick={kapat} disabled={mesgul}>Vazgeç</Button>
        <Button color="error" variant="contained" onClick={sil} disabled={mesgul}>
          {mesgul ? 'Siliniyor…' : 'Yazıyı sil'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function EskiKdvArsivi() {
  const [mesgul, setMesgul] = useState(false);
  const [hata, setHata] = useState('');
  const indir = async () => {
    setMesgul(true);
    setHata('');
    try {
      const yanit = await api.get('/kdv-muafiyet/arsiv.zip', { responseType: 'blob', timeout: 15 * 60 * 1000 });
      dosyayiGoster(yanit, { dosyaAdi: 'GM_KDV_Muafiyet.zip', mimeType: 'application/zip' });
    } catch (err) {
      setHata(await hataMesaji(err, 'Arşiv indirilemedi.'));
    } finally {
      setMesgul(false);
    }
  };
  return (
    <Box>
      <Button size="small" startIcon={<DownloadIcon />} onClick={indir} disabled={mesgul}>
        {mesgul ? 'Arşiv hazırlanıyor…' : 'Eski KDV arşivini indir (.zip)'}
      </Button>
      <Typography variant="caption" display="block" color="text.secondary">
        Alınamayan dosyaları arşivdeki KDV_listesi.csv dosyasından kontrol edin.
      </Typography>
      {hata && <Alert severity="error">{hata}</Alert>}
    </Box>
  );
}

function KdvPaneli({ adres, readOnly, yonetici = false }) {
  const [veri, setVeri] = useState(null);
  const [hata, setHata] = useState('');
  const [sayac, setSayac] = useState(0);
  const [pencere, setPencere] = useState(null);
  const [onizleme, setOnizleme] = useState(null);
  const yazabilir = !readOnly && veri?.yazabilir;
  const bilgiYukleyebilir = !readOnly && yonetici && veri?.bilgiYukleyebilir;
  const kapat = () => setPencere(null);
  const yenile = () => {
    setPencere(null);
    setHata('');
    setVeri(null);
    setSayac(n => n + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get(adres, { signal }).then(({ data }) => {
      if (!signal.aborted) setVeri(data.data);
    }).catch(err => {
      if (!signal.aborted) setHata(hataMesajiSenkron(err));
    });
    return () => controller.abort();
  }, [adres, sayac]);

  const dosyaAc = (dosya, yol) => setOnizleme({
    ad: dosya.dosyaAdi,
    mimeType: dosya.mimeType || 'application/pdf',
    yukle: signal => api.get(`${adres}/${yol}`, { signal, responseType: 'blob', timeout: 120000 })
  });

  return (
    <Box>
      <Box sx={{ ...satir, justifyContent: 'space-between' }}>
        <Typography component="h2" variant="h6" fontWeight={700}>KDV Muafiyet Yazıları</Typography>
        {yonetici && <EskiKdvArsivi />}
      </Box>
      {hata && <Alert severity="error" action={<Button onClick={yenile}>Yeniden dene</Button>}>{hata}</Alert>}
      {!veri && !hata && <CircularProgress size={24} aria-label="Yazılar yükleniyor" />}
      {veri && GRUPLAR.map(grup => (
        <Box key={grup.ad} component="section" sx={{ mt: 2 }}>
          <Typography component="h3" variant="subtitle1" fontWeight={700} sx={{ mb: 1 }}>{grup.ad}</Typography>
          <Stack spacing={1}>
            {grup.turler.map(tur => {
              const bilgi = veri.bilgiler.find(b => b.kategori === tur.kod);
              const yazilar = veri.yazilar.filter(y => y.kategori === tur.kod);
              return (
                <Paper variant="outlined" key={tur.kod} component="section" aria-label={tur.ad} sx={{ p: 1.5 }}>
                  <Box sx={satir}>
                    <Typography component="h4" variant="body2" fontWeight={700}>{tur.ad}</Typography>
                    <Chip size="small" label={`${yazilar.length} yazı`} />
                    <Box sx={{ flex: 1 }} />
                    {bilgi && (
                      <Button size="small" startIcon={<InfoOutlinedIcon />} onClick={() => dosyaAc(bilgi, `bilgi/${tur.kod}`)}>
                        Bilgilendirme için tıklayınız
                      </Button>
                    )}
                    {bilgiYukleyebilir && (
                      <Button size="small" startIcon={<UploadFileIcon />} onClick={() => setPencere({ tur, bilgi: true })}>
                        {bilgi ? 'PDF’i değiştir' : 'Bilgilendirme PDF’i yükle'}
                      </Button>
                    )}
                    {yazabilir && (
                      <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={() => setPencere({ tur, bilgi: false })}>
                        Yazı Ekle
                      </Button>
                    )}
                  </Box>
                  {yazilar.length > 0 && (
                    <Box component="ol" sx={{ pl: 2.5, mb: 0, mt: 1, typography: 'body2' }}>
                      {yazilar.map(yazi => (
                        <li key={yazi._id}>
                          <Box sx={satir}>
                            <Button size="small" disabled={!yazi.dosyalar.length} onClick={() => dosyaAc(yazi.dosyalar[0], `dosya/${yazi.dosyalar[0]._id}`)}>
                              {tarihYaz(yazi.tarih)}
                            </Button>
                            {yazi.dosyalar.slice(1).map(d => (
                              <Button key={d._id} size="small" sx={{ textTransform: 'none', overflowWrap: 'anywhere' }}
                                onClick={() => dosyaAc(d, `dosya/${d._id}`)}>{d.dosyaAdi}</Button>
                            ))}
                            {yazabilir && (
                              <Button size="small" color="error" startIcon={<DeleteOutlineIcon />}
                                aria-label={`${tarihYaz(yazi.tarih)} tarihli yazıyı sil`}
                                onClick={() => setPencere({ tur, yazi })}>Sil</Button>
                            )}
                          </Box>
                        </li>
                      ))}
                    </Box>
                  )}
                </Paper>
              );
            })}
          </Stack>
        </Box>
      ))}
      {pencere && (pencere.bilgi ? bilgiYukleyebilir : yazabilir) && (
        pencere.yazi
          ? <SilmePenceresi {...pencere} adres={adres} kapat={kapat} yenile={yenile} />
          : <YuklemePenceresi {...pencere} adres={adres} kapat={kapat} yenile={yenile} />
      )}
      <DosyaOnizlemeDialog dosya={onizleme} onClose={() => setOnizleme(null)} />
    </Box>
  );
}

function PersonelKdvPaneli({ adres, readOnly }) {
  const { user } = useAuth();
  return <KdvPaneli adres={adres} readOnly={readOnly} yonetici={user?.rol === 'admin'} />;
}

// Müşteri paneli personel oturumundan bağımsızdır. Belge değişince tüm açık pencereler kapanır.
export default function KdvIstisnaYazi({ sistem, tesvikId, musteriToken, readOnly = false }) {
  if (musteriToken !== undefined) {
    if (!musteriToken) return null;
    const adres = `/musteri-belge/${encodeURIComponent(musteriToken)}/kdv-istisna`;
    return <KdvPaneli key={adres} adres={adres} readOnly={readOnly} />;
  }
  if (!tesvikId || !['eski', 'yeni'].includes(sistem)) return null;
  const adres = `/kdv-istisna/${sistem}/${tesvikId}`;
  return <PersonelKdvPaneli key={adres} adres={adres} readOnly={readOnly} />;
}
