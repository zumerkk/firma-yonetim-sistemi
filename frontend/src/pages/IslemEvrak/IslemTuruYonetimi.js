// 🗂️ İŞLEM TÜRÜ YÖNETİMİ - /islem-evrak/turler
// Müşteri: "bu işlem türlerine kendimiz ekleme yapamıyoruz gibi"
// Backend CRUD'u (POST/PUT/DELETE /api/islem-evrak/turler) baştan vardı ama arayüzü yoktu;
// yeni bir işlem türü ancak seed ile eklenebiliyordu. Bu ekran o boşluğu kapatır.
//
// Yapı: solda tür listesi, sağda seçili türün editörü.
// Bir tür "varyantlı" (Şahıs/Şirket gibi) ya da "varyantsız" olabilir:
//   • varyant varsa evrak listesi ve mail metni varyant bazında tutulur
//   • varyant yoksa türün kendi listesi/metni kullanılır (IslemTuru.varyantCoz mantığı)

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EVRAK_ACCEPT } from '../../utils/yuklemeTurleri';
import { useNavigate } from 'react-router-dom';
import {
  Box, Paper, Typography, Stack, Button, TextField, Chip, IconButton, Tooltip,
  MenuItem, Snackbar, Alert, Divider, List, ListItemButton, ListItemText,
  Accordion, AccordionSummary, AccordionDetails, Checkbox, FormControlLabel, CircularProgress
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DownloadIcon from '@mui/icons-material/Download';
import LayoutWrapper from '../../components/Layout/LayoutWrapper';
import svc from '../../services/islemEvrakService';
import { tasi } from '../../utils/dizi';
import { ornekDosyalari } from '../../utils/islemEvrakOrnekleri';
import useSurukleSirala from '../../hooks/useSurukleSirala';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { hataMesaji } from '../../utils/hataMesaji';
import YerTutucuCubugu from '../../components/YerTutucuCubugu';

// Mail gövdesinde kullanılabilecek yer tutucular (islemEvrakService.mailOlustur ile aynı liste)
const PLACEHOLDERLAR = ['{firmaAdi}', '{islemAdi}', '{varyant}', '{belgeNo}', '{evrakListesi}', '{uploadLink}', '{formLink}', '{imza}'];

// Konu satırına UYGUN olanlar. Gövdedekilerin tamamını buraya koymak yanlış
// olurdu: {evrakListesi} numaralı ÇOK SATIRLI bir liste, {uploadLink} ve
// {formLink} uzun URL'ler, {imza} kurum imzası — hiçbiri konu satırında iş
// görmez, konuyu bozar. Konuda anlamlı olan yalnız kısa kimlik alanları.
const KONU_PLACEHOLDERLARI = ['{firmaAdi}', '{islemAdi}', '{varyant}', '{belgeNo}'];

const bosEvrak = () => ({ ad: '', aciklama: '', zorunlu: true });
const bosVaryant = () => ({ kod: '', ad: '', mailKonusu: '', mailGovdesi: '', istenenEvraklar: [] });
const bosTur = () => ({
  _id: null, ad: '', aciklama: '', mailKonusu: '', mailGovdesi: '',
  googleFormUrl: '', googleFormAlanlari: [],
  istenenEvraklar: [], sorular: [], varyantlar: [], aktif: true, siraNo: 0
});

// Google Form ön-dolgusunda kullanılabilecek firma bilgileri
const FORM_KAYNAKLARI = [
  { deger: 'firmaAdi', etiket: 'Firma Adı' },
  { deger: 'vergiNoTC', etiket: 'Vergi No / TC' },
  { deger: 'firmaEmail', etiket: 'Firma E-postası' },
  { deger: 'islemAdi', etiket: 'İşlem Adı' }
];

// Türkçe karakterleri sadeleştirip kod üretir (backend de aynı kuralı uyguluyor)
const kodTuret = (metin) => String(metin || '').toLowerCase()
  .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
  .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

// ── Evrak listesi editörü (hem tür hem varyant seviyesinde kullanılır)
//
// `turId` / `varyantKod` yalnızca İNDİRME için gerekir: sunucu örneği kayıtlı
// türden okur. Yükleme türden bağımsız çalışır, o yüzden tür henüz hiç
// kaydedilmemişken de örnek eklenebilir — indirme ise kaydettikten sonra açılır.
const EvrakListesiEditoru = ({
  evraklar, onChange, baslik, sorular = [], turId = null, turAd = '', varyantKod = '', onDurum, onYuklemeDurumu, indirmeKilitli = false
}) => {
  // Müşteri: "yeni evrak ekleyince en alta ekliyor 30 kere yukarı oka tıklamamız
  // gerekiyor" — satırlar artık sürüklenebiliyor.
  const { satirProps } = useSurukleSirala(evraklar, onChange);
  const [ornekYukleniyor, setOrnekYukleniyor] = useState(false);
  return (
  <Box>
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
      <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569' }}>
        {baslik} ({evraklar.length})
      </Typography>
      <Button size="small" startIcon={<AddIcon />} onClick={() => onChange([...evraklar, bosEvrak()])}>
        Evrak Ekle
      </Button>
    </Stack>

    {evraklar.length === 0 && (
      <Typography variant="caption" color="text.secondary">
        Henüz evrak eklenmedi.
      </Typography>
    )}

    <Stack spacing={1}>
      {evraklar.map((e, i) => (
        <Box
          key={i}
          {...satirProps(i)}
          sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}
        >
          {/* Müşteri: "istenen evrakları sıralayabilelim önem sırasına vs göre."
              Sıra = dizi sırası; mail listesi de aynı sırayla numaralanıyor.
              Satırın tamamı sürüklenebilir; oklar klavye/ince ayar için duruyor. */}
          <Tooltip title="Sürükleyip bırakarak taşıyın">
            <DragIndicatorIcon data-surukle-tutamak sx={{ fontSize: 16, mt: 1.2, color: '#94a3b8', cursor: 'grab' }} />
          </Tooltip>
          <Typography variant="caption" sx={{ mt: 1.2, minWidth: 18, textAlign: 'right', color: '#94a3b8', fontWeight: 700 }}>
            {i + 1}.
          </Typography>
          <Stack direction="row" spacing={0} alignItems="center" sx={{ mt: 0.4 }}>
            <Tooltip title="Yukarı taşı">
              <span>
                <IconButton size="small" disabled={i === 0} onClick={() => onChange(tasi(evraklar, i, -1))} sx={{ p: 0.25 }}>
                  <ArrowUpwardIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Aşağı taşı">
              <span>
                <IconButton size="small" disabled={i === evraklar.length - 1} onClick={() => onChange(tasi(evraklar, i, 1))} sx={{ p: 0.25 }}>
                  <ArrowDownwardIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
          <TextField
            size="small" label="Evrak adı" value={e.ad || ''} sx={{ flex: '1 1 220px' }}
            onChange={(ev) => onChange(evraklar.map((x, j) => (j === i ? { ...x, ad: ev.target.value } : x)))}
          />
          <TextField
            size="small" label="Açıklama" value={e.aciklama || ''} sx={{ flex: '2 1 280px' }}
            onChange={(ev) => onChange(evraklar.map((x, j) => (j === i ? { ...x, aciklama: ev.target.value } : x)))}
          />
          <FormControlLabel
            sx={{ mr: 0 }}
            control={
              <Checkbox
                size="small" checked={e.zorunlu !== false}
                onChange={(ev) => onChange(evraklar.map((x, j) => (j === i ? { ...x, zorunlu: ev.target.checked } : x)))}
              />
            }
            label={<Typography variant="caption">Mailde iste</Typography>}
          />
          {/* 🔀 Koşul: soru tanımlıysa bu evrak yalnızca ilgili cevapta istenir.
              Soru yoksa seçici hiç görünmez — mevcut şablonlar aynen çalışır. */}
          {sorular.length > 0 && (
            <TextField
              select size="small" label="Koşul" sx={{ flex: '1 1 240px' }}
              value={e.kosulSoruId && e.kosulDeger ? `${e.kosulSoruId}|${e.kosulDeger}` : ''}
              onChange={(ev) => {
                const [soruId, deger] = String(ev.target.value || '').split('|');
                onChange(evraklar.map((x, j) => (j === i
                  ? { ...x, kosulSoruId: soruId || '', kosulDeger: deger || '' }
                  : x)));
              }}
            >
              <MenuItem value=""><em>Her zaman istenir</em></MenuItem>
              {sorular.flatMap((soru) => ['EVET', 'HAYIR'].map((d) => (
                <MenuItem key={`${soru.id}|${d}`} value={`${soru.id}|${d}`}>
                  {`${(soru.metin || '').slice(0, 45)}${(soru.metin || '').length > 45 ? '…' : ''} → ${d}`}
                </MenuItem>
              )))}
            </TextField>
          )}
          {/* 📎 Örnek/şablon dosya — müşteri: "örnekleri de işlem türleri kısmından
              yükleyip kaydedebilelim". Yükleme yalnızca künyeyi satıra yazar;
              kalıcı olması için türü kaydetmek gerekir (uyarıyı orada veriyoruz). */}
          <Stack spacing={0.5} sx={{ mt: 0.4 }}>
            <Tooltip title="Bu evraka bir veya birden fazla örnek/şablon ekleyin">
              <Button component="label" size="small" disabled={ornekYukleniyor}
                variant={ornekDosyalari(e).length ? 'contained' : 'outlined'}
                color={ornekDosyalari(e).length ? 'success' : 'primary'}
                startIcon={<AttachFileIcon sx={{ fontSize: 16 }} />}>
                {ornekDosyalari(e).length ? `Örnek (${ornekDosyalari(e).length}) +` : 'Örnek'}
                <input type="file" accept={EVRAK_ACCEPT} hidden multiple aria-label={`${e.ad || 'Yeni evrak'} örnek ekle`}
                  onChange={async (ev) => {
                    const files = Array.from(ev.target.files || []);
                    ev.target.value = '';
                    if (!files.length) return;
                    const eklenenler = [];
                    setOrnekYukleniyor(true);
                    onYuklemeDurumu?.(true);
                    try {
                      for (const file of files) {
                        const fd = new FormData();
                        fd.append('turAd', turAd || '');
                        fd.append('dosyalar', file);
                        eklenenler.push(await svc.turOrnekYukle(fd));
                      }
                      onDurum?.('Örnekler yüklendi — kalıcı olması için Kaydet’e basın.', 'info');
                    } catch (err) {
                      onDurum?.(err?.response?.data?.message || 'Örnek dosya yüklenemedi', 'error');
                    } finally {
                      if (eklenenler.length) {
                        onChange(evraklar.map((x, j) => (j === i
                          ? { ...x, ornekDosyalar: [...ornekDosyalari(x), ...eklenenler] } : x)));
                      }
                      setOrnekYukleniyor(false);
                      onYuklemeDurumu?.(false);
                    }
                  }} />
              </Button>
            </Tooltip>
            <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap">
              {ornekDosyalari(e).map((o, ornek) => (
                <Chip key={`${o.filePath || o.fileUrl || o.dosyaAdi}-${ornek}`} size="small" label={o.dosyaAdi}
                  title={indirmeKilitli ? 'İndirmek için önce değişiklikleri kaydedin.' : 'Örneği indir'}
              deleteIcon={<DeleteOutlineIcon aria-label={`${o.dosyaAdi} örneğini kaldır`} />}
                  icon={turId && !indirmeKilitli ? <DownloadIcon sx={{ fontSize: 16 }} /> : undefined}
                  onClick={turId && !indirmeKilitli ? async () => {
                    try {
                      const res = await svc.turOrnekIndir(turId, { varyant: varyantKod, i, ornek });
                      const url = window.URL.createObjectURL(new Blob([res.data]));
                      const a = document.createElement('a');
                      a.href = url; a.download = o.dosyaAdi || 'ornek';
                      document.body.appendChild(a); a.click(); a.remove();
                      window.URL.revokeObjectURL(url);
                    } catch (err) {
                      onDurum?.(await hataMesaji(err, 'Örnek indirilemedi. Önce değişiklikleri kaydedin.'), 'error');
                    }
                  } : undefined}
                  onDelete={ornekYukleniyor ? undefined : () => onChange(evraklar.map((x, j) => (j === i
                    ? { ...x, ornekDosyalar: ornekDosyalari(x).filter((_, k) => k !== ornek) } : x)))} />
              ))}
            </Stack>
          </Stack>
          <Tooltip title="Satırı sil">
            <IconButton size="small" color="error" onClick={() => onChange(evraklar.filter((_, j) => j !== i))}>
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ))}
    </Stack>
  </Box>
  );
};

