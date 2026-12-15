import React from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import EskiEvrakTalebiBilgisi from './EskiEvrakTalebiBilgisi';

// Eski bir açılış noktası bu bileşeni çağırsa da yeni kayıt oluşturulmaz.
export default function YeniEvrakTalebiDialog({ open, onClose, dosyaTakipId = null }) {
  return <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
    <DialogTitle>Yeni Evrak Talepleri</DialogTitle>
    <DialogContent><EskiEvrakTalebiBilgisi dosyaTakipId={dosyaTakipId} /></DialogContent>
    <DialogActions><Button onClick={onClose}>Kapat</Button></DialogActions>
  </Dialog>;
}
