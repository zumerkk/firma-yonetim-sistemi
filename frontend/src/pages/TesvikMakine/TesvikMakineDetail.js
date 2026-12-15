// 📄 TEŞVİK MAKİNE DETAY - /tesvikler/:tesvikModel/:tesvikId
// Sekmeler: Belge bilgileri · Gerçekleşen harcamalar · Makine ve evrak işlemleri
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Box, Paper, Tabs, Tab, Typography, Grid, Button, TextField, MenuItem, Stack, Chip,
  IconButton, Tooltip, Snackbar, Alert, CircularProgress, Menu, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, ToggleButton, ToggleButtonGroup
} from '@mui/material';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import { DataGrid } from '@mui/x-data-grid';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RefreshIcon from '@mui/icons-material/Refresh';
import BuildCircleIcon from '@mui/icons-material/BuildCircle';
import LayoutWrapper from '../../components/Layout/LayoutWrapper';
import { useAuth } from '../../contexts/AuthContext';
import svc from '../../services/tesvikMakineService';
import api from '../../utils/axios';
import { birimEtiketi } from '../../utils/makineFormat';
import { EVRAK_ACCEPT } from '../../utils/yuklemeTurleri';
import { turkceIcerir } from '../../utils/turkceKatla';
import MakineDetailModal from './MakineDetailModal';
import FaturaKalemleriDialog from './FaturaKalemleriDialog';
import Harcamalar from './Harcamalar';
import GerceklesmeOzeti from './GerceklesmeOzeti';
import FinansmanTakip from './FinansmanTakip';
import GerceklesenIndir from './GerceklesenIndir';
import { GERCEKLESME_SEKMESI, HARCAMA_SEKMELERI, FINANSMAN_SEKMESI } from '../../components/Tesvik/harcamaSekmeleri';
import BelgeMakineListesi from '../../components/Tesvik/BelgeMakineListesi';
import MusteriLinkiDugmesi from '../../components/Tesvik/MusteriLinkiDugmesi';
import { LISTE_ADRESI_ANAHTARI } from './TesvikMakineList';
import {
  StatusChip, formatDate, formatMoney, formatFaturaToplamlari, listTypeLabel,
  mailStatusLabel, templateLabel, docTypeLabel, uploaderLabel, reminderStatusLabel, actionLabel, saveBlobResponse
} from './helpers';

const miktarSutunu = {
  field: 'quantity', headerName: 'Miktar', width: 130,
  valueGetter: ({ row }) => `${row.quantity || 0} ${birimEtiketi(row.unit, row.unitDescription)}`.trim()
};

const planlananTutar = ({ row }) => formatMoney(row.totalPrice, row.listType === 'import' ? 'USD' : 'TRY');

const ONAYLI_YERLI = 'onayli-yerli';
const ONAYLI_ITHAL = 'onayli-ithal';

