import React, { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import svc from '../../services/tesvikMakineService';
import { hataMesaji } from '../../utils/hataMesaji';
import { saveBlobResponse } from './helpers';

export default function GerceklesenIndir({ tesvikModel, tesvikId, liste, disabled = false }) {
  const [indiriliyor, setIndiriliyor] = useState(false);
  const [hata, setHata] = useState('');
  const istek = useRef(null);
  useEffect(() => {
    setIndiriliyor(false); setHata('');
    return () => { istek.current?.abort(); istek.current = null; };
  }, [tesvikModel, tesvikId, liste]);

  const indir = async () => {
    if (istek.current) return;
    const controller = new AbortController();
    istek.current = controller;
    setHata(''); setIndiriliyor(true);
    try {
      const response = await svc.gerceklesenIndir(tesvikModel, tesvikId, liste, { signal: controller.signal });
      if (!controller.signal.aborted) {
        const dosyaAdi = response.headers?.['content-disposition']?.match(/filename="([^"]+)"/)?.[1];
        saveBlobResponse(response, dosyaAdi || `gerceklesen-${liste}.zip`);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const mesaj = await hataMesaji(error, 'Excel ve evraklar indirilemedi.');
        if (!controller.signal.aborted) setHata(mesaj);
      }
    } finally {
      if (istek.current === controller) istek.current = null;
      if (!controller.signal.aborted) setIndiriliyor(false);
    }
  };

  return <Box sx={{ mt: 2 }}>
    <Button startIcon={<DownloadIcon />} onClick={indir} disabled={disabled || indiriliyor}>
      {indiriliyor ? 'İndirme hazırlanıyor…' : 'İndir (Excel ve Evraklar)'}
    </Button>
    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 1 }}>
      Excel listesi ve sıra numaralarına göre düzenlenmiş evraklar ZIP olarak indirilir.
    </Typography>
    {hata && <Alert severity="error" sx={{ mt: 1 }}>{hata}</Alert>}
  </Box>;
}