const IslemTuruYonetimi = () => {
  const navigate = useNavigate();
  const [turler, setTurler] = useState([]);
  const [seciliId, setSeciliId] = useState(null);
  const [form, setForm] = useState(bosTur());
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [ornekYukleniyor, setOrnekYukleniyor] = useState(false);
  const ornekYukleniyorRef = useRef(false);
  const turYuklemeIdRef = useRef(0);
  const [kayitliForm, setKayitliForm] = useState(null);
  const kaydedilmemis = JSON.stringify(form) !== JSON.stringify(kayitliForm);
  const yuklemeDurumu = useCallback((yukleniyor) => {
    ornekYukleniyorRef.current = yukleniyor;
    // Daha önce başlatılmış tür GET yanıtları yükleme tamamlanınca da eski formu ezemez.
    if (yukleniyor) turYuklemeIdRef.current += 1;
    setOrnekYukleniyor(yukleniyor);
  }, []);
  const [snack, setSnack] = useState(null);
  const duzenlemeKilitli = ornekYukleniyor || !!busy;

  const notify = (message, severity = 'success') => setSnack({ message, severity });
  const errMsg = (e) => e?.response?.data?.message || e?.message || 'İşlem başarısız';

  const listeyiYukle = useCallback(async (secilecekId) => {
    if (ornekYukleniyorRef.current) return;
    const yuklemeId = ++turYuklemeIdRef.current;
    setLoading(true);
    try {
      // hepsi=1 → pasifleştirilmiş türler de görünsün (tekrar aktifleştirilebilsinler)
      const d = await svc.turler({ hepsi: '1' });
      if (yuklemeId !== turYuklemeIdRef.current || ornekYukleniyorRef.current) return;
      setTurler(d || []);
      const hedef = secilecekId || (d && d[0]?._id) || null;
      if (hedef) {
        const tam = await svc.turDetay(hedef);
        if (yuklemeId !== turYuklemeIdRef.current || ornekYukleniyorRef.current) return;
        setSeciliId(hedef);
        setForm({ ...bosTur(), ...tam });
        setKayitliForm({ ...bosTur(), ...tam });
      }
    } catch (e) { notify(errMsg(e), 'error'); } finally { setLoading(false); }
  }, []);

  useEffect(() => { listeyiYukle(); }, [listeyiYukle]);

  const turSec = async (id) => {
    if (ornekYukleniyorRef.current) return;
    const yuklemeId = ++turYuklemeIdRef.current;
    try {
      const tam = await svc.turDetay(id);
      if (yuklemeId !== turYuklemeIdRef.current || ornekYukleniyorRef.current) return;
      setSeciliId(id);
      setForm({ ...bosTur(), ...tam });
      setKayitliForm({ ...bosTur(), ...tam });
    } catch (e) { notify(errMsg(e), 'error'); }
  };

  const yeniTur = () => { if (ornekYukleniyorRef.current) return; setSeciliId(null); setForm(bosTur()); setKayitliForm(null); };

  const alan = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  // Yer tutucu rozetleri imleç konumuna eklerken hedef alanın DOM referansı gerekiyor.
  // Ana gövde için tek ref, varyantlar için index bazlı bir harita tutuluyor.
  const govdeRef = useRef(null);
  const konuRef = useRef(null);
  const varyantKonuRefleri = useRef({});
  const varyantGovdeRefleri = useRef({});

  const kaydet = async () => {
    if (ornekYukleniyorRef.current) return;
    if (!String(form.ad || '').trim()) { notify('İşlem adı zorunludur.', 'warning'); return; }
    // Varyant kodları benzersiz ve dolu olmalı — varyantCoz koda göre eşleşme yapıyor
    const kodlar = (form.varyantlar || []).map((v) => v.kod);
    if (kodlar.some((k) => !String(k || '').trim())) { notify('Her varyantın kodu olmalı.', 'warning'); return; }
    if (new Set(kodlar).size !== kodlar.length) { notify('Varyant kodları benzersiz olmalı.', 'warning'); return; }

    setBusy('kaydet');
    try {
      const govde = {
        ad: form.ad, aciklama: form.aciklama,
        mailKonusu: form.mailKonusu, mailGovdesi: form.mailGovdesi,
        googleFormUrl: form.googleFormUrl || '',
        googleFormAlanlari: (form.googleFormAlanlari || []).filter((a) => String(a.entryId || '').trim()),
        istenenEvraklar: form.istenenEvraklar, sorular: form.sorular || [], varyantlar: form.varyantlar,
        aktif: form.aktif !== false, siraNo: Number(form.siraNo) || 0
      };
      const kayit = seciliId
        ? await svc.turGuncelle(seciliId, govde)
        : await svc.turOlustur({ ...govde, kod: kodTuret(form.ad) });
      notify(seciliId ? 'İşlem türü güncellendi' : 'İşlem türü oluşturuldu');
      await listeyiYukle(kayit?._id || seciliId);
    } catch (e) { notify(errMsg(e), 'error'); } finally { setBusy(''); }
  };

  const sil = async () => {
    if (ornekYukleniyorRef.current) return;
    if (!seciliId) return;
    if (!window.confirm('Bu işlem türü silinecek. Taleplerde kullanılıyorsa silinmez, pasifleştirilir. Devam edilsin mi?')) return;
    setBusy('sil');
    try {
      const r = await svc.turSil(seciliId);
      notify(r?.message || 'İşlem türü silindi');
      setSeciliId(null); setForm(bosTur());
      await listeyiYukle();
    } catch (e) { notify(errMsg(e), 'error'); } finally { setBusy(''); }
  };

  // Varyant yardımcıları
  const varyantDegistir = (i, yama) =>
    alan('varyantlar', form.varyantlar.map((v, j) => (j === i ? { ...v, ...yama } : v)));

  const varyantEkle = () => alan('varyantlar', [...(form.varyantlar || []), bosVaryant()]);
  const varyantSil = (i) => alan('varyantlar', form.varyantlar.filter((_, j) => j !== i));

  // Türün kendi evrak listesini varyanta kopyala (sıfırdan yazmak yerine)
  const varyantaKopyala = (i) =>
    varyantDegistir(i, { istenenEvraklar: (form.istenenEvraklar || []).map((e) => ({ ...e })) });

  return (
    <LayoutWrapper>
      <Box component="fieldset" disabled={duzenlemeKilitli} inert={duzenlemeKilitli ? '' : undefined} aria-busy={duzenlemeKilitli}
        sx={{ p: { xs: 2, md: 3 }, m: 0, border: 0, minWidth: 0, pointerEvents: duzenlemeKilitli ? 'none' : undefined }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
          <IconButton onClick={() => navigate('/islem-evrak')}><ArrowBackIcon /></IconButton>
          <Box sx={{ flex: 1 }}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>İşlem Türü Yönetimi</Typography>
            <Typography variant="caption" color="text.secondary">
              Talep açarken seçilecek işlem türlerini, istenen evrakları ve mail şablonlarını burada tanımlarsın.
            </Typography>
          </Box>
          <Button variant="outlined" startIcon={<AddIcon />} onClick={yeniTur}>Yeni Tür</Button>
        </Stack>

        {loading && <CircularProgress size={22} sx={{ mb: 2 }} />}
        {ornekYukleniyor && <Alert severity="info" sx={{ mb: 2 }}>Örnek dosyalar yükleniyor. Yükleme tamamlandıktan sonra düzenlemeye devam edebilirsiniz.</Alert>}

        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: { xs: 'wrap', md: 'nowrap' } }}>
          {/* Sol: tür listesi */}
          <Paper sx={{ p: 1, width: { xs: '100%', md: 260 }, flexShrink: 0 }}>
            <List dense disablePadding>
              {turler.map((t) => (
                <ListItemButton
                  key={t._id} disabled={duzenlemeKilitli} selected={t._id === seciliId} onClick={() => turSec(t._id)}
                  sx={{ mb: 0.5 }}
                >
                  <ListItemText
                    primary={t.ad}
                    secondary={`${(t.varyantlar || []).length} varyant · ${(t.istenenEvraklar || []).length} evrak`}
                    primaryTypographyProps={{ fontWeight: 600, fontSize: '0.85rem' }}
                    secondaryTypographyProps={{ fontSize: '0.7rem' }}
                  />
                  {t.aktif === false && <Chip size="small" label="Pasif" sx={{ height: 18, fontSize: '0.6rem' }} />}
                </ListItemButton>
              ))}
              {turler.length === 0 && !loading && (
                <Typography variant="caption" sx={{ p: 1, display: 'block' }} color="text.secondary">
                  Henüz işlem türü yok. "Yeni Tür" ile ekle.
                </Typography>
              )}
            </List>
          </Paper>

          {/* Sağ: editör */}
          <Paper sx={{ p: 2, flex: 1, minWidth: 0 }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                {seciliId ? 'Türü Düzenle' : 'Yeni İşlem Türü'}
              </Typography>
              <Stack direction="row" spacing={1}>
                {seciliId && (
                  <Button size="small" color="error" startIcon={<DeleteOutlineIcon />}
                    onClick={sil} disabled={ornekYukleniyor || busy === 'sil'}>Sil</Button>
                )}
                <Button size="small" variant="contained" startIcon={<SaveIcon />}
                  onClick={kaydet} disabled={ornekYukleniyor || busy === 'kaydet'}>Kaydet</Button>
              </Stack>
            </Stack>

            <Stack spacing={2}>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <TextField size="small" label="İşlem Adı" value={form.ad}
                  onChange={(e) => alan('ad', e.target.value)} sx={{ flex: '2 1 260px' }} required />
                <TextField size="small" label="Sıra No" type="number" value={form.siraNo}
                  onChange={(e) => alan('siraNo', e.target.value)} sx={{ width: 110 }} />
                <TextField size="small" select label="Durum" value={form.aktif !== false ? '1' : '0'}
                  onChange={(e) => alan('aktif', e.target.value === '1')} sx={{ width: 130 }}>
                  <MenuItem value="1">Aktif</MenuItem>
                  <MenuItem value="0">Pasif</MenuItem>
                </TextField>
              </Stack>

              <TextField size="small" label="Açıklama" value={form.aciklama}
                onChange={(e) => alan('aciklama', e.target.value)} fullWidth />

              <Divider />

              {/* Varsayılan (varyantsız) tanım */}
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569' }}>
                VARSAYILAN TANIM — varyant seçilmediğinde bu kullanılır
              </Typography>
              {/* 🔀 EVET/HAYIR soruları — talep açılırken sorulur, evrak listesini daraltır.
                  Liste BOŞSA sihirbaz hiç çıkmaz ve talep bugünkü gibi düz listeyle açılır;
                  özelliği kapatmanın en hızlı yolu buradaki soruları silmektir. */}
              <Box sx={{ border: '1px dashed #cbd5e1', p: 1.5 }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
                  <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569' }}>
                    EVET/HAYIR Soruları ({(form.sorular || []).length})
                  </Typography>
                  <Button size="small" startIcon={<AddIcon />} onClick={() => alan('sorular', [
                    ...(form.sorular || []),
                    { id: `s${Date.now().toString(36)}`, metin: '', siraNo: (form.sorular || []).length }
                  ])}>Soru Ekle</Button>
                </Stack>
                {(form.sorular || []).length === 0 ? (
                  <Typography variant="caption" color="text.secondary">
                    Soru yok — talep açılırken tüm evraklar doğrudan listelenir (mevcut davranış).
                  </Typography>
                ) : (
                  <Stack spacing={1}>
                    {(form.sorular || []).map((soru, i) => (
                      <Box key={soru.id} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                        <TextField
                          size="small" fullWidth label={`Soru ${i + 1}`} value={soru.metin || ''}
                          placeholder="ör. Yatırım komple yeni değil, mevcut tesiste geliştirme mi?"
                          onChange={(e) => alan('sorular', form.sorular.map((x, j) =>
                            (j === i ? { ...x, metin: e.target.value } : x)))}
                        />
                        <Tooltip title="Soruyu sil — bu soruya bağlı evraklar tekrar 'her zaman istenir' olur">
                          <IconButton size="small" color="error" onClick={() => {
                            const kalkan = form.sorular[i].id;
                            alan('sorular', form.sorular.filter((_, j) => j !== i));
                            // Askıda koşul bırakmayalım: silinen soruya bağlı evrakların koşulu temizlenir
                            const temizle = (liste) => (liste || []).map((e) => (e.kosulSoruId === kalkan
                              ? { ...e, kosulSoruId: '', kosulDeger: '' } : e));
                            setForm((p) => ({
                              ...p,
                              istenenEvraklar: temizle(p.istenenEvraklar),
                              varyantlar: (p.varyantlar || []).map((v) => ({ ...v, istenenEvraklar: temizle(v.istenenEvraklar) }))
                            }));
                          }}><DeleteOutlineIcon fontSize="small" /></IconButton>
                        </Tooltip>
                      </Box>
                    ))}
                  </Stack>
                )}
              </Box>

              {/* Konu şablonu da yer tutucu çözüyor (islemEvrakService.mailOlustur →
                  engine.render(sablon.mailKonusu ...)), ama rozet çubuğu yalnız
                  gövdede vardı; konuyu elle yazmak gerekiyordu. */}
              <Box>
                <TextField size="small" label="Mail Konusu" value={form.mailKonusu}
                  inputRef={konuRef}
                  onChange={(e) => alan('mailKonusu', e.target.value)} fullWidth />
                <YerTutucuCubugu
                  placeholders={KONU_PLACEHOLDERLARI}
                  inputRef={konuRef}
                  deger={form.mailKonusu || ''}
                  onChange={(v) => alan('mailKonusu', v)}
                />
              </Box>
              <Box>
                <TextField size="small" label="Mail Gövdesi" value={form.mailGovdesi}
                  inputRef={govdeRef}
                  onChange={(e) => alan('mailGovdesi', e.target.value)} fullWidth multiline minRows={6}
                  helperText="Rozete tıklayınca imlecin bulunduğu yere eklenir." />
                <YerTutucuCubugu
                  placeholders={PLACEHOLDERLAR}
                  inputRef={govdeRef}
                  deger={form.mailGovdesi || ''}
                  onChange={(v) => alan('mailGovdesi', v)}
                />
              </Box>

              {/* 🔗 Google Form — müşteri: "Google Forms linkini koyabilirsek ek gibi
                  çok iyi olur ... otomatik olarak ilişkin firmaya ait olsun."
                  Firma başına ayrı form açmak yerine tek form kullanılır; mail'e giden
                  {formLink} her firma için ön-doldurulmuş üretilir, böylece e-tabloya
                  düşen yanıt satırında firma bilgisi hazır gelir. */}
              <Box sx={{ border: '1px dashed #cbd5e1', p: 1.5 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                  Google Form Bağlantısı (opsiyonel)
                </Typography>
                <TextField
                  size="small" label="Form Linki" fullWidth
                  value={form.googleFormUrl || ''}
                  onChange={(e) => alan('googleFormUrl', e.target.value)}
                  placeholder="https://docs.google.com/forms/d/e/.../viewform"
                  helperText="Boş bırakılırsa {formLink} yazan SATIRIN TAMAMI mailden düşer — bu yüzden onu kendi satırına yazın."
                />

                {!!String(form.googleFormUrl || '').trim() && (
                  <Box sx={{ mt: 1.5 }}>
                    <Typography variant="caption" sx={{ color: '#64748b', display: 'block', mb: 1 }}>
                      Ön dolgu alanları — Google Forms'ta <b>⋮ → Ön doldurulmuş bağlantı al</b> deyip
                      örnek bir yanıt kaydedin; çıkan adresteki <code>entry.123456</code> anahtarlarını
                      buraya girin. Her firmaya o firmanın bilgisiyle dolu link gider.
                    </Typography>
                    <Stack spacing={1}>
                      {(form.googleFormAlanlari || []).map((a, i) => (
                        <Stack key={i} direction="row" spacing={1} alignItems="center">
                          <TextField
                            size="small" label="Alan anahtarı" sx={{ flex: 1 }}
                            value={a.entryId || ''} placeholder="entry.1234567890"
                            onChange={(e) => {
                              const yeni = [...(form.googleFormAlanlari || [])];
                              yeni[i] = { ...yeni[i], entryId: e.target.value };
                              alan('googleFormAlanlari', yeni);
                            }}
                          />
                          <TextField
                            size="small" select label="Doldurulacak bilgi" sx={{ width: 190 }}
                            value={a.kaynak || 'firmaAdi'}
                            onChange={(e) => {
                              const yeni = [...(form.googleFormAlanlari || [])];
                              yeni[i] = { ...yeni[i], kaynak: e.target.value };
                              alan('googleFormAlanlari', yeni);
                            }}
                          >
                            {FORM_KAYNAKLARI.map((k) => (
                              <MenuItem key={k.deger} value={k.deger}>{k.etiket}</MenuItem>
                            ))}
                          </TextField>
                          <Tooltip title="Kaldır">
                            <IconButton size="small" onClick={() => alan('googleFormAlanlari',
                              (form.googleFormAlanlari || []).filter((_, j) => j !== i))}>
                              <DeleteOutlineIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      ))}
                    </Stack>
                    <Button size="small" startIcon={<AddIcon />} sx={{ mt: 1 }}
                      onClick={() => alan('googleFormAlanlari',
                        [...(form.googleFormAlanlari || []), { entryId: '', kaynak: 'firmaAdi' }])}>
                      Alan Ekle
                    </Button>
                  </Box>
                )}
              </Box>
              <EvrakListesiEditoru
                baslik="İstenen Evraklar (varsayılan)"
                evraklar={form.istenenEvraklar || []}
                sorular={form.sorular || []}
                turId={seciliId}
                turAd={form.ad}
                onDurum={notify}
                onYuklemeDurumu={yuklemeDurumu}
                indirmeKilitli={kaydedilmemis}
                onChange={(v) => alan('istenenEvraklar', v)}
              />

              <Divider />

              {/* Varyantlar */}
              <Stack direction="row" alignItems="center" justifyContent="space-between">
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569' }}>
                  VARYANTLAR — ör. Şahıs / Şirket ({(form.varyantlar || []).length})
                </Typography>
                <Button size="small" startIcon={<AddIcon />} onClick={varyantEkle}>Varyant Ekle</Button>
              </Stack>

              {(form.varyantlar || []).map((v, i) => (
                <Accordion key={i} defaultExpanded={!v.ad} disableGutters>
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {v.ad || 'Yeni varyant'}
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                        {(v.istenenEvraklar || []).length} evrak
                      </Typography>
                    </Typography>
                  </AccordionSummary>
                  <AccordionDetails>
                    <Stack spacing={2}>
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        <TextField size="small" label="Varyant Adı" value={v.ad || ''} sx={{ flex: '1 1 180px' }}
                          onChange={(e) => varyantDegistir(i, {
                            ad: e.target.value,
                            // Kod boşken addan türet; kullanıcı elle yazdıysa dokunma
                            kod: v.kod ? v.kod : kodTuret(e.target.value)
                          })} />
                        <TextField size="small" label="Kod" value={v.kod || ''} sx={{ flex: '1 1 140px' }}
                          onChange={(e) => varyantDegistir(i, { kod: e.target.value })}
                          helperText="Benzersiz, boşluksuz (ör. sahis)" />
                        <Tooltip title="Varsayılan evrak listesini bu varyanta kopyala">
                          <span>
                            <Button size="small" startIcon={<ContentCopyIcon />} onClick={() => varyantaKopyala(i)}>
                              Listeyi Kopyala
                            </Button>
                          </span>
                        </Tooltip>
                        <Tooltip title="Varyantı sil">
                          <IconButton size="small" color="error" onClick={() => varyantSil(i)}>
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>

                      <Box>
                        <TextField size="small" label="Mail Konusu (boşsa varsayılan kullanılır)"
                          value={v.mailKonusu || ''} fullWidth
                          inputRef={(el) => { varyantKonuRefleri.current[i] = el; }}
                          onChange={(e) => varyantDegistir(i, { mailKonusu: e.target.value })} />
                        <YerTutucuCubugu
                          placeholders={KONU_PLACEHOLDERLARI}
                          inputRef={{ current: varyantKonuRefleri.current[i] }}
                          deger={v.mailKonusu || ''}
                          onChange={(val) => varyantDegistir(i, { mailKonusu: val })}
                        />
                      </Box>
                      <Box>
                        <TextField size="small" label="Mail Gövdesi (boşsa varsayılan kullanılır)"
                          value={v.mailGovdesi || ''} fullWidth multiline minRows={5}
                          inputRef={(el) => { varyantGovdeRefleri.current[i] = el; }}
                          onChange={(e) => varyantDegistir(i, { mailGovdesi: e.target.value })}
                          helperText="Rozete tıklayınca imlecin bulunduğu yere eklenir." />
                        <YerTutucuCubugu
                          placeholders={PLACEHOLDERLAR}
                          inputRef={{ current: varyantGovdeRefleri.current[i] }}
                          deger={v.mailGovdesi || ''}
                          onChange={(val) => varyantDegistir(i, { mailGovdesi: val })}
                        />
                      </Box>

                      <EvrakListesiEditoru
                        baslik="İstenen Evraklar (bu varyant)"
                        evraklar={v.istenenEvraklar || []}
                        sorular={form.sorular || []}
                        turId={seciliId}
                        turAd={form.ad}
                        varyantKod={v.kod}
                        onDurum={notify}
                onYuklemeDurumu={yuklemeDurumu}
                indirmeKilitli={kaydedilmemis}
                        onChange={(list) => varyantDegistir(i, { istenenEvraklar: list })}
                      />
                    </Stack>
                  </AccordionDetails>
                </Accordion>
              ))}

              <Alert severity="info" variant="outlined">
                Bir evraka birden fazla örnek/şablon dosya ekleyebilirsiniz. Değişikliklerin kalıcı
                olması ve örnekleri indirebilmek için Kaydet’e basın.
              </Alert>
            </Stack>
          </Paper>
        </Box>
      </Box>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={snack?.severity || 'success'} onClose={() => setSnack(null)}>{snack?.message}</Alert>
      </Snackbar>
    </LayoutWrapper>
  );
};

export default IslemTuruYonetimi;