function OnayliMakineListesi({ tesvikModel, tesvikId, ithal, yenileme }) {
  const [listeler, setListeler] = useState(null);
  const [hata, setHata] = useState(false);
  const [deneme, setDeneme] = useState(0);

  useEffect(() => {
    const kaynak = tesvikModel === 'YeniTesvik' ? 'yeni-tesvik' : tesvikModel === 'Tesvik' ? 'tesvik' : null;
    const controller = new AbortController();
    setListeler(null);
    setHata(false);
    if (!kaynak) {
      setHata(true);
      return () => controller.abort();
    }
    // Süreç verisi bazı onaylı belge alanlarını içermez (ör. kullanılmış makine).
    // Belge Detayı ile aynı veriyi ve aynı salt okunur tabloyu kullan.
    api.get(`/${kaynak}/${encodeURIComponent(tesvikId)}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!data?.data) { setHata(true); return; }
        setListeler(data.data.makineListeleri || {});
      })
      .catch(() => { if (!controller.signal.aborted) setHata(true); });
    return () => controller.abort();
  }, [tesvikModel, tesvikId, yenileme, deneme]);

  const baslik = ithal ? 'Onaylı İthal Liste' : 'Onaylı Yerli Liste';
  const satirlar = listeler?.[ithal ? 'ithal' : 'yerli'];
  return (
    <Paper component="section" aria-label={baslik} sx={{ p: 2 }}>
      {hata ? <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => setDeneme((deger) => deger + 1)}>Tekrar Dene</Button>}>
        Onaylı makine listesi yüklenemedi.
      </Alert> : listeler ? (
        <BelgeMakineListesi key={baslik} ithal={ithal} satirlar={Array.isArray(satirlar) ? satirlar : []} />
      ) : <Box sx={{ textAlign: 'center', p: 3 }}><CircularProgress size={24} aria-label="Onaylı makine listesi yükleniyor" /></Box>}
    </Paper>
  );
}

export default function TesvikMakineDetail() {
  const { tesvikModel, tesvikId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState(3); // Makine Talepleri varsayılan
  const [cert, setCert] = useState(null);
  const [machines, setMachines] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [finansalYenileme, setFinansalYenileme] = useState(0);
  const [snack, setSnack] = useState(null);
  const notify = (message, severity = 'success') => setSnack({ message, severity });
  const duzenlenebilir = ['admin', 'kullanici'].includes(user?.rol);
  const harcamaSekmesi = HARCAMA_SEKMELERI.find(({ anahtar }) => anahtar === tab);

  // Modal
  const [modalTarget, setModalTarget] = useState(null);

  // Filtreler
  const [q, setQ] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fQuick, setFQuick] = useState(''); // '' | 'docs' | 'overdue'
  const [selection, setSelection] = useState([]);

  // Diğer sekme verileri
  const [docs, setDocs] = useState(null);
  const [mails, setMails] = useState(null);
  const [reminders, setReminders] = useState(null);
  const [timeline, setTimeline] = useState(null);

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const [c, mc, mt] = await Promise.all([
        svc.getCertificate(tesvikModel, tesvikId),
        svc.getMachines(tesvikModel, tesvikId),
        meta ? Promise.resolve(meta) : svc.meta()
      ]);
      setCert(c); setMachines(mc.rows || []); if (!meta) setMeta(mt);
    } catch (e) { notify(e?.response?.data?.message || 'Yükleme hatası', 'error'); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tesvikModel, tesvikId]);

  useEffect(() => { loadCore(); }, [loadCore]);

  // Sekme verileri (ilk ziyarette yükle)
  useEffect(() => {
    if (tab === 4 && docs === null) svc.getCertDocuments(tesvikModel, tesvikId).then(setDocs).catch(() => setDocs([]));
    if (tab === 5 && mails === null) svc.getCertMails(tesvikModel, tesvikId).then(setMails).catch(() => setMails([]));
    if (tab === 6 && reminders === null) svc.getCertReminders(tesvikModel, tesvikId).then(setReminders).catch(() => setReminders({ processes: [], jobs: [] }));
    if (tab === 7 && timeline === null) svc.getCertTimeline(tesvikModel, tesvikId).then(setTimeline).catch(() => setTimeline([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const refreshAll = () => {
    setDocs(null); setMails(null); setReminders(null); setTimeline(null);
    setFinansalYenileme((deger) => deger + 1);
    loadCore();
  };

  // Müşteri (21.09.2026): toplu mailden sonra "hepsinde evrak sayısı 0 görünüyor". Canlıda sayaçlar doğru
  // (17.09: mailden 34 sn sonra linke yüklenen dosyalar her makinede sayılmış); ama yükleme başka sekmede
  // yapıldığından bu sayfa eski sayıyı gösteriyordu. Sekmeye dönünce makine tablosu ve açık sekme tazelenir.
  useEffect(() => {
    let son = Date.now();
    const tazele = () => {
      if (document.visibilityState !== 'visible' || Date.now() - son < 3000) return;
      son = Date.now();
      svc.getMachines(tesvikModel, tesvikId).then((mc) => setMachines(mc.rows || [])).catch(() => {});
      if (tab === 4) svc.getCertDocuments(tesvikModel, tesvikId).then(setDocs).catch(() => {});
      else setDocs(null);
      if (tab === 5) svc.getCertMails(tesvikModel, tesvikId).then(setMails).catch(() => {});
      else setMails(null);
    };
    document.addEventListener('visibilitychange', tazele);
    window.addEventListener('focus', tazele);
    return () => {
      document.removeEventListener('visibilitychange', tazele);
      window.removeEventListener('focus', tazele);
    };
  }, [tesvikModel, tesvikId, tab]);

  // 🔀 Liste tipi seçimi.
  //
  // Bu modül başlangıçta yalnız YERLİ makineler için açılmıştı (#5 — ithal gizlendi).
  // Müşteri (11 Eylül 2026): "Birde İthal makineler için Beyanname isteyeceğiz aynı
  // yerli listedeki faturalar gibi ithal liste için Beyanname isteme sistemi
  // yapabilir miyiz?" — süreç altyapısı (MachineProcess.listType, klasörler, upload
  // linki) ithali zaten destekliyordu, yalnızca burada süzülüp gizleniyordu.
  //
  // Fark tek yerde: ithal makinede firmadan FATURA değil GÜMRÜK BEYANNAMESİ
  // isteniyor. Bunu backend liste tipine göre çözüyor (publicDocumentTypes).
  const [listeTipi, setListeTipi] = useState('local'); // 'local' | 'import'
  const localMachines = useMemo(
    () => machines.filter((m) => m.listType === listeTipi),
    [machines, listeTipi]
  );
  // Gerçekleşen listeler, Makine Talepleri'nde seçilen liste tipinden bağımsızdır.
  const yerliMakineler = useMemo(() => machines.filter((m) => m.listType === 'local'), [machines]);
  const ithalMakineler = useMemo(() => machines.filter((m) => m.listType === 'import'), [machines]);

  // Makine tablosu filtreleme (yerli üzerinden)
  const now = Date.now();
  const filteredRows = useMemo(() => {
    let rows = localMachines;
    // Türkçe harf duyarsız: "capak" → "Çapak", "ARMIN" → "ARMİN" (müşteri, 23.10.2026)
    if (q.trim()) rows = rows.filter((r) => turkceIcerir(`${r.machineName} ${r.makineId} ${r.gtipNo} ${r.supplierCompanyName}`, q));
    if (fStatus) rows = rows.filter((r) => r.status === fStatus);
    if (fQuick === 'docs') rows = rows.filter((r) => r.statusBadge?.category === 'evrak');
    if (fQuick === 'overdue') rows = rows.filter((r) => r.nextReminderAt && new Date(r.nextReminderAt).getTime() < now && !(r.process?.reminderStopped));
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localMachines, q, fStatus, fQuick]);

  // Gerçekleşen değerler kalemlerden hesaplanır; giriş yalnız satırdaki düğmeden açılır.
  const [faturaMakinesi, setFaturaMakinesi] = useState(null);
  const makineleriTazele = () => svc.getMachines(tesvikModel, tesvikId).then((mc) => setMachines(mc.rows || [])).catch(() => {});
  const kalemSutunlari = (ithal) => [
    ithal ? {
      field: 'faturaTutarToplamlari', headerName: 'Gümrük Mal Bedeli', width: 230, cellClassName: 'fatura-cell',
      sortable: false, valueGetter: ({ row }) => formatFaturaToplamlari(row.faturaTutarToplamlari)
    } : {
      field: 'invoiceRealizedValue', headerName: 'Fatura Gerçekleşen Değer', width: 190,
      cellClassName: 'fatura-cell', type: 'number',
      valueFormatter: (p) => (p.value ? formatMoney(p.value, 'TRY') : '-')
    },
    { field: 'invoiceRealizedQty', headerName: ithal ? 'Gümrük Gerçekleşen Adet' : 'Fatura Gerçekleşen Adet', width: 180, cellClassName: 'fatura-cell', type: 'number' },
    { field: 'kalemSayisi', headerName: 'Kalem', width: 80, cellClassName: 'fatura-cell', type: 'number', valueGetter: (p) => (p.row.faturalar || []).length },
    { field: 'invoiceNo', headerName: ithal ? 'Beyanname No' : 'Fatura Sayısı', width: 160, cellClassName: 'fatura-cell', valueGetter: (p) => p.row.invoiceNo || '-' },
    { field: 'invoiceDate', headerName: ithal ? 'Beyanname Tarihi' : 'Fatura Tarihi', width: 130, cellClassName: 'fatura-cell', valueGetter: (p) => formatDate(p.row.invoiceDate) },
    { field: 'kalemIslemi', headerName: 'İşlem', width: 140, sortable: false, filterable: false,
      renderCell: ({ row }) => <Button size="small" variant="outlined" onClick={() => setFaturaMakinesi(row)}>
        {duzenlenebilir ? 'Kalem Gir' : 'Kalemleri Gör'}
      </Button> },
    { field: 'finansalKiralamaSirket', headerName: '', width: 180 }
  ];

  const machineColumns = [
    { field: 'siraNo', headerName: 'Sıra', width: 70 },
    { field: 'listType', headerName: 'Tür', width: 80, renderCell: (p) => <Chip size="small" variant="outlined" label={listTypeLabel(p.value)} color={p.value === 'import' ? 'secondary' : 'default'} /> },
    { field: 'makineId', headerName: 'Makine ID', width: 100 },
    { field: 'gtipNo', headerName: 'GTİP', width: 120 },
    { field: 'machineName', headerName: 'Makine Adı', flex: 1, minWidth: 200 },
    miktarSutunu,
    { field: 'totalPrice', headerName: 'Tutar', width: 130, valueGetter: planlananTutar },
    { field: 'kdvExempt', headerName: 'KDV İst.', width: 90, renderCell: (p) => p.value ? <Chip size="small" color="success" label="Evet" /> : <Chip size="small" label="Hayır" variant="outlined" /> },
    { field: 'supplierCompanyName', headerName: 'Tedarikçi', width: 150, valueGetter: (p) => p.row.supplierCompanyName || '-' },
    { field: 'status', headerName: 'Durum', width: 200, renderCell: (p) => <StatusChip badge={p.row.statusBadge} /> },
    { field: 'lastMailAt', headerName: 'Son Mail', width: 110, valueGetter: (p) => formatDate(p.row.lastMailAt) },
    { field: 'documentCount', headerName: 'Evrak', width: 80, valueGetter: (p) => p.row.documentCount || 0 },
    {
      field: 'actions', headerName: 'İşlem', width: 130, sortable: false, filterable: false,
      renderCell: (p) => <Button size="small" variant="contained" startIcon={<BuildCircleIcon />} onClick={(e) => { e.stopPropagation(); openModal(p.row); }}>İşlem</Button>
    }
    // Fatura sütunları buradan kalktı — müşteri (13.10.2026): "Fatura kalem girme ve Makine talepleri
    // kısmını komple ayıracağız". Kalemler Yerli / İthal Liste sekmelerinde.
  ];

  const openModal = (row) => setModalTarget({ tesvikModel, tesvikId, listType: row.listType, rowId: row.rowId, machine: row });

  // Toplu işlem
  const [bulkAnchor, setBulkAnchor] = useState(null);
  const [bulkStatus, setBulkStatus] = useState('');
  const [bulkTemplate, setBulkTemplate] = useState('');
  // Toplu mail onizleme diyalogu (tek ortak mail)
  const [topluMail, setTopluMail] = useState(null);
  const [topluMailBusy, setTopluMailBusy] = useState(false);
  // Maile eklenecek dosyalar (müşteri: "Ek yükleyebilirsek yeter" — gümrükten alınan beyanname listesi)
  const [topluEkler, setTopluEkler] = useState([]);
  const topluMailKapat = () => { setTopluMail(null); setTopluEkler([]); };
  const selectedTargets = () => selection.map((rid) => { const r = machines.find((m) => m.rowId === rid); return { tesvikModel, tesvikId, listType: r.listType, rowId: r.rowId }; });

  const runBulk = async (action, payload = {}) => {
    if (!selection.length) return notify('Önce makine seçin', 'warning');
    try {
      const res = await svc.bulk({ targets: selectedTargets(), action, payload });
      notify(`${res.succeeded}/${res.total} işlem başarılı`);
      setBulkAnchor(null); refreshAll();
    } catch (e) { notify(e?.response?.data?.message || 'Toplu işlem hatası', 'error'); }
  };

  // 📧 Toplu mail — TEK ortak mail (müşteri: "tek bir ortak mail gitsin")
  const topluMailAc = async () => {
    if (!selection.length) return notify('Önce makine seçin', 'warning');
    setTopluMailBusy(true);
    try {
      const t = await svc.bulkMailPreview({ targets: selectedTargets(), templateCode: bulkTemplate });
      setTopluMail({
        ...t,
        to: (t.to || []).join(', '),
        cc: (t.cc || []).join(', ')
      });
      setBulkAnchor(null);
    } catch (e) {
      notify(e?.response?.data?.message || 'Mail önizlemesi hazırlanamadı', 'error');
    } finally { setTopluMailBusy(false); }
  };

  const topluMailGonder = async () => {
    if (!topluMail) return;
    setTopluMailBusy(true);
    try {
      const r = await svc.bulkMailSend({
        targets: selectedTargets(),
        templateCode: bulkTemplate,
        to: topluMail.to, cc: topluMail.cc,
        subject: topluMail.subject, body: topluMail.body
      }, topluEkler);
      topluMailKapat();
      notify(r?.message || 'Mail gönderildi');
      refreshAll();
    } catch (e) {
      notify(e?.response?.data?.message || 'Mail gönderilemedi', 'error');
    } finally { setTopluMailBusy(false); }
  };

  if (loading && !cert) return <LayoutWrapper><Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}><CircularProgress /></Box></LayoutWrapper>;

  const id = cert?.identity || {};

  return (
    <LayoutWrapper>
      <Box sx={{ p: { xs: 2, md: 3 } }}>
        {/* Başlık */}
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }} flexWrap="wrap">
          {/* Listeye bırakılan filtre/sayfa ile dön (müşteri: "geri gelince bütün filtreleri sıfırlıyor") */}
          <IconButton onClick={() => {
            const kaynak = location.state?.ekipmanListeAdresi;
            if (typeof kaynak === 'string' && /^\/tesvikler(?:\?|$)/.test(kaynak)) {
              navigate(kaynak);
              return;
            }
            let adres = '';
            try { adres = sessionStorage.getItem(LISTE_ADRESI_ANAHTARI) || ''; } catch (_) { /* gizli sekme */ }
            navigate(`/tesvikler${adres}`);
          }}><ArrowBackIcon /></IconButton>
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Typography variant="h5" sx={{ fontWeight: 700 }}>{id.firmaName || 'Teşvik Belgesi'}</Typography>
            <Typography variant="body2" color="text.secondary">
              Belge No: {id.documentNo || '-'} · Belge ID: {id.documentId || '-'} · {formatDate(id.documentDate)} · {tesvikModel === 'YeniTesvik' ? 'Yeni Belge' : 'Eski Belge'}
            </Typography>
          </Box>
          {/* Firmanın belgeyi + yerli/ithal listeyi görüp fatura kalemi girdiği tek link (müşteri, 13.10.2026) */}
          <MusteriLinkiDugmesi tesvikModel={tesvikModel} tesvikId={tesvikId} />
          <Tooltip title="Yenile"><IconButton onClick={refreshAll}><RefreshIcon /></IconButton></Tooltip>
        </Stack>

        <Paper sx={{ mb: 2 }}>
          <Tabs value={tab} onChange={(e, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
            <Tab label="Belge Künyesi" value={0} />
            <Tab label={`Onaylı Yerli Liste (${cert?.totals?.localCount || 0})`} value={ONAYLI_YERLI} />
            <Tab label={`Onaylı İthal Liste (${cert?.totals?.importCount || 0})`} value={ONAYLI_ITHAL} />
            <Tab label="Gerçekleşen Yerli Liste" value={1} />
            <Tab label="Gerçekleşen İthal Liste" value={2} />
            {HARCAMA_SEKMELERI.map(({ anahtar, baslik }) => <Tab key={anahtar} label={baslik} value={anahtar} />)}
            <Tab label={GERCEKLESME_SEKMESI.baslik} value={GERCEKLESME_SEKMESI.anahtar} />
            <Tab label={FINANSMAN_SEKMESI.baslik} value={FINANSMAN_SEKMESI.anahtar} />
            <Tab label="Makine Talepleri" value={3} />
            <Tab label="Evraklar" value={4} />
            <Tab label="Mail Geçmişi" value={5} />
            <Tab label="Hatırlatmalar" value={6} />
            <Tab label="Notlar / Geçmiş" value={7} />
          </Tabs>
        </Paper>

        {/* 0 Künye */}
        {tab === 0 && (
          <Paper sx={{ p: 3 }}>
            <Grid container spacing={2}>
              <Field label="Firma / Yatırımcı Ünvanı" value={id.firmaName} md={8} />
              <Field label="Vergi No" value={id.taxNumber} md={4} />
              <Field label="Belge No" value={id.documentNo} md={4} />
              <Field label="Belge ID" value={id.documentId} md={4} />
              <Field label="Belge Tarihi" value={formatDate(id.documentDate)} md={4} />
              <Field label="Yatırım Konusu" value={id.investmentSubject} md={12} />
              <Field label="Adres" value={id.address} md={12} />
              <Field label="Yerli Toplam" value={formatMoney(cert?.totals?.localTotal, 'TRY')} md={4} />
              <Field label="İthal Toplam (USD)" value={formatMoney(cert?.totals?.importTotalUsd, 'USD')} md={4} />
            </Grid>
          </Paper>
        )}

        {(tab === ONAYLI_YERLI || tab === ONAYLI_ITHAL) && (
          <OnayliMakineListesi key={`${tesvikModel}/${tesvikId}`} tesvikModel={tesvikModel} tesvikId={tesvikId}
            ithal={tab === ONAYLI_ITHAL} yenileme={finansalYenileme} />
        )}

        {/* Gerçekleşen listeler — metinler seçilebilir, kalem penceresi düğmeden açılır. */}
        {(tab === 1 || tab === 2) && (
          <Paper sx={{ p: 1 }}>
            <Typography variant="caption" color="text.secondary" sx={{ px: 1 }}>
              {tab === 1
                ? 'Fatura kalemlerini ve evraklarını satırdaki işlem düğmesinden açabilirsiniz.'
                : 'Beyanname kalemlerini ve evraklarını satırdaki işlem düğmesinden açabilirsiniz. Beyanname talebi için Makine Talepleri › İthal (Beyanname) › Toplu İşlem.'}
            </Typography>
            <Box sx={{ height: 540 }}>
              <DataGrid
                key={tab}
                rows={tab === 1 ? yerliMakineler : ithalMakineler}
                getRowId={(r) => r.rowId}
                columns={tab === 1 ? [
                  { field: 'siraNo', headerName: 'Sıra', width: 64 },
                  { field: 'makineId', headerName: 'Makine ID', width: 100 },
                  { field: 'machineName', headerName: 'Makine Adı', flex: 1, minWidth: 200 },
                  miktarSutunu,
                  { field: 'totalPrice', headerName: 'Toplam', width: 130, valueGetter: planlananTutar },
                  ...kalemSutunlari(false)
                ] : [
                  { field: 'siraNo', headerName: 'Sıra', width: 64 },
                  { field: 'gtipNo', headerName: 'GTİP', width: 130 },
                  { field: 'machineName', headerName: 'Makine Adı', flex: 1, minWidth: 200 },
                  miktarSutunu,
                  { field: 'totalPrice', headerName: 'FOB Toplam', width: 140, valueGetter: planlananTutar },
                  { field: 'status', headerName: 'Durum', width: 190, renderCell: (p) => <StatusChip badge={p.row.statusBadge} /> },
                  ...kalemSutunlari(true)
                ]}
                density="compact" disableRowSelectionOnClick
                initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
                sx={{ '& .fatura-cell': { backgroundColor: '#fffbeb' }, '& .MuiDataGrid-cell': { userSelect: 'text' } }}
                localeText={tab === 2 ? { noRowsLabel: 'Bu belgede ithal makine yok' } : undefined}
              />
            </Box>
            <GerceklesenIndir key={`${tesvikModel}/${tesvikId}/${tab}`} tesvikModel={tesvikModel} tesvikId={tesvikId}
              liste={tab === 1 ? 'local' : 'import'} disabled={loading} />
          </Paper>
        )}

        {/* 3 Makine Talepleri */}
        {tab === 3 && (
          <Paper sx={{ p: 2 }}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
              {/* Müşteri: "ithal liste için Beyanname isteme sistemi yapabilir miyiz" —
                  ithal makineler artık bu modülde de görünüyor. Seçim değişince
                  seçili satırlar temizleniyor: iki listeden karışık seçimle toplu
                  işlem yapmak yanlış belgeyi istemeye yol açardı. */}
              {/* Müşteri (22.09.2026): "ithal makineler görünmüyor" — açılır seçim gözden kaçıyordu; iki liste
                  sayılarıyla yan yana. İthal seçilince toplu mail şablonu Beyanname Talebi olur. */}
              <ToggleButtonGroup exclusive size="small" value={listeTipi}
                onChange={(e, v) => {
                  if (!v) return;
                  setListeTipi(v); setSelection([]);
                  setBulkTemplate(v === 'import' ? 'supplier_beyanname_request' : '');
                }}>
                <ToggleButton value="local" sx={{ textTransform: 'none', px: 1.5 }}>Yerli (Fatura) · {yerliMakineler.length}</ToggleButton>
                <ToggleButton value="import" sx={{ textTransform: 'none', px: 1.5 }}>İthal (Beyanname) · {ithalMakineler.length}</ToggleButton>
              </ToggleButtonGroup>
              <TextField size="small" label="Ara" value={q} onChange={(e) => setQ(e.target.value)} sx={{ minWidth: 180 }} />
              <TextField select size="small" label="Durum" value={fStatus} onChange={(e) => setFStatus(e.target.value)} sx={{ minWidth: 180 }}>
                <MenuItem value="">Tümü</MenuItem>
                {(meta?.statuses || []).filter((s) => !s.hidden).map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
              </TextField>
              <Chip label="Evrak Bekleyenler" color={fQuick === 'docs' ? 'warning' : 'default'} onClick={() => setFQuick(fQuick === 'docs' ? '' : 'docs')} />
              <Chip label="7 Günü Geçenler" color={fQuick === 'overdue' ? 'error' : 'default'} onClick={() => setFQuick(fQuick === 'overdue' ? '' : 'overdue')} />
              <Box sx={{ flex: 1 }} />
              <Button variant="outlined" disabled={!selection.length} onClick={(e) => setBulkAnchor(e.currentTarget)}>
                Toplu İşlem ({selection.length})
              </Button>
            </Stack>
            <Box sx={{ height: 560 }}>
              <DataGrid
                rows={filteredRows} columns={machineColumns} getRowId={(r) => r.rowId}
                checkboxSelection disableRowSelectionOnClick density="compact"
                // müşteri: satırın üstüne tıklayınca da işlem penceresi açılsın
                onRowClick={(p) => openModal(p.row)}
                sx={{ '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                rowSelectionModel={selection} onRowSelectionModelChange={setSelection}
                initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
              />
            </Box>
            <Menu anchorEl={bulkAnchor} open={!!bulkAnchor} onClose={() => setBulkAnchor(null)}>
              <Box sx={{ p: 2, width: 280 }}>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Seçili {selection.length} makine</Typography>
                <TextField select fullWidth size="small" label="Durum Ata" value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)} sx={{ mb: 1 }}>
                  {(meta?.statuses || []).filter((s) => !s.hidden).map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
                </TextField>
                <Button fullWidth size="small" variant="outlined" sx={{ mb: 1 }} disabled={!bulkStatus} onClick={() => runBulk('set_status', { status: bulkStatus })}>Durumu Uygula</Button>
                <Divider sx={{ my: 1 }} />
                <TextField select fullWidth size="small" label="Mail Gönder" value={bulkTemplate} onChange={(e) => setBulkTemplate(e.target.value)} sx={{ mb: 1 }}>
                  {(meta?.templates || []).map((t) => <MenuItem key={t.code} value={t.code}>{t.name}</MenuItem>)}
                </TextField>
                {/* Müşteri: "toplu mail göndere tıklayınca o mail şablonunu ve e-mail
                    seçme yerini getirebilir, direkt kayıtlı olan şablonu gönderiyor...
                    tek bir ortak mail gitsin". Eskiden her makineye AYRI mail gidiyordu;
                    artık önce önizleme açılıyor, düzenlenip TEK mail gönderiliyor. */}
                <Button fullWidth size="small" variant="contained" sx={{ mb: 1 }} disabled={!bulkTemplate}
                  onClick={topluMailAc}>
                  Tek Ortak Mail Hazırla…
                </Button>
                <Divider sx={{ my: 1 }} />
                <Button fullWidth size="small" variant="outlined" sx={{ mb: 1 }} onClick={() => runBulk('create_folders')}>Klasör Oluştur</Button>
                <Button fullWidth size="small" variant="outlined" onClick={() => runBulk('upload_link')}>Upload Link Üret</Button>
              </Box>
            </Menu>

            {/* 📧 Toplu mail önizleme — TEK ortak mail */}
            <Dialog open={!!topluMail} onClose={topluMailKapat} maxWidth="md" fullWidth>
              <DialogTitle sx={{ fontWeight: 700 }}>
                Toplu Mail — {topluMail?.makineler?.length || 0} makine kalemi tek mailde
              </DialogTitle>
              <DialogContent dividers>
                {topluMail && (
                  <Stack spacing={2} sx={{ mt: 0.5 }}>
                    {!topluMail.smtpConfigured && (
                      <Alert severity="warning">SMTP yapılandırması eksik — mail gönderilemez.</Alert>
                    )}
                    {topluMail.belgeSuresi?.doldu && <Alert severity="error">{topluMail.belgeSuresi.mesaj}</Alert>}
                    <Alert severity="info" sx={{ py: 0.5 }}>
                      <b>Makine ID:</b> {topluMail.makineIdListesi || '—'}<br />
                      <b>Sıra No:</b> {topluMail.siraNoListesi || '—'}
                      {topluMail.uploadLink && (
                        <><br /><b>Yükleme linki:</b> tek link — yüklenen evrak seçilen tüm makinelere işlenir</>
                      )}
                    </Alert>
                    {topluMail.makineIdEksik?.length > 0 && (
                      <Alert severity="warning" sx={{ py: 0.5 }}>
                        Makine ID girilmemiş kalemler (sıra no): <b>{topluMail.makineIdEksik.join(', ')}</b> — makine
                        listesinden ID girin ya da metinden çıkarın.
                      </Alert>
                    )}
                    {topluMail.eksikAlanlar?.length > 0 && (
                      <Alert severity="warning" sx={{ py: 0.5 }}>
                        Metinde doldurulamayan alanlar: <b>{topluMail.eksikAlanlar.join(', ')}</b>. Süslü parantezli
                        alan metinde kalırsa mail gönderilmez.
                      </Alert>
                    )}
                    <TextField size="small" label="Alıcı(lar)" fullWidth
                      value={topluMail.to} onChange={(e) => setTopluMail((p) => ({ ...p, to: e.target.value }))}
                      helperText="Birden fazla adres virgülle ayrılır" />
                    <TextField size="small" label="CC" fullWidth
                      value={topluMail.cc} onChange={(e) => setTopluMail((p) => ({ ...p, cc: e.target.value }))} />
                    <TextField size="small" label="Konu" fullWidth
                      value={topluMail.subject} onChange={(e) => setTopluMail((p) => ({ ...p, subject: e.target.value }))} />
                    <TextField label="Mail Metni" fullWidth multiline minRows={10}
                      value={topluMail.body} onChange={(e) => setTopluMail((p) => ({ ...p, body: e.target.value }))} />
                    <Box>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Button component="label" size="small" variant="outlined" startIcon={<AttachFileIcon />} sx={{ textTransform: 'none' }}>
                          Ek Dosya Ekle
                          <input hidden multiple type="file" accept={EVRAK_ACCEPT}
                            onChange={(e) => {
                              const yeni = Array.from(e.target.files || []);
                              if (e.target) e.target.value = '';
                              setTopluEkler((p) => [...p, ...yeni]);
                            }} />
                        </Button>
                        {topluEkler.map((f, i) => (
                          <Chip key={`${f.name}-${i}`} size="small" icon={<AttachFileIcon />}
                            label={`${f.name} · ${Math.max(1, Math.round(f.size / 1024))} KB`}
                            onDelete={() => setTopluEkler((p) => p.filter((_, j) => j !== i))} />
                        ))}
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                        Beyanname listesi gibi dosyalar maile ek olarak gider (PDF, Excel, Word, görsel).
                      </Typography>
                    </Box>
                  </Stack>
                )}
              </DialogContent>
              <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={topluMailKapat}>Vazgeç</Button>
                <Button variant="contained" disabled={topluMailBusy || !topluMail?.smtpConfigured || !!topluMail?.belgeSuresi?.doldu}
                  onClick={topluMailGonder}>
                  {topluMailBusy ? 'Gönderiliyor…' : 'Tek Mail Gönder'}
                </Button>
              </DialogActions>
            </Dialog>
          </Paper>
        )}

        {/* 4 Evraklar */}
        {tab === 4 && (
          <Paper sx={{ height: 560 }}>
            <DataGrid rows={docs || []} loading={docs === null} getRowId={(r) => r._id}
              columns={[
                { field: 'createdAt', headerName: 'Tarih', width: 150, valueGetter: (p) => formatDate(p.row.createdAt, true) },
                {
                  // Toplu linkten gelen dosya her makineye kaydedilir ama TEK ortak satır görünür (müşteri isteği)
                  field: 'machine', headerName: 'Makine', width: 250,
                  valueGetter: (p) => (p.row.ortak
                    ? `${p.row.makineler.length} makine (sıra ${p.row.makineler.map((m) => m.siraNo).join(', ')})`
                    : (p.row.machineName ? `${p.row.machineSiraNo ? p.row.machineSiraNo + '. ' : ''}${p.row.machineName}` : '-')),
                  renderCell: (p) => (p.row.ortak ? (
                    <Tooltip title={<Box sx={{ whiteSpace: 'pre-line' }}>{p.row.makineler.map((m) => `${m.siraNo}. ${m.machineName}`).join('\n')}</Box>}>
                      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
                        <Chip size="small" color="info" label="Ortak" sx={{ height: 20 }} />
                        <Typography variant="body2" noWrap>{p.value}</Typography>
                      </Stack>
                    </Tooltip>
                  ) : p.value)
                },
                { field: 'originalName', headerName: 'Dosya', flex: 1, minWidth: 180 },
                { field: 'documentType', headerName: 'Tür', width: 150, valueGetter: (p) => docTypeLabel(p.row.documentType) },
                { field: 'uploadedByType', headerName: 'Yükleyen', width: 100, valueGetter: (p) => uploaderLabel(p.row.uploadedByType) },
                { field: 'uploaderName', headerName: 'Ad', width: 130 },
                {
                  field: 'islem', headerName: 'İşlem', width: 150, sortable: false, renderCell: (p) => (
                    <Stack direction="row" spacing={0.5}>
                      <Button size="small" onClick={async () => {
                        try { const res = await svc.downloadDocument(p.row._id); saveBlobResponse(res, p.row.originalName || p.row.fileName); }
                        catch (e) {
                          const msg = e?.response?.data instanceof Blob ? 'Dosya sunucuda bulunamadı.' : (e?.response?.data?.message || 'Dosya indirilemedi');
                          notify(msg, 'error');
                        }
                      }}>İndir</Button>
                      <Button size="small" color="error" onClick={async () => {
                        const ad = p.row.originalName || p.row.fileName;
                        const ortak = !!p.row.ortak;
                        const soru = ortak
                          ? `"${ad}" ${p.row.makineler.length} makineye ortak yüklendi. Bütün makinelerden silinsin mi?`
                          : `"${ad}" silinsin mi?`;
                        if (!window.confirm(soru)) return;
                        try {
                          await svc.deleteDocument(p.row._id, { ortak });
                          notify('Evrak silindi'); setDocs(null); svc.getCertDocuments(tesvikModel, tesvikId).then(setDocs);
                          svc.getMachines(tesvikModel, tesvikId).then((mc) => setMachines(mc.rows || [])).catch(() => {});
                        }
                        catch (e) { notify(e?.response?.data?.message || 'Silinemedi', 'error'); }
                      }}>Sil</Button>
                    </Stack>
                  )
                }
              ]} density="compact" disableRowSelectionOnClick />
          </Paper>
        )}

        {/* 5 Mail Geçmişi */}
        {tab === 5 && (
          <Paper sx={{ height: 560 }}>
            <DataGrid rows={mails || []} loading={mails === null} getRowId={(r) => r._id}
              columns={[
                { field: 'createdAt', headerName: 'Tarih', width: 150, valueGetter: (p) => formatDate(p.row.createdAt, true) },
                // Toplu mail tek kayıt; kapsadığı makineler burada yazar
                { field: 'makine', headerName: 'Makine', width: 230, valueGetter: (p) => p.row.makine || '-' },
                { field: 'ekDosyaAdlari', headerName: 'Ekler', width: 160, valueGetter: (p) => (p.row.ekDosyaAdlari || []).join(', ') },
                { field: 'subject', headerName: 'Konu', flex: 1, minWidth: 220 },
                { field: 'toEmails', headerName: 'Kime', width: 200, valueGetter: (p) => (p.row.toEmails || []).join(', ') },
                { field: 'templateCode', headerName: 'Şablon', width: 200, valueGetter: (p) => templateLabel(p.row.templateCode) },
                { field: 'status', headerName: 'Durum', width: 110, renderCell: (p) => <Chip size="small" label={mailStatusLabel(p.value)} color={p.value === 'sent' ? 'success' : p.value === 'failed' ? 'error' : 'default'} /> },
                { field: 'resend', headerName: '', width: 110, sortable: false, renderCell: (p) => (p.row.status !== 'sent') ? <Button size="small" onClick={async () => { try { await svc.resendMail(p.row._id); notify('Yeniden gönderildi'); setMails(null); } catch (e) { notify(e?.response?.data?.message || 'Hata', 'error'); } }}>Tekrar Gönder</Button> : null }
              ]} density="compact" disableRowSelectionOnClick />
          </Paper>
        )}

        {/* 6 Hatırlatmalar */}
        {tab === 6 && (
          <Paper sx={{ height: 560 }}>
            <DataGrid rows={reminders?.jobs || []} loading={reminders === null} getRowId={(r) => r._id}
              columns={[
                { field: 'dueAt', headerName: 'Vade', width: 150, valueGetter: (p) => formatDate(p.row.dueAt, true) },
                { field: 'status', headerName: 'Durum', width: 120, renderCell: (p) => <Chip size="small" label={reminderStatusLabel(p.value)} color={p.value === 'sent' ? 'success' : p.value === 'failed' ? 'error' : p.value === 'skipped' ? 'default' : 'info'} /> },
                { field: 'reminderType', headerName: 'Tür', width: 160, valueGetter: () => 'Cevapsız Hatırlatma' },
                { field: 'skipReason', headerName: 'Atlama Nedeni', flex: 1, minWidth: 160, valueGetter: (p) => skipReasonLabel(p.row.skipReason) },
                { field: 'sentAt', headerName: 'Gönderim', width: 150, valueGetter: (p) => formatDate(p.row.sentAt, true) }
              ]} density="compact" disableRowSelectionOnClick />
          </Paper>
        )}

        {/* 7 Timeline */}
        {tab === 7 && (
          <Paper sx={{ height: 560 }}>
            <DataGrid rows={timeline || []} loading={timeline === null} getRowId={(r) => r._id}
              columns={[
                { field: 'createdAt', headerName: 'Tarih', width: 160, valueGetter: (p) => formatDate(p.row.createdAt, true) },
                { field: 'actionType', headerName: 'İşlem', width: 200, valueGetter: (p) => actionLabel(p.row.actionType) },
                { field: 'newStatusLabel', headerName: 'Yeni Durum', width: 200 },
                { field: 'note', headerName: 'Not', flex: 1, minWidth: 200 },
                { field: 'performedByLabel', headerName: 'Yapan', width: 160 }
              ]} density="compact" disableRowSelectionOnClick />
          </Paper>
        )}

        {harcamaSekmesi && <Harcamalar key={`${tesvikModel}/${tesvikId}/${harcamaSekmesi.anahtar}`}
          tesvikModel={tesvikModel} tesvikId={tesvikId} kategori={harcamaSekmesi.anahtar} baslik={harcamaSekmesi.baslik}
          duzenlenebilir={duzenlenebilir} yenileme={finansalYenileme} />}
        {tab === GERCEKLESME_SEKMESI.anahtar && <GerceklesmeOzeti tesvikModel={tesvikModel} tesvikId={tesvikId} yenileme={finansalYenileme} />}
        {tab === FINANSMAN_SEKMESI.anahtar && <FinansmanTakip key={`${tesvikModel}/${tesvikId}`} tesvikModel={tesvikModel} tesvikId={tesvikId}
          duzenlenebilir={duzenlenebilir} yenileme={finansalYenileme} />}
      </Box>

      <MakineDetailModal open={!!modalTarget} target={modalTarget} meta={meta}
        onClose={() => setModalTarget(null)} onChanged={makineleriTazele} />
      <FaturaKalemleriDialog open={!!faturaMakinesi} makine={faturaMakinesi} tesvikModel={tesvikModel} tesvikId={tesvikId}
        duzenlenebilir={duzenlenebilir}
        onClose={() => setFaturaMakinesi(null)} onChanged={makineleriTazele} />

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {snack && <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert>}
      </Snackbar>
    </LayoutWrapper>
  );
}

function skipReasonLabel(r) {
  if (!r) return '';
  if (r === 'response_detected') return 'Cevap algılandı';
  if (r === 'manual_stop') return 'Elle durduruldu';
  if (r === 'reminder_stopped') return 'Hatırlatma kapalı';
  if (r === 'process_missing') return 'Süreç bulunamadı';
  if (r === 'belge_suresi_doldu') return 'Belge süresi doldu';
  if (r.startsWith('status:')) return 'Süreç kapandı';
  return r;
}

function Field({ label, value, md }) {
  return (
    <Grid item xs={12} md={md}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body1" sx={{ fontWeight: 500, wordBreak: 'break-word' }}>{value || '-'}</Typography>
    </Grid>
  );
}
