import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, FormControlLabel, LinearProgress, Switch, Typography } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import Header from '../../components/Layout/Header';
import Sidebar from '../../components/Layout/Sidebar';
import TakipDashboardTablosu from '../../components/Dashboard/TakipDashboardTablosu';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../utils/axios';

const BOS = { evrakBeklenenler: [], muracaatOncesi: [], kurumDegerlendirme: [], kurumEksik: [] };
const hataMesaji = (e) => e.kullaniciMesaji || e.response?.data?.message || 'Dashboard yüklenemedi. Yeniden deneyin.';

export default function Dashboard() {
  const { user } = useAuth();
  const kullaniciId = user?._id || user?.id || '';
  const [kapama, setKapama] = useState(false);
  const [gizlileriGoster, setGizlileriGoster] = useState(false);
  const [yenileme, setYenileme] = useState(0);
  const [yanit, setYanit] = useState(null);
  const [hata, setHata] = useState('');
  const [islemHatasi, setIslemHatasi] = useState('');
  const [yukleniyor, setYukleniyor] = useState(true);
  const [gizlenenId, setGizlenenId] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);
  const anahtar = `${kullaniciId}:${kapama}:${gizlileriGoster}`;
  const veri = yanit?.anahtar === anahtar ? yanit.veri : BOS;
  const vurgu = kapama ? '#8A2626' : '#2E0BC1';
  const sonEk = kapama ? ' (KAPATMA)' : '';

  useEffect(() => {
    const boyut = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener('resize', boyut);
    return () => window.removeEventListener('resize', boyut);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let gecerli = true;
    setYukleniyor(true);
    setHata('');
    api.get('/evrak-talep/dashboard', {
      params: { kapama: kapama ? '1' : '0', gizlileriGoster: gizlileriGoster ? '1' : '0' },
      signal: controller.signal
    }).then((r) => {
      if (!r.data?.success || !r.data.data) throw new Error('Dashboard yüklenemedi.');
      if (gecerli) setYanit({ anahtar, veri: { ...BOS, ...r.data.data } });
    }).catch((e) => {
      if (gecerli && !controller.signal.aborted) setHata(hataMesaji(e));
    }).finally(() => { if (gecerli) setYukleniyor(false); });
    return () => { gecerli = false; controller.abort(); };
  }, [anahtar, kapama, gizlileriGoster, yenileme]);

  // Müşterinin gönderimi açık dashboarda da yansır. Gizli sekmede sorgu yapılmaz.
  useEffect(() => {
    const tazele = () => { if (!document.hidden) setYenileme((n) => n + 1); };
    const zamanlayici = window.setInterval(tazele, 30000);
    window.addEventListener('focus', tazele);
    return () => { window.clearInterval(zamanlayici); window.removeEventListener('focus', tazele); };
  }, []);

  const gizle = async (satir) => {
    if (gizlenenId) return;
    setGizlenenId(satir._id);
    setIslemHatasi('');
    try {
      await api.patch(`/evrak-talep/dashboard/evrak/${encodeURIComponent(satir._id)}/gizle`, { gizli: !satir.gizli });
      setYenileme((n) => n + 1);
    } catch (e) { setIslemHatasi(e.kullaniciMesaji || e.response?.data?.message || 'Liste görünümü değiştirilemedi.'); }
    finally { setGizlenenId(''); }
  };

  const etuysDegistir = async (id, isaretli) => {
    setIslemHatasi('');
    try {
      await api.patch(`/dosya-takip/${encodeURIComponent(id)}/etuys-takip`, { isaretli });
      setYenileme((n) => n + 1);
    } catch (e) {
      setIslemHatasi(e.kullaniciMesaji || e.response?.data?.message || 'E-TUYS takip bilgisi kaydedilemedi.');
      throw e;
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh', bgcolor: '#f8fafc' }}>
      <Header onSidebarToggle={() => setSidebarOpen((v) => !v)} />
      {isMobile && <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} variant="temporary" />}
      <Box component="main" sx={{ flex: 1, minWidth: 0, overflow: 'auto', p: { xs: 2, md: 3 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 2 }}>
          <Box>
            <Typography component="h1" sx={{ fontSize: 18, fontWeight: 700, color: vurgu }}>Dashboard</Typography>
            <Typography sx={{ fontSize: '10pt', color: '#5A6B7B' }}>
              {user?.adSoyad ? `${user.adSoyad} — ` : ''}Müracaatını hazırladığınız veya takibini yaptığınız talepler
            </Typography>
          </Box>
          <Button startIcon={<RefreshIcon />} variant="outlined" disabled={yukleniyor} onClick={() => setYenileme((n) => n + 1)}>Yenile</Button>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, mb: 2 }}>
          <Button variant={kapama ? 'outlined' : 'contained'} aria-pressed={!kapama} onClick={() => { setKapama(false); setIslemHatasi(''); }}
            sx={{ color: kapama ? '#2E0BC1' : '#fff', bgcolor: kapama ? undefined : '#2E0BC1', fontWeight: 700 }}>GENEL TALEPLER</Button>
          <Button variant={kapama ? 'contained' : 'outlined'} aria-pressed={kapama} onClick={() => { setKapama(true); setIslemHatasi(''); }}
            sx={{ color: kapama ? '#fff' : '#8A2626', bgcolor: kapama ? '#8A2626' : undefined, fontWeight: 700 }}>KAPAMA TALEPLERİ</Button>
          <FormControlLabel control={<Switch checked={gizlileriGoster} onChange={(e) => setGizlileriGoster(e.target.checked)} size="small" />}
            label={<Typography sx={{ fontSize: '10pt' }}>Listeden kaldırdıklarımı göster</Typography>} />
        </Box>
        {yukleniyor && <LinearProgress aria-label="Dashboard yükleniyor" sx={{ mb: 1 }} />}
        {hata && <Alert severity="error" sx={{ mb: 1 }}>{hata}</Alert>}
        {islemHatasi && <Alert severity="error" onClose={() => setIslemHatasi('')} sx={{ mb: 1 }}>{islemHatasi}</Alert>}
        <TakipDashboardTablosu key={`evrak:${anahtar}`} baslik={`BEKLENEN EVRAK KONTROL${sonEk}`} vurgu={vurgu}
          satirlar={veri.evrakBeklenenler} evrak yukleniyor={yukleniyor} hata={hata} onGizle={gizle} gizlenenId={gizlenenId} />
        <TakipDashboardTablosu key={`oncesi:${anahtar}`} baslik={`MÜRACAAT ÖNCESİ TAKİP${sonEk}`} vurgu={vurgu}
          satirlar={veri.muracaatOncesi} yukleniyor={yukleniyor} hata={hata} />
        <TakipDashboardTablosu key={`donem:${anahtar}`} baslik={`MÜRACAAT DÖNEMİ TAKİP${sonEk}`} vurgu={vurgu}
          satirlar={veri.kurumDegerlendirme} yukleniyor={yukleniyor} hata={hata} onEtuysDegistir={etuysDegistir} />
        <TakipDashboardTablosu key={`eksik:${anahtar}`} baslik={`MÜRACAAT EKSİKLİK TAKİP${sonEk}`} vurgu={vurgu}
          satirlar={veri.kurumEksik} yukleniyor={yukleniyor} hata={hata} />
      </Box>
    </Box>
  );
}
