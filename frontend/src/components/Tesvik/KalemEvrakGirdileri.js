import React, { useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, Grid, Typography } from '@mui/material';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import { uzantiUygun } from '../../utils/yuklemeTurleri';
import { BEYANNAME_EVRAK_TURLERI, FATURA_EVRAK_TURLERI } from './KalemEvrakPaneli';

export const BEYANNAME_ACIKLAMALARI = {
  icerik: 'Beyannamedeki ilgili kalemin “Eşya Tanımı” veya “Ticari Tanımı” yazılmalıdır.',
  tutar: 'Beyannamedeki ilgili kalemin mal bedeli yazılmalıdır.'
};

const DOSYA_SINIRI = 6;
const BOYUT_SINIRI = 10 * 1024 * 1024;
const zorunluTur = (tur, ithal, finansalKiralamaMi) => !tur.istegeBagli && !(finansalKiralamaMi && !ithal && tur.tur === 'fatura_xml');
const turler = (ithal) => ithal ? BEYANNAME_EVRAK_TURLERI : FATURA_EVRAK_TURLERI;

export function eksikEvrakMesaji({ ithal = false, finansalKiralamaMi = false, dosyalar = {}, evraklar = [] } = {}) {
  const eksikler = turler(ithal).filter((tip) => (
    zorunluTur(tip, ithal, finansalKiralamaMi) && !(dosyalar[tip.alan]?.length) && !(evraklar || []).some((evrak) => evrak.tur === tip.tur)
  ));
  return eksikler.length ? `Eksik evraklar: ${eksikler.map(({ etiket }) => etiket).join(', ')} yükleyin.` : '';
}

export function evrakliFormData(veri, dosyalar = {}) {
  const form = new FormData();
  form.append('veri', JSON.stringify(veri));
  [...FATURA_EVRAK_TURLERI, ...BEYANNAME_EVRAK_TURLERI]
    .filter(({ alan }, i, hepsi) => hepsi.findIndex((tur) => tur.alan === alan) === i)
    .forEach(({ alan }) => (dosyalar[alan] || []).forEach((dosya) => form.append(alan, dosya)));
  return form;
}

export default function KalemEvrakGirdileri({ ithal = false, zorunlu = true, finansalKiralamaMi = false, onFinansalKiralamaChange, dosyalar = {}, onChange, disabled = false, evraklar = [] }) {
  const [hata, setHata] = useState('');
  const adet = Object.values(dosyalar).reduce((toplam, liste) => toplam + liste.length, 0);
  const sec = (tur, event) => {
    const secilen = Array.from(event.target.files || []);
    event.target.value = '';
    if (disabled || !secilen.length) return;
    if (adet + secilen.length > DOSYA_SINIRI) {
      setHata(`Bir seferde en fazla ${DOSYA_SINIRI} dosya yükleyebilirsiniz.`);
      return;
    }
    if (secilen.some((dosya) => !uzantiUygun(dosya.name, tur.uzanti))) {
      setHata(`${tur.etiket} için ${tur.uzanti.toUpperCase().replace(',', ' veya ')} dosyası seçin.`);
      return;
    }
    const buyuk = secilen.find((dosya) => dosya.size > BOYUT_SINIRI);
    if (buyuk) {
      setHata(`${buyuk.name} 10 MB sınırını aşıyor.`);
      return;
    }
    setHata('');
    onChange({ ...dosyalar, [tur.alan]: [...(dosyalar[tur.alan] || []), ...secilen] });
  };

  return <Box component="section" aria-label="Kalem evrakları" sx={{ mt: 2 }}>
    <Typography variant="subtitle2" fontWeight={700}>{zorunlu ? 'Zorunlu Evraklar' : 'Evraklar (isteğe bağlı)'}</Typography>
    <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
      {!zorunlu ? 'Evrak eklemeden de kaydedebilirsiniz.' : finansalKiralamaMi && !ithal
        ? 'Finansal kiralamada Fatura PDF ve Yevmiye Kayıt PDF gerekir. Fatura XML isteğe bağlıdır.'
        : 'Her zorunlu evrak türü için en az bir dosya ekleyin.'}
      {zorunlu && ' Kayıtlı evraklar geçerlidir. ZIP ve RAR ekleri isteğe bağlıdır.'} Her tür için birden fazla dosya seçebilirsiniz. Bir seferde en fazla 6 dosya, dosya başına 10 MB.
    </Typography>
    <Grid container spacing={1}>
      {turler(ithal).map((tur) => {
        const kayitli = (evraklar || []).filter((evrak) => evrak.tur === tur.tur);
        const secilen = dosyalar[tur.alan] || [];
        const gerekli = zorunlu && zorunluTur(tur, ithal, finansalKiralamaMi);
        return <Grid item xs={12} sm={6} md={3} key={tur.alan}>
          <Button component="label" variant="outlined" size="small" startIcon={<AttachFileIcon />} disabled={disabled}>
            {tur.etiket}
            <input hidden type="file" multiple accept={tur.uzanti} aria-label={tur.etiket}
              aria-required={gerekli && !kayitli.length} disabled={disabled} onChange={(event) => sec(tur, event)} />
          </Button>
          <Typography variant="caption" display="block" color={kayitli.length || secilen.length ? 'success.main' : 'text.secondary'}>
            {kayitli.length ? `${kayitli.length} kayıtlı` : secilen.length ? `${secilen.length} seçildi` : gerekli ? 'Dosya seçilmesi gerekiyor' : 'İsteğe bağlı'}
          </Typography>
          {!ithal && tur.tur === 'fatura_xml' && onFinansalKiralamaChange && <FormControlLabel
            control={<Checkbox size="small" checked={finansalKiralamaMi} disabled={disabled}
              onChange={(event) => onFinansalKiralamaChange(event.target.checked)} />}
            label={<Typography variant="caption">Finansal Kiralama İse</Typography>} sx={{ ml: -1, mr: 0 }} />}
          {!!kayitli.length && <Box component="ul" aria-label={`${tur.etiket} kayıtlı dosyalar`} sx={{ m: 0, pl: 2 }}>
            {kayitli.map((evrak, i) => <Typography component="li" variant="caption" key={evrak._id || i}
              sx={{ overflowWrap: 'anywhere' }}>{evrak.dosyaAdi || tur.etiket}</Typography>)}
          </Box>}
          {secilen.map((dosya, i) => <Chip key={`${dosya.name}:${i}`} size="small" label={dosya.name}
            sx={{ mt: 0.5, mr: 0.5, maxWidth: '100%' }} onDelete={disabled ? undefined : () => {
              setHata('');
              onChange({ ...dosyalar, [tur.alan]: secilen.filter((_, indeks) => indeks !== i) });
            }} />)}
        </Grid>;
      })}
    </Grid>
    {hata && <Alert severity="error" sx={{ mt: 1 }}>{hata}</Alert>}
  </Box>;
}
