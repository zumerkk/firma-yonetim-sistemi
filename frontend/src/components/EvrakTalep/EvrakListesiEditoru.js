import React, { useState } from 'react';
import { EVRAK_ACCEPT } from '../../utils/yuklemeTurleri';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, IconButton, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import DownloadIcon from '@mui/icons-material/Download';
import useSurukleSirala from '../../hooks/useSurukleSirala';
import { tasi } from '../../utils/dizi';
import { ornekDosyalari } from '../../utils/islemEvrakOrnekleri';
import svc from '../../services/evrakTalepService';

let sonAnahtar = 0;
const yeni = () => ({ _anahtar: `yeni-${++sonAnahtar}`, ad: '', aciklama: '', zorunlu: true });

export default function EvrakListesiEditoru({ value = [], onChange, disabled = false, baslik = 'İstenen Evraklar', turAd = '', onBusy, onOrnekIndir }) {
  const [hata, setHata] = useState('');
  const [yukleniyor, setYukleniyor] = useState(false);
  const { satirProps } = useSurukleSirala(value, onChange);
  const kilitli = disabled || yukleniyor;
  const alan = (i, ad, deger) => onChange(value.map((e, j) => i === j ? { ...e, [ad]: deger } : e));

  const ornekEkle = async (i, files) => {
    if (!files.length || kilitli) return;
    setYukleniyor(true); onBusy?.(true); setHata('');
    const ekler = [];
    try {
      for (const file of files) {
        const form = new FormData(); form.append('dosyalar', file); form.append('turAd', turAd || 'Evrak Talep');
        ekler.push(await svc.ornekYukle(form));
      }
    } catch (error) { setHata(error?.response?.data?.message || 'Örnek dosya yüklenemedi.'); }
    finally {
      if (ekler.length) alan(i, 'ornekDosyalar', [...ornekDosyalari(value[i]), ...ekler]);
      setYukleniyor(false); onBusy?.(false);
    }
  };

  return <Box component="section" aria-label={baslik} sx={{ mt: 2 }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
      <Typography variant="subtitle2" fontWeight={700}>{baslik} ({value.length})</Typography>
      <Button disabled={kilitli} startIcon={<AddIcon />} onClick={() => onChange([...value, yeni()])}>Satır Ekle</Button>
    </Stack>
    {!value.length && <Typography variant="body2" color="text.secondary">Henüz evrak eklenmedi.</Typography>}
    <Stack spacing={1.5}>
      {value.map((e, i) => <Box key={e._anahtar || e._id || i} {...(kilitli ? {} : satirProps(i))}
        sx={{ borderBottom: '1px solid #e2e8f0', pb: 1.5 }}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <DragIndicatorIcon data-surukle-tutamak sx={{ cursor: kilitli ? 'default' : 'grab', color: 'text.secondary', fontSize: 18 }} />
          <Typography variant="body2">{i + 1}.</Typography>
          <TextField size="small" label={`${i + 1}. Evrak adı`} value={e.ad || ''} disabled={kilitli} inputProps={{ maxLength: 200 }}
            sx={{ flex: '1 1 220px' }} onChange={(event) => alan(i, 'ad', event.target.value)} />
          <TextField size="small" label={`${i + 1}. Açıklama`} value={e.aciklama || ''} disabled={kilitli} inputProps={{ maxLength: 2000 }}
            sx={{ flex: '2 1 280px' }} onChange={(event) => alan(i, 'aciklama', event.target.value)} />
          <FormControlLabel control={<Checkbox size="small" checked={e.zorunlu !== false} disabled={kilitli}
            onChange={(event) => alan(i, 'zorunlu', event.target.checked)} />} label="Talepte iste" />
          <IconButton size="small" aria-label={`${i + 1}. evrakı yukarı taşı`} disabled={kilitli || i === 0} onClick={() => onChange(tasi(value, i, -1))}><ArrowUpwardIcon /></IconButton>
          <IconButton size="small" aria-label={`${i + 1}. evrakı aşağı taşı`} disabled={kilitli || i === value.length - 1} onClick={() => onChange(tasi(value, i, 1))}><ArrowDownwardIcon /></IconButton>
          <IconButton size="small" color="error" aria-label={`${i + 1}. evrakı kaldır`} disabled={kilitli} onClick={() => onChange(value.filter((_, j) => i !== j))}><DeleteOutlineIcon /></IconButton>
        </Stack>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
          <Button component="label" size="small" variant="outlined" disabled={kilitli} startIcon={<AttachFileIcon />}>Örnek Ekle
            <input hidden type="file" accept={EVRAK_ACCEPT} multiple disabled={kilitli} aria-label={`${i + 1}. evrak örneği`} onChange={(event) => {
              const files = Array.from(event.target.files || []); event.target.value = ''; ornekEkle(i, files);
            }} />
          </Button>
          {ornekDosyalari(e).map((o, j) => <Chip key={`${o.dosyaAdi}-${j}`} label={o.dosyaAdi} size="small"
            icon={onOrnekIndir ? <DownloadIcon fontSize="small" /> : undefined}
            onClick={onOrnekIndir ? () => onOrnekIndir(e, i, j, o) : undefined}
            onDelete={kilitli ? undefined : () => alan(i, 'ornekDosyalar', ornekDosyalari(e).filter((_, k) => j !== k))} />)}
        </Stack>
      </Box>)}
    </Stack>
    {hata && <Alert severity="error" sx={{ mt: 1 }}>{hata}</Alert>}
  </Box>;
}
