import React, { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Link, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, Typography } from '@mui/material';
import EtuysTakipKutusu from '../DosyaTakip/EtuysTakipKutusu';

function tarih(v) {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
}

export default function TakipDashboardTablosu({ baslik, vurgu, satirlar = [], evrak = false, yukleniyor, hata, onGizle, gizlenenId, onEtuysDegistir }) {
  const [sayfa, setSayfa] = useState(0);
  const [boyut, setBoyut] = useState(25);
  const guvenliSayfa = Math.min(sayfa, Math.max(0, Math.ceil(satirlar.length / boyut) - 1));
  const basliklar = ['FİRMA ADI', 'Talep Türü', 'Aşama', 'Durum', ...(evrak
    ? ['Tamamlanma', 'Hazır', 'Firma Son Giriş Tarihi', 'Listeden Kaldır']
    : ['Belge No', 'İl/İlçe', ...(onEtuysDegistir ? ['E-TUYS Takip'] : [])])];
  return (
    <Box component="section" aria-label={baslik} sx={{ border: '1px solid #DCE3E9', bgcolor: '#fff', mb: 2 }}>
      <Typography component="h2" sx={{ m: 0, px: 1.5, py: 1, bgcolor: '#E8EDF2', color: vurgu, fontWeight: 700, fontSize: 15 }}>
        {baslik} <Box component="span" sx={{ fontSize: '10pt' }}>({satirlar.length})</Box>
      </Typography>
      <TableContainer tabIndex={0} aria-label={`${baslik} tablosu, yatay kaydırılabilir`} sx={{ overflowX: 'auto' }}>
        <Table size="small" aria-label={baslik} sx={{ minWidth: evrak ? 1250 : 1000, '& th, & td': { fontSize: '10pt', color: vurgu, p: '7px 10px', verticalAlign: 'top' }, '& th': { fontWeight: 700, bgcolor: '#f8fafc', whiteSpace: 'nowrap' } }}>
          <TableHead><TableRow>{basliklar.map((b) => <TableCell key={b}>{b}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {satirlar.length === 0 && <TableRow><TableCell colSpan={basliklar.length} sx={{ py: '20px !important', textAlign: 'center' }}>
              {yukleniyor ? 'Yükleniyor…' : hata ? 'Liste yüklenemedi.' : 'Bu koşullara uygun talep bulunmuyor.'}
            </TableCell></TableRow>}
            {satirlar.slice(guvenliSayfa * boyut, (guvenliSayfa + 1) * boyut).map((s) => (
              <TableRow key={s._id} sx={{ opacity: s.gizli ? 0.65 : 1, '&:hover': { bgcolor: '#f8fafc' } }}>
                <TableCell sx={{ minWidth: 220, maxWidth: 350, overflowWrap: 'anywhere' }}>
                  <Link component={RouterLink} to={`/dosya-takip/${encodeURIComponent(evrak ? s.dosyaTakipId : s._id)}${evrak ? '?sekme=evrak-talep' : ''}`}
                    sx={{ color: 'inherit', fontWeight: 600 }}>{s.firmaUnvan || 'Firma'}</Link>
                  <Box sx={{ fontSize: '10pt', mt: 0.25 }}>{s.takipId}{evrak ? ` · Talep No: ${s.talepNo ?? '—'}` : ''}</Box>
                </TableCell>
                <TableCell sx={{ minWidth: 170 }}>{s.talepTuru || '—'}</TableCell>
                <TableCell sx={{ minWidth: 150 }}>{s.anaAsamaEtiketi || s.anaAsama || '—'}</TableCell>
                <TableCell sx={{ minWidth: 170 }}>{s.durumEtiketi || s.durum || '—'}</TableCell>
                {evrak ? <>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{s.tamamlanma?.gelen ?? 0}/{s.tamamlanma?.istenen ?? 0} evrak geldi</TableCell>
                  <TableCell><Box component="span" sx={{ color: s.gonderildi ? '#C0392B' : 'inherit', fontWeight: s.gonderildi ? 700 : 400 }}>{s.gonderildi ? 'TAMAMLANDI' : s.yayinda === false ? 'Taslak' : 'Bekleniyor'}</Box></TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{tarih(s.sonGirisTarihi)}</TableCell>
                  <TableCell><Button size="small" disabled={!!gizlenenId} onClick={() => onGizle(s)}
                    title="Yalnızca kendi dashboard listenizdeki görünümü değiştirir."
                    aria-label={`${s.firmaUnvan || 'Firma'} Talep ${s.talepNo ?? ''} ${s.gizli ? 'listede göster' : 'listeden kaldır'}`}
                    sx={{ color: vurgu, fontSize: '10pt', whiteSpace: 'nowrap' }}>{s.gizli ? 'Listede Göster' : 'Listeden Kaldır'}</Button></TableCell>
                </> : <>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{s.ytbNo || '—'}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{[s.firmaIl, s.firmaIlce].filter(Boolean).join(' / ') || '—'}</TableCell>
                  {onEtuysDegistir && <TableCell><EtuysTakipKutusu talep={s} onDegistir={onEtuysDegistir} kompakt /></TableCell>}
                </>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination component="div" count={satirlar.length} page={guvenliSayfa} rowsPerPage={boyut} rowsPerPageOptions={[25, 50, 100]}
        labelRowsPerPage="Satır:" labelDisplayedRows={({ from, to, count }) => `${from}–${to} / ${count}`}
        getItemAriaLabel={(tip) => tip === 'next' ? 'Sonraki sayfa' : 'Önceki sayfa'}
        onPageChange={(_e, p) => setSayfa(p)} onRowsPerPageChange={(e) => { setBoyut(Number(e.target.value)); setSayfa(0); }}
        sx={{ '& .MuiTablePagination-toolbar, & .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows': { fontSize: '10pt', color: vurgu } }} />
    </Box>
  );
}
