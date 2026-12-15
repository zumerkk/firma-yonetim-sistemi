import React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button } from '@mui/material';

export default function EskiEvrakTalebiBilgisi({ dosyaTakipId }) {
  const hedef = dosyaTakipId ? `/dosya-takip/${encodeURIComponent(dosyaTakipId)}?sekme=evrak-talep` : '/dosya-takip/liste';
  return <Alert severity="info" sx={{ my: 1.5 }}>
    İşlem &amp; Evrak üzerinden yeni talep açılması kapatıldı. Yeni evrak taleplerini Talep Takip ekranındaki Evrak Talep sekmesinden oluşturun.
    <Box sx={{ mt: 1 }}><Button component={RouterLink} to={hedef} variant="outlined" size="small">
      {dosyaTakipId ? 'Bu Talebin Evrak Talep Sekmesini Aç' : 'Talep Takip’e Git'}
    </Button></Box>
  </Alert>;
}
