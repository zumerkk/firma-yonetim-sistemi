import React from 'react';
import { MenuItem, TextField } from '@mui/material';

export default function SayfaBoyutuSecici({ value, onChange }) {
  return (
    <TextField
      select
      fullWidth
      label="Sayfa başına kayıt"
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      {[25, 50, 100].map((adet) => (
        <MenuItem key={adet} value={adet}>{adet}</MenuItem>
      ))}
    </TextField>
  );
}
