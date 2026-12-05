import React, { useEffect, useState } from 'react';
import { Alert, Button, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import api from '../../utils/axios';
import { Panel } from '../../tasarim';

const zaman = (deger) => deger ? new Date(deger).toLocaleString('tr-TR') : '–';

export default function EvrakTalepErisimleri({ yenileme = 0 }) {
  const [kayitlar, setKayitlar] = useState(null);
  const [hata, setHata] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    let kapandi = false;
    let istek = null;
    const yukle = async () => {
      if (istek) return;
      const denetim = new AbortController();
      istek = denetim;
      try {
        const response = await api.get('/evrak-talep/erisimler', { params: { limit: 10 }, signal: denetim.signal });
        if (!kapandi) { setKayitlar(response.data?.data || []); setHata(''); }
      } catch (error) {
        if (!kapandi) setHata(error.response?.data?.message || 'Firma girişleri yüklenemedi.');
      } finally { if (istek === denetim) istek = null; }
    };
    yukle();
    const aralik = setInterval(() => { if (!document.hidden) yukle(); }, 30000);
    return () => { kapandi = true; clearInterval(aralik); istek?.abort(); };
  }, [yenileme]);

  return <Panel baslik="Evrak Talep — Firma Girişleri" sx={{ mb: 2 }}>
    {hata && <Alert severity="error" sx={{ mb: 1 }}>{hata}</Alert>}
    {!kayitlar && !hata && <Typography variant="body2">Firma girişleri yükleniyor…</Typography>}
    {kayitlar?.length === 0 && <Typography variant="body2" color="text.secondary">Henüz firma girişi yok.</Typography>}
    {!!kayitlar?.length && <TableContainer><Table size="small" aria-label="Evrak Talep firma girişleri" sx={{ minWidth: 700 }}>
      <TableHead><TableRow><TableCell>Firma</TableCell><TableCell>Açılan Form / Talep</TableCell><TableCell>Son Giriş</TableCell><TableCell>IP</TableCell><TableCell>Giriş Sayısı</TableCell><TableCell /></TableRow></TableHead>
      <TableBody>{kayitlar.map((kayit) => <TableRow key={kayit._id}>
        <TableCell>{kayit.firmaAdi}</TableCell>
        <TableCell>{kayit.talepNo ? `Talep ${kayit.talepNo} açıldı` : 'Form açıldı'}</TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap' }} title={`İlk giriş: ${zaman(kayit.ilkAcilmaTarihi)}`}>{zaman(kayit.sonAcilmaTarihi)}</TableCell>
        <TableCell>{kayit.ip || '–'}</TableCell><TableCell>{kayit.acilmaSayisi}</TableCell>
        <TableCell><Button size="small" onClick={() => navigate(`/dosya-takip/${encodeURIComponent(kayit.dosyaTakip?._id || kayit.dosyaTakip)}?sekme=evrak-talep`)}>Aç</Button></TableCell>
      </TableRow>)}</TableBody>
    </Table></TableContainer>}
  </Panel>;
}
