// 📋 Dosya İş Akış Takip - Talep Detay ve İş Akışı Takibi
// Sol: Dikey stepper / timeline, Sağ: Aktif aşama form, Alt: Tarihçe

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
    Box, Typography, Button, Chip, Paper, Grid, Avatar,
    Stepper, Step, StepLabel, StepContent, TextField,
    MenuItem, IconButton, Alert, Snackbar,
    Checkbox,
    FormControlLabel,
    Tooltip, LinearProgress, Collapse, Tabs, Tab,
    List, ListItem, ListItemIcon, ListItemText, ListItemAvatar,
    Dialog, DialogTitle, DialogContent, DialogActions,
    Autocomplete, Link as MuiLink, useMediaQuery, useTheme
} from '@mui/material';
import {
    ArrowBack as ArrowBackIcon,
    Edit as EditIcon,
    Save as SaveIcon,
    AttachFile as AttachFileIcon,
    Assignment as AssignmentIcon,
    Note as NoteIcon,
    Timeline as TimelineIcon,
    CheckCircle as CheckCircleIcon,
    RadioButtonUnchecked as UncheckedIcon,
    PlayCircle as PlayCircleIcon,
    Person as PersonIcon,
    Business as BusinessIcon,
    AccountBalance as AccountBalanceIcon,
    Warning as WarningIcon,
    Send as SendIcon,
    History as HistoryIcon,
    Folder as FolderIcon,
    CloudUpload as CloudUploadIcon,
    Description as DescriptionIcon,
    Schedule as ScheduleIcon,
    Payments as PaymentsIcon,
    Email as MailIcon,
    Cancel as CancelIcon,
    Delete as DeleteIcon,
    Download as DownloadIcon,
    Link as LinkIcon,
    Info as InfoIcon,
    Add as AddIcon,
    ContentCopy as ContentCopyIcon
} from '@mui/icons-material';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useDosyaTakip } from '../../contexts/DosyaTakipContext';
import dosyaTakipService from '../../services/dosyaTakipService';
import LayoutWrapper from '../../components/Layout/LayoutWrapper';
import UploadProgress from '../../components/common/UploadProgress';
import DosyaOnizlemeDialog from '../../components/common/DosyaOnizlemeDialog';
import usePanoDosyaYapistir from '../../hooks/usePanoDosyaYapistir';
import BelgeTakipEvrakTalepleri from '../../components/IslemEvrak/BelgeTakipEvrakTalepleri';
import DosyaTakipEvrakTalepPanel from '../../components/EvrakTalep/DosyaTakipEvrakTalepPanel';
import { createFormDatePasteHandler } from '../../utils/dateUtils';
import { mailGonderimIstegi, mailGonderimUyarilari } from '../../utils/mailGonderim';
import axios from '../../utils/axios';
import TalepCariPaneli from '../../components/Cari/TalepCariPaneli';
import EtuysTakipKutusu, { etuysTakipGorunur } from '../../components/DosyaTakip/EtuysTakipKutusu';
import { adresEkle, eklenebilirOneriler } from '../../utils/epostaListesi';
import { tarihSaatGirdisi, tarihSaatIso, tarihSaatYapistir } from '../../utils/tarihSaat';
import { takipEdenAdlari } from '../../utils/takipEdenler';

// Renk eşleştirmeleri
const DURUM_RENKLERI = {
    mavi: { bg: '#eff6ff', text: '#1e40af', border: '#93c5fd', gradient: '#1e3a8a' },
    sari: { bg: '#fefce8', text: '#a16207', border: '#fde047', gradient: '#92400e' },
    turuncu: { bg: '#fff7ed', text: '#c2410c', border: '#fdba74', gradient: '#9a3412' },
    kirmizi: { bg: '#fef2f2', text: '#dc2626', border: '#fca5a5', gradient: '#991b1b' },
    yesil: { bg: '#f0fdf4', text: '#16a34a', border: '#86efac', gradient: '#14532d' },
    gri: { bg: '#f9fafb', text: '#4b5563', border: '#d1d5db', gradient: '#374151' },
    mor: { bg: '#faf5ff', text: '#7c3aed', border: '#c4b5fd', gradient: '#4c1d95' }
};

// Dosya türleri (müşteri: yüklemeden önce seçilir)
// Backend DosyaTakip.DOSYA_TURLERI ile aynı sırada tutulmalı
// 'ETUYS Sonuç Görüntüsü' → talebi "Sonuçlandı"ya almak için zorunlu (müşteri talebi)
// Backend'deki DOSYA_TURLERI ile aynı sırada tutun (models/DosyaTakip.js)
const DOSYA_TURLERI = ['ETUYS Talep Görüntüsü', 'ETUYS Eksik Görüntüsü', 'ETUYS Sonuç Görüntüsü', 'Görüşme Sırası Talep Dosyaları', 'Eksik Tamamlama Evrakları'];

// Durum etiketleri (eski kodların etiketi eski kayıtlar için korunur)
const DURUM_ETIKETLERI = {
    '2.1.1_GORUSULUYOR': 'Görüşülüyor',
    '2.1.2_BEKLE_EVRAK_TAMAM_FIYAT': 'Bekle - Evrak Tamam, Fiyat Bekleniyor',
    '2.1.3_FIYAT_TAMAM_EVRAK_BEKLE': 'Fiyat Tamam - Evrak Bekleniyor',
    '2.1.4_MURACAAT_HAZIRLANIYOR': 'Müracaat Hazırlanıyor',
    '2.1.5_BAKANLIK_ODEMESI_BEKLENIYOR': 'Bakanlık Ödemesi Bekleniyor',
    '2.2.0_BASVURU_YAPILDI': 'Başvuru Yapıldı',
    '2.2.1_KURUM_DEGERLENDIRME': 'Kurum Değerlendirme',
    '2.2.1.1_KURUM_BEKLENIYOR': 'Kurum Bekleniyor',
    '2.2.1.1.1_KURUM_IRTIBAT_SAGLANDI': 'Kurum İrtibat Sağlandı',
    '2.2.1.1.2_KURUM_IRTIBAT_SAGLANAMADI': 'Kurum İrtibat Sağlanamadı',
    '2.2.1.1.3_KURUM_KENDI_HALINDE': 'Kendi Halinde Kalacak',
    '2.2.3_KURUM_EKSIK': 'Kurum Eksik',
    '2.2.3.1_EKSIK_FIRMADAN_BEKLENIYOR': 'Eksik Firmadan',
    '2.2.3.2_EKSIK_BIZDEN_BEKLENIYOR': 'Eksik Bizden',
    '2.2.3.3_EKSIK_HEM_FIRMA_HEM_BIZDEN': 'Eksik Hem Firmadan Hem Bizden',
    '2.3.1_SONUC_FIRMAYA_ILETILDI': 'Firmaya İletildi',
    '2.3.2_SONUC_BEKLETILECEK': 'Bekletilecek',
    '2.3.3_TALEP_FIRMA_IPTAL': 'Firma İptal',
    '2.3.4_TALEP_GM_IPTAL': 'Talep GM Tarafından İptal',
    '2.3.5_SONUCLANDI': 'Sonuçlandı',
    '2.3.6_BELGEYE_YANSITILDI': 'Belgeye Yansıtıldı'
};

// müşteri: yeni iş akışında SEÇİLEBİLİR durumlar (eski/gizli kodlar durum
// değiştirme menüsünde görünmez ama mevcut kayıtlarda etiketi görünür kalır)
const SECILEBILIR_DURUMLAR = [
    '2.1.1_GORUSULUYOR',
    '2.1.2_BEKLE_EVRAK_TAMAM_FIYAT',
    '2.1.3_FIYAT_TAMAM_EVRAK_BEKLE',
    '2.1.4_MURACAAT_HAZIRLANIYOR',
    '2.1.5_BAKANLIK_ODEMESI_BEKLENIYOR',
    '2.2.0_BASVURU_YAPILDI',
    '2.2.1.1_KURUM_BEKLENIYOR',
    '2.2.1.1.3_KURUM_KENDI_HALINDE',
    '2.2.3.1_EKSIK_FIRMADAN_BEKLENIYOR',
    '2.2.3.2_EKSIK_BIZDEN_BEKLENIYOR',
    '2.2.3.3_EKSIK_HEM_FIRMA_HEM_BIZDEN',
    // 4. aşama sıralaması müşteri isteğine göre
    '2.3.2_SONUC_BEKLETILECEK',
    '2.3.3_TALEP_FIRMA_IPTAL',
    '2.3.5_SONUCLANDI',
    '2.3.6_BELGEYE_YANSITILDI',
    '2.3.1_SONUC_FIRMAYA_ILETILDI'
];

// Workflow aşamaları yapılandırması (müşteri: yeni 4 ana aşamalı iş akışı)
const WORKFLOW_STEPS = [
    {
        key: 'MURACAAT_ONCESI',
        label: '1. Müracaat Öncesi',
        icon: <DescriptionIcon />,
        color: '#7c3aed',
        subSteps: [
            { key: '2.1.1_GORUSULUYOR', label: 'Görüşülüyor' },
            { key: '2.1.2_BEKLE_EVRAK_TAMAM_FIYAT', label: 'Bekle - Evrak Tamam, Fiyat' },
            { key: '2.1.3_FIYAT_TAMAM_EVRAK_BEKLE', label: 'Fiyat Tamam - Evrak Bekle' },
            { key: '2.1.4_MURACAAT_HAZIRLANIYOR', label: 'Müracaat Hazırlanıyor' },
            { key: '2.1.5_BAKANLIK_ODEMESI_BEKLENIYOR', label: 'Bakanlık Ödemesi Bekleniyor' }
        ]
    },
    {
        key: 'KURUM_DEGERLENDIRME',
        label: '2. Kurum Değerlendirme',
        icon: <AccountBalanceIcon />,
        color: '#7c3aed',
        subSteps: [
            { key: '2.2.0_BASVURU_YAPILDI', label: 'Başvuru Yapıldı' },
            { key: '2.2.1.1_KURUM_BEKLENIYOR', label: 'Kurum Bekleniyor' },
            { key: '2.2.1.1.3_KURUM_KENDI_HALINDE', label: 'Kendi Halinde Kalacak' }
        ]
    },
    {
        key: 'KURUM_EKSIK',
        label: '3. Kurum Eksik',
        icon: <WarningIcon />,
        color: '#dc2626',
        subSteps: [
            { key: '2.2.3.1_EKSIK_FIRMADAN_BEKLENIYOR', label: 'Eksik Firmadan' },
            { key: '2.2.3.2_EKSIK_BIZDEN_BEKLENIYOR', label: 'Eksik Bizden' },
            { key: '2.2.3.3_EKSIK_HEM_FIRMA_HEM_BIZDEN', label: 'Eksik Hem Firmadan Hem Bizden' }
        ]
    },
    {
        key: 'KURUM_SONUCLANMA',
        label: '4. Sonuçlanma',
        icon: <CheckCircleIcon />,
        color: '#059669',
        // müşteri sıralaması: Bekletilecek → Firma İptal → Sonuçlandı → Belgeye Yansıtıldı → Firmaya İletildi
        subSteps: [
            { key: '2.3.2_SONUC_BEKLETILECEK', label: 'Bekletilecek' },
            { key: '2.3.3_TALEP_FIRMA_IPTAL', label: 'Firma İptal' },
            { key: '2.3.5_SONUCLANDI', label: 'Sonuçlandı' },
            { key: '2.3.6_BELGEYE_YANSITILDI', label: 'Belgeye Yansıtıldı' },
            { key: '2.3.1_SONUC_FIRMAYA_ILETILDI', label: 'Firmaya İletildi' }
        ]
    }
];

// Eski kayıtlar (migration öncesi anaAsama='MURACAAT_SONRASI') için aşama indeksi durumdan türetilir
const asamaIndexBul = (talep) => {
    const asama = talep?.anaAsama;
    const idx = WORKFLOW_STEPS.findIndex(s => s.key === asama);
    if (idx !== -1) return idx;
    const durum = String(talep?.durum || '');
    if (durum.startsWith('2.2.3')) return 2; // Kurum Eksik
    if (durum.startsWith('2.2')) return 1;   // Kurum Değerlendirme
    if (durum.startsWith('2.3')) return 3;   // Sonuçlanma
    return 0;
};

// Backend API base URL (uploads are served from backend)
const getBackendUrl = () => {
    const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:5001/api';
    return apiUrl.replace(/\/api$/, '');
};

// Cloudinary mi? (backend stream proxy gerektirir)
const cloudinaryDosyasiMi = (dosya, talepId) => !!(dosya?.cloudinaryPublicId && dosya?._id && talepId);

// Dosyayı backend stream proxy'den blob olarak çek (PDF/ZIP teslimat kısıtını aşar; JWT axios ile taşınır)
const dosyaBlobAl = async (talepId, dosya, indir, signal) => {
    const { data } = await axios.get(`/dosya-takip/${talepId}/dosya-getir/${dosya._id}`, {
        params: { alan: dosya.alan || 'dosyalar', dl: indir ? 1 : 0 },
        responseType: 'blob', signal, timeout: 2 * 60 * 1000
    });
    return data; // Blob
};

const dogrudanUrl = (dosya) => {
    const yol = dosya?.dosyaYolu || '';
    return yol.startsWith('http') ? yol : (yol ? `${getBackendUrl()}${yol}` : '');
};

// MIME → kabul edilen uzantılar (ilki varsayılan olarak eklenir)
const MIME_UZANTI = {
    'application/pdf': ['.pdf'],
    'application/zip': ['.zip'],
    'application/x-zip-compressed': ['.zip'],
    'application/vnd.rar': ['.rar'],
    'application/x-rar-compressed': ['.rar'],
    'application/x-rar': ['.rar'],
    'image/jpeg': ['.jpg', '.jpeg'],
    'image/png': ['.png'],
    'image/gif': ['.gif'],
    'image/webp': ['.webp'],
    'image/heic': ['.heic'],
    'application/msword': ['.doc'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    'application/vnd.ms-excel': ['.xls'],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx', '.xlsm']
};

// İndirilen dosyanın adı MUTLAKA uzantılı olmalı: uzantısız inen dosyayı Android
// hangi uygulamayla açacağını bilemiyor ve "Aç" düğmesi tepkisiz kalıyor
// (müşteri: "mobil cihazdan dosyayı açmaya çalıştığımda böyle görünüyor açmıyor").
//
// Uzantı isimden TAHMİN EDİLMEZ, MIME'dan gelir: bu alandaki dosya adları sık sık
// tarih içeriyor ("Belge 15.03.2026") ve isme bakan bir kontrol ".2026"yı uzantı
// sanıp hiçbir şey eklemez — dosya yine uzantısız inerdi.
const dosyaAdiUzantili = (dosya) => {
    const ad = (dosya?.dosyaAdi || '').trim() || 'dosya';
    const kabul = MIME_UZANTI[(dosya?.dosyaTipi || '').trim().toLowerCase()];
    if (!kabul) return ad; // MIME'ı tanımıyorsak elimizdeki adla devam
    const kucuk = ad.toLowerCase();
    if (kabul.some((u) => kucuk.endsWith(u))) return ad; // zaten uygun uzantılı
    return `${ad}${kabul[0]}`;
};

// Programatik indir
const dosyaIndir = async (talepId, dosya) => {
    if (!cloudinaryDosyasiMi(dosya, talepId)) {
        const url = dogrudanUrl(dosya);
        if (url) window.open(url, '_blank', 'noopener');
        return;
    }
    try {
        const raw = await dosyaBlobAl(talepId, dosya, true);
        // MIME tipini açıkça ver: blob'un kendi type'ı boş kalırsa mobil tarafta
        // dosya "bilinmeyen tür" olarak iniyor.
        const blob = new Blob([raw], { type: dosya.dosyaTipi || raw.type || 'application/octet-stream' });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = dosyaAdiUzantili(dosya);
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
        const url = dogrudanUrl(dosya);
        if (url) window.open(url, '_blank', 'noopener');
    }
};

// 🕓 Durum geçmişi satırındaki tarih — düzeltilebilir.
// Müşteri (21.09.2026): "Bu durum geçmişindeki tarihleri istediğimiz gibi revize edebilme şansımız var
// mıdır acaba?" Veri girişi geriye dönük yapılınca geçişler giriş gününün tarihiyle düşüyordu.
// Modül düzeyinde: ana bileşenin içinde tanımlansaydı her render'da yeniden kurulup odak kaybolurdu.
const GecmisTarihi = ({ gecmis, onKaydet }) => {
    const [duzenleniyor, setDuzenleniyor] = useState(false);
    const [deger, setDeger] = useState('');
    const [kaydediliyor, setKaydediliyor] = useState(false);
    const iso = tarihSaatIso(deger);

    const ac = () => { setDeger(tarihSaatGirdisi(gecmis.tarih)); setDuzenleniyor(true); };
    const kaydet = async () => {
        if (!iso || kaydediliyor) return;
        setKaydediliyor(true);
        try {
            await onKaydet(gecmis._id, iso);
            setDuzenleniyor(false);
        } catch (_) {
            // Sunucunun gerekçesi üst bileşende gösterilir; kutu açık kalır, düzeltilebilir
        } finally {
            setKaydediliyor(false);
        }
    };

    if (duzenleniyor) {
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
                <TextField
                    type="datetime-local" size="small" autoFocus
                    value={deger}
                    onChange={(e) => setDeger(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); kaydet(); }
                        if (e.key === 'Escape') setDuzenleniyor(false);
                    }}
                    // ETUYS/Excel'den "09.09.2026 09:29:05" yapıştırılabilsin (<input> bunu yutuyor)
                    onPaste={(e) => {
                        const yeni = tarihSaatYapistir(e.clipboardData?.getData('text'), deger);
                        if (yeni) { e.preventDefault(); setDeger(yeni); }
                    }}
                    inputProps={{ max: tarihSaatGirdisi(new Date()), 'aria-label': 'Yeni tarih ve saat' }}
                    error={!iso}
                    sx={{ width: 230 }}
                />
                <Button size="small" variant="contained" startIcon={<SaveIcon />} onClick={kaydet}
                    disabled={!iso || kaydediliyor} sx={{ textTransform: 'none', background: '#059669' }}>
                    {kaydediliyor ? 'Kaydediliyor…' : 'Kaydet'}
                </Button>
                <Button size="small" onClick={() => setDuzenleniyor(false)} sx={{ textTransform: 'none' }}>Vazgeç</Button>
            </Box>
        );
    }

    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            {gecmis.tarih ? new Date(gecmis.tarih).toLocaleString('tr-TR') : '-'}
            {gecmis.ilkTarih && (
                <Tooltip title={`Sistemin ilk kaydettiği: ${new Date(gecmis.ilkTarih).toLocaleString('tr-TR')}${gecmis.tarihDuzenleyenAdi ? ` · düzelten: ${gecmis.tarihDuzenleyenAdi}` : ''}${gecmis.tarihDuzenlemeTarihi ? ` (${new Date(gecmis.tarihDuzenlemeTarihi).toLocaleDateString('tr-TR')})` : ''}`}>
                    <Chip label="düzeltildi" size="small" sx={{ height: 16, fontSize: '0.6rem', background: '#fef3c7', color: '#92400e' }} />
                </Tooltip>
            )}
            {gecmis._id && (
                <Tooltip title="Tarihi düzelt">
                    <IconButton size="small" onClick={ac} aria-label="Tarihi düzelt" sx={{ p: 0.25 }}>
                        <EditIcon sx={{ fontSize: 14 }} />
                    </IconButton>
                </Tooltip>
            )}
        </Box>
    );
};

// 📝 Yükleme öncesi açıklama dialogu
// Müşteri: "eklenen dosyaların yanına açıklama yazılmadan kaydedilmesin, açıklama zorunlu olsun".
// Dosya artık doğrudan yüklenmiyor; önce seçilen her dosya için açıklama isteniyor.
//
// Bileşen MODÜL seviyesinde tanımlı olmalı — DosyaAciklamaKutusu'ndaki ile aynı gerekçe:
// ana bileşenin içinde tanımlansaydı her render'da yeni bir bileşen kimliği doğar, alt ağaç
// remount olur ve input her tuşta odağını kaybederdi. Açıklamaları burada tutmanın ikinci
// faydası: tuş başına koca DosyaTakipDetail sayfası yeniden render edilmiyor.
const YuklemeAciklamaDialog = ({ open, dosyalar, kategori, turler, onKategoriChange, onIptal, onOnayla }) => {
    const [aciklamalar, setAciklamalar] = useState([]);
    // Telefon/tablette dialog tam ekran açılır: dar ekranda klavye açılınca
    // pencere içi kaydırma alanı kullanılamaz hale geliyordu.
    const tema = useTheme();
    const darEkran = useMediaQuery(tema.breakpoints.down('sm'));
    // Enter ile ilerlemek/yüklemek için kutulara erişim (müşteri: "entera basınca da yükleyebilir mi")
    const kutuRefleri = useRef([]);

    // Dialog her açıldığında (yeni dosya seçimi) kutuları sıfırla
    useEffect(() => {
        setAciklamalar(dosyalar.map(() => ''));
    }, [dosyalar]);

    const guncelle = (i, deger) => {
        setAciklamalar((o) => {
            const y = [...o];
            y[i] = deger.slice(0, 300); // modeldeki maxlength ile aynı
            return y;
        });
    };

    const eksikSayisi = dosyalar.length - aciklamalar.filter((a) => (a || '').trim()).length;
    // Tür de burada seçiliyor: eskiden yükleme öncesi seçilmek zorundaydı ve
    // seçilmediğinde dosya seçici hiç açılmıyordu (sessiz ölü dokunuş).
    const hepsiDolu = dosyalar.length > 0 && eksikSayisi === 0 && !!kategori;

    const onayla = () => {
        if (!hepsiDolu) return;
        onOnayla(dosyalar.map((file, i) => ({ file, aciklama: aciklamalar[i].trim() })));
    };

    // Enter: her şey hazırsa yükler; değilse bir sonraki BOŞ kutuya atlar.
    // Doğrudan yüklemek çok dosyalıda yarım kalmış açıklamalarla gönderime yol açardı.
    const enterBasildi = (e, i) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (hepsiDolu) { onayla(); return; }
        const sonraki = aciklamalar.findIndex((a, j) => j > i && !(a || '').trim());
        const hedef = sonraki >= 0
            ? sonraki
            : aciklamalar.findIndex((a) => !(a || '').trim()); // başa dön
        if (hedef >= 0) kutuRefleri.current[hedef]?.focus();
    };

    return (
        <Dialog open={open} onClose={onIptal} maxWidth="sm" fullWidth fullScreen={darEkran}>
            <DialogTitle sx={{ fontWeight: 600 }}>
                Dosya Açıklaması
                <Typography variant="caption" sx={{ display: 'block', color: '#64748b', fontWeight: 400 }}>
                    {dosyalar.length} dosya • {kategori || 'Tür seçilmedi'}
                </Typography>
            </DialogTitle>
            <DialogContent dividers>
                <Alert severity="info" sx={{ mb: 2 }}>
                    Her dosya için açıklama zorunludur. Dosyanın ne olduğu sonradan anlaşılsın diye
                    kısa bir not yazın (ör. &quot;SGK borcu yoktur yazısı&quot;).
                </Alert>
                <TextField
                    select fullWidth required size="small" label="Dosya Türü"
                    value={kategori || ''}
                    onChange={(e) => onKategoriChange(e.target.value)}
                    error={!kategori}
                    helperText={!kategori ? 'Dosya türü seçin' : ' '}
                    sx={{ mb: 2 }}
                >
                    {(turler || []).map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                </TextField>
                {dosyalar.map((f, i) => (
                    <Box key={`${f.name}-${i}`} sx={{ mb: 2 }}>
                        <Typography variant="body2" sx={{ fontWeight: 500, mb: 0.5, wordBreak: 'break-all' }}>
                            {f.name}
                            <Typography component="span" variant="caption" sx={{ color: '#94a3b8', ml: 1 }}>
                                {f.size >= 1024 * 1024 ? `${(f.size / (1024 * 1024)).toFixed(1)} MB` : `${(f.size / 1024).toFixed(1)} KB`}
                            </Typography>
                        </Typography>
                        <TextField
                            autoFocus={i === 0}
                            fullWidth
                            size="small"
                            required
                            placeholder="Bu dosya ne? (zorunlu)"
                            value={aciklamalar[i] || ''}
                            onChange={(e) => guncelle(i, e.target.value)}
                            onKeyDown={(e) => enterBasildi(e, i)}
                            inputRef={(el) => { kutuRefleri.current[i] = el; }}
                            error={!(aciklamalar[i] || '').trim()}
                            helperText={!(aciklamalar[i] || '').trim()
                                ? 'Açıklama zorunludur'
                                : `${(aciklamalar[i] || '').length}/300${hepsiDolu ? ' • Enter ile yükle' : ' • Enter ile sonraki'}`}
                            inputProps={{ maxLength: 300 }}
                        />
                    </Box>
                ))}
            </DialogContent>
            <DialogActions>
                <Button onClick={onIptal} sx={{ textTransform: 'none' }}>Vazgeç</Button>
                <Button
                    onClick={onayla}
                    variant="contained"
                    disabled={!hepsiDolu}
                    sx={{ textTransform: 'none' }}
                >
                    {hepsiDolu
                        ? `Yükle (${dosyalar.length})`
                        : (!kategori ? 'Dosya türü seçin' : `${eksikSayisi} açıklama eksik`)}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

// Sekmeler adres çubuğunda adıyla tutulur (?sekme=odemeler). Müşteri (21.09.2026): Ödemeler'den
// firmanın cari hesabına geçip "Geri"ye basınca Ödemeler ekranına dönülsün — sekme yalnız bileşen
// durumunda kalsaydı dönüşte hep "Notlar" açılırdı. Sıra Tabs'taki sırayla AYNI olmalı.
const SEKME_ADLARI = ['notlar', 'dosyalar', 'gecmis', 'atamalar', 'zamanlama', 'odemeler', 'mail', 'evrak-talep'];

const DosyaTakipDetail = () => {
    const { id } = useParams();
    return <DosyaTakipDetailIcerik key={id} id={id} />;
};

const DosyaTakipDetailIcerik = ({ id }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    // Arşivden gelindiyse arşive dönülür; bildirim/dashboard gibi başka yerlerden
    // girildiyse state boştur ve normal listeye dönülür.
    const listeyeDon = () => location.state?.geriDon?.yol
        ? navigate(location.state.geriDon.yol, { state: location.state.geriDon.state })
        : navigate(`/dosya-takip/liste${location.state?.listeQuery || ''}`);
    const { seciliTalep: kayit, fetchTalep, durumDegistir, durumGecmisiTarihDuzelt, durumGecmisiSil, etuysTakipIsaretle, eksikTamamla, notEkle, notSil, dosyaEkle, dosyaSil, dosyaAciklamaKaydet, talepGuncelle, loading, error, clearError } = useDosyaTakip();
    const seciliTalep = kayit && String(kayit._id) === id ? kayit : null;

    const activeTab = Math.max(0, SEKME_ADLARI.indexOf(searchParams.get('sekme')));
    const setActiveTab = (v) => {
        // Durum (listeye dönüş filtresi) korunarak adres güncellenir; geçmişe yeni kayıt eklenmez
        setSearchParams(v ? { sekme: SEKME_ADLARI[v] } : {}, { replace: true, state: location.state });
    };
    const [notText, setNotText] = useState('');
    const [notAlan, setNotAlan] = useState('genelNotlar');
    // 🔔 Not eklenirken bildirim gönderilecek personeller (müşteri talebi)
    const [notBildirimKisiler, setNotBildirimKisiler] = useState([]);
    // 📱 Müşteri: "telefon ya da tabletten girdiğimizde de durumları güncelleyebilelim"
    const tema = useTheme();
    const darEkran = useMediaQuery(tema.breakpoints.down('sm'));
    const [dosyaKategori, setDosyaKategori] = useState(''); // dosya türü (yükleme dialogunda da seçilebilir)
    const [dosyaDragOver, setDosyaDragOver] = useState(false); // sürükle-bırak görsel geri bildirim
    const [durumDialog, setDurumDialog] = useState({ open: false, yeniDurum: '', aciklama: '' });
    const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
    const [onizleme, setOnizleme] = useState(null);
    const dosyaAc = (talepId, dosya) => setOnizleme({
        ad: dosyaAdiUzantili(dosya),
        mimeType: dosya.dosyaTipi,
        yukle: (signal, indir) => dosyaBlobAl(talepId, dosya, indir, signal)
    });
    const [expandedStep, setExpandedStep] = useState(null);
    const [users, setUsers] = useState([]);
    const [atamaEditing, setAtamaEditing] = useState(false);
    const [atamaData, setAtamaData] = useState({});
    // 📅 Zamanlama sekmesi (müşteri: 4 tarih — sadece tarih yazılacak)
    const [zamanlamaEditing, setZamanlamaEditing] = useState(false);
    const [zamanlamaData, setZamanlamaData] = useState({});
    // 💳 Ödemeler sekmesi
    const [odemeEditing, setOdemeEditing] = useState(false);
    const [odemeData, setOdemeData] = useState({});
    // ✉️ Firma maili sekmesi
    const [mailTaslak, setMailTaslak] = useState(null);
    const [mailEkler, setMailEkler] = useState([]);
    const [mailYukleniyor, setMailYukleniyor] = useState(false);
    const [mailGonderiliyor, setMailGonderiliyor] = useState(false);
    const mailTaslakIstegi = useRef(null);
    const mailGonderimSuruyor = useRef(false);
    const ekranAcik = useRef(false);
    // 📤 Dosya yükleme göstergesi (müşteri: "yükleniyor mu internette mi sorun var anlaşılmıyor")
    const [yukleme, setYukleme] = useState(null);
    const [confirmDialog, setConfirmDialog] = useState({ open: false, type: '', id: '', alan: '', label: '' });
    // müşteri: dosya açıklaması zorunlu → yükleme öncesi açıklama dialogu
    const [aciklamaDialog, setAciklamaDialog] = useState({ open: false, dosyalar: [] });
    const [oneriler, setOneriler] = useState({ daireler: [], uzmanlar: [] }); // daire/uzman öneri listesi

    useEffect(() => {
        ekranAcik.current = true;
        if (id) fetchTalep(id);
        loadUsers();
        axios.get('/dosya-takip/oneriler').then(r => setOneriler(r.data?.data || { daireler: [], uzmanlar: [] })).catch(() => { });
        return () => { ekranAcik.current = false; mailTaslakIstegi.current = null; };
    }, [id, fetchTalep]);

    // 🗑️ Daire/uzman önerisini kaldır (müşteri: "test1" gibi yanlış girilenler silinebilsin)
    const oneriKaldir = async (alan, deger) => {
        if (!window.confirm(`"${deger}" önerisi kaldırılacak ve bu değeri taşıyan tüm taleplerden temizlenecek. Onaylıyor musunuz?`)) return;
        try {
            const { data } = await axios.delete('/dosya-takip/oneriler', { data: { alan, deger } });
            setSnackbar({ open: true, message: data?.message || 'Öneri kaldırıldı.', severity: 'success' });
            const r = await axios.get('/dosya-takip/oneriler');
            setOneriler(r.data?.data || { daireler: [], uzmanlar: [] });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Öneri kaldırılamadı.', severity: 'error' });
        }
    };

    const loadUsers = async () => {
        try {
            const { data } = await axios.get('/dosya-takip/personel-listesi');
            // API: { success, data: [...users] }
            const list = data?.data || [];
            setUsers(Array.isArray(list) ? list : []);
        } catch (err) {
            console.error('Personel listesi yüklenemedi:', err);
            setUsers([]);
        }
    };

    // Not silme (onay sonrası)
    const handleNotSil = async (notId, alan) => {
        try {
            await notSil(id, notId, alan);
            setSnackbar({ open: true, message: 'Not silindi!', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: 'Not silinemedi.', severity: 'error' });
        }
    };

    // Dosya silme (onay sonrası)
    const handleDosyaSil = async (dosyaId, alan) => {
        try {
            await dosyaSil(id, dosyaId, alan);
            if (!alan || alan === 'dosyalar') {
                setMailEkler((p) => p.filter((x) => x !== dosyaId));
                setMailTaslak((p) => p && ({ ...p, dosyalar: (p.dosyalar || []).filter((d) => d._id !== dosyaId) }));
            }
            setSnackbar({ open: true, message: 'Dosya silindi!', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: 'Dosya silinemedi.', severity: 'error' });
        }
    };

    // Dosya açıklaması kaydet (satır içi metin kutusu, odak kaybında tetiklenir)
    const handleAciklamaKaydet = async (dosya, aciklama) => {
        try {
            await dosyaAciklamaKaydet(id, dosya._id, dosya.alan || 'dosyalar', aciklama);
            setSnackbar({ open: true, message: 'Açıklama kaydedildi.', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Açıklama kaydedilemedi.', severity: 'error' });
            throw err; // kutu eski değerine dönsün
        }
    };

    // Silme onay dialogu
    const handleConfirmDelete = async () => {
        const { type, id: itemId, alan } = confirmDialog;
        setConfirmDialog({ open: false, type: '', id: '', alan: '', label: '' });
        if (type === 'not') {
            await handleNotSil(itemId, alan);
        } else if (type === 'dosya') {
            await handleDosyaSil(itemId, alan);
        }
    };

    const askDeleteConfirm = (type, itemId, alan, label = '') => {
        setConfirmDialog({ open: true, type, id: itemId, alan, label });
    };

    // 📅 Zamanlama sekmesi — 4 tarih (müşteri: "Sadece Tarih yazalım")
    // "Sonuçlanma Tarihi" için YENİ alan açılmaz; kök `sonuclanmaTarihi` alanı düzenlenir
    // (liste/arşiv ekranları zaten onu okuyor — iki ayrı alan olsa veri ikiye bölünürdü).
    const ZAMANLAMA_ALANLARI = [
        { key: 'zamanlama.resmiMuracaatEksikSonGun', label: 'Resmi Müracaat Eksik Son Gün', oku: (t) => t?.zamanlama?.resmiMuracaatEksikSonGun },
        { key: 'zamanlama.eksikBildirimTarihi', label: 'Eksik Bildirim Tarihi', oku: (t) => t?.zamanlama?.eksikBildirimTarihi },
        { key: 'sonuclanmaTarihi', label: 'Sonuçlanma Tarihi', oku: (t) => t?.sonuclanmaTarihi },
        { key: 'zamanlama.dosyaHazirlamaSonGun', label: 'Dosya Hazırlama Son Gün', oku: (t) => t?.zamanlama?.dosyaHazirlamaSonGun }
    ];

    // 💳 Ödemeler sekmesinin iki seçimi. Listedeki süzgeçleri müşteri isteğiyle kaldırıldı
    // ("şimdilik gerek yok ... görünmesine"); sunucu bu alanlarla süzmeyi desteklemeye devam ediyor.
    const ODEME_ALANLARI = [
        {
            key: 'odeme.faturaDurumu',
            label: 'Fatura Durumu',
            oku: (t) => t?.odeme?.faturaDurumu,
            // müşteri (15.09.2026): "ödendi-ödenmedi-kısmi ödendi yerine kesildi-kesilmedi-avans"
            secenekler: [
                { deger: 'kesildi', etiket: 'Kesildi' },
                { deger: 'kesilmedi', etiket: 'Kesilmedi' },
                { deger: 'avans', etiket: 'Avans' }
            ]
        },
        {
            key: 'odeme.harciOdeyen',
            label: 'Harcı Kim Ödedi',
            oku: (t) => t?.odeme?.harciOdeyen,
            secenekler: [
                { deger: 'firma', etiket: 'Firma' },
                { deger: 'biz', etiket: 'Biz' }
            ]
        }
    ];

    // ISO tarihi <input type="date"> biçimine indirger (saat dilimi kaymasın diye new Date() kullanılmaz)
    const tarihInputDegeri = (v) => (v ? String(v).split('T')[0] : '');

    const handleZamanlamaDuzenle = () => {
        const d = {};
        ZAMANLAMA_ALANLARI.forEach((a) => { d[a.key] = tarihInputDegeri(a.oku(seciliTalep)); });
        setZamanlamaData(d);
        setZamanlamaEditing(true);
    };

    const handleZamanlamaKaydet = async () => {
        try {
            await talepGuncelle(id, zamanlamaData);
            setZamanlamaEditing(false);
            setSnackbar({ open: true, message: 'Zamanlama kaydedildi!', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Zamanlama kaydedilemedi.', severity: 'error' });
        }
    };

    // 💳 Ödemeler sekmesi
    const handleOdemeDuzenle = () => {
        const d = {};
        ODEME_ALANLARI.forEach((a) => { d[a.key] = a.oku(seciliTalep) || ''; });
        d['odeme.notlar'] = seciliTalep?.odeme?.notlar || '';
        setOdemeData(d);
        setOdemeEditing(true);
    };

    // ✉️ Firma maili — taslağı sunucudan al (eksikler + uzman notları orada toplanıyor).
    // Müşteri (21.09.2026): İşlem & Evrak'taki mail şablonu burada da kullanılsın ("iki alanda da birebir
    // aynı şablon"). Seçilen şablon bu tarayıcıda hatırlanır; sunucu şablonu her seferinde İşlem & Evrak
    // kaydından okur, oradaki düzeltme buraya da yansır.
    const SABLON_ANAHTARI = 'belgeTakip.firmaMailSablonu';
    const sablonHatirla = () => { try { return localStorage.getItem(SABLON_ANAHTARI) || ''; } catch (_) { return ''; } };
    const govdeElleDegistiRef = useRef(false);
    const mailTaslakYukle = async (sablon = sablonHatirla()) => {
        if (!seciliTalep || loading || mailTaslakIstegi.current || mailGonderimSuruyor.current) return;
        const istek = Symbol();
        mailTaslakIstegi.current = istek;
        setMailYukleniyor(true);
        try {
            const t = await dosyaTakipService.firmaMailTaslak(id, sablon);
            if (mailTaslakIstegi.current !== istek) return;
            // Alıcı ve CC, firmaya en son gönderilen maile göre sunucudan gelir
            // (müşteri: "bizim yazdığımız mailleri kaydedebilir")
            setMailTaslak({ ...t, cc: t?.cc || '' });
            govdeElleDegistiRef.current = false;
            // Ödeme belgeleri gibi dosyalar varsayılan olarak İŞARETLENMEZ:
            // firmaya istemeden dekont göndermek geri alınamaz bir hata olurdu.
            setMailEkler([]);
        } catch (err) {
            if (mailTaslakIstegi.current === istek) setSnackbar({ open: true, message: err?.response?.data?.message || 'Taslak hazırlanamadı.', severity: 'error' });
        } finally {
            if (mailTaslakIstegi.current === istek) {
                mailTaslakIstegi.current = null;
                setMailYukleniyor(false);
            }
        }
    };

    // Şablon değişince yalnız metin yenilenir; yazılan alıcı/CC/konu korunur
    const mailSablonuDegistir = async (sablon) => {
        if (!mailTaslak || sablon === mailTaslak.sablonId || mailTaslakIstegi.current || mailGonderimSuruyor.current) return;
        if (govdeElleDegistiRef.current
            && !window.confirm('Mail metnine yaptığınız değişiklikler silinip metin seçilen şablondan yeniden oluşturulacak. Devam edilsin mi?')) return;
        const istek = Symbol();
        mailTaslakIstegi.current = istek;
        setMailYukleniyor(true);
        try {
            const t = await dosyaTakipService.firmaMailTaslak(id, sablon);
            if (mailTaslakIstegi.current !== istek) return;
            try { localStorage.setItem(SABLON_ANAHTARI, sablon); } catch (_) { /* gizli pencere vb. — hatırlanmaz */ }
            setMailTaslak((p) => p && ({ ...p, govde: t.govde, sablonId: t.sablonId, sablonlar: t.sablonlar }));
            govdeElleDegistiRef.current = false;
        } catch (err) {
            if (mailTaslakIstegi.current === istek) setSnackbar({ open: true, message: err?.response?.data?.message || 'Şablon uygulanamadı.', severity: 'error' });
        } finally {
            if (mailTaslakIstegi.current === istek) {
                mailTaslakIstegi.current = null;
                setMailYukleniyor(false);
            }
        }
    };

    const mailTaslagindanVazgec = () => {
        if (mailGonderimSuruyor.current) return;
        mailTaslakIstegi.current = null;
        setMailYukleniyor(false);
        setMailTaslak(null);
        setMailEkler([]);
    };

    // 🕓 Durum geçmişi tarihi düzelt
    const gecmisTarihiKaydet = async (gecmisId, iso) => {
        try {
            await durumGecmisiTarihDuzelt(id, gecmisId, iso);
            setSnackbar({ open: true, message: 'Tarih güncellendi', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Tarih güncellenemedi.', severity: 'error' });
            throw err;
        }
    };

    // 🗑️ Durum geçmişi satırı sil — müşteri (30.09.2026): "Durum geçmişlerini silebilme
    // ekleyebilir miyiz." Yanlış/deneme kayıtlar geçmişi kirletiyordu.
    const gecmisSil = async (gecmisId) => {
        if (!window.confirm('Bu durum geçmişi kaydı silinsin mi? Talebin güncel durumu değişmez.')) return;
        try {
            await durumGecmisiSil(id, gecmisId);
            setSnackbar({ open: true, message: 'Geçmiş kaydı silindi', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Geçmiş kaydı silinemedi.', severity: 'error' });
        }
    };

    // ☑️ E-TUYS takip kutusu (yalnız 2. Kurum Değerlendirme)
    const etuysDegistir = async (talepId, isaretli) => {
        try {
            await etuysTakipIsaretle(talepId, isaretli);
            setSnackbar({ open: true, message: isaretli ? 'E-TUYS kontrolü kaydedildi' : 'E-TUYS işareti kaldırıldı', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'E-TUYS takip kaydedilemedi.', severity: 'error' });
            throw err;
        }
    };

    const firmaMailiGonder = async () => {
        if (!seciliTalep || loading || !mailTaslak?.smtpHazir || mailTaslakIstegi.current || mailGonderimSuruyor.current) return;
        mailGonderimSuruyor.current = true;
        setMailGonderiliyor(true);
        try {
            const icerik = {
                alici: mailTaslak.alici,
                cc: mailTaslak.cc,
                konu: mailTaslak.konu,
                govde: mailTaslak.govde,
                dosyaIdler: [...mailEkler].sort()
            };
            const istek = await mailGonderimIstegi('dosya-takip', id, icerik);
            if (!ekranAcik.current) return;
            const sonuc = await dosyaTakipService.firmaMailGonder(id, { ...icerik, istekId: istek.istekId });
            istek.tamamla(sonuc);
            if (!ekranAcik.current) return;
            setMailTaslak(null); setMailEkler([]);
            const uyari = mailGonderimUyarilari(sonuc);
            setSnackbar({ open: true, message: uyari || sonuc?.message || 'Mail gönderildi', severity: uyari ? 'warning' : 'success' });
            if (sonuc?.gecmisKaydedildi !== false) await fetchTalep(id);
        } catch (err) {
            if (!ekranAcik.current) return;
            setSnackbar({ open: true, message: err?.response?.data?.message
                || 'Gönderim sonucu alınamadı. Aynı taslakla yeniden deneyerek sonucu kontrol edin.', severity: 'error' });
            if (err?.response?.data?.code === 'MAIL_EK_DEGISTI') {
                const guncel = await fetchTalep(id);
                if (guncel && ekranAcik.current) {
                    const dosyalar = guncel.dosyalar || [];
                    const idler = new Set(dosyalar.map((d) => d._id));
                    setMailTaslak((p) => p && ({ ...p, dosyalar }));
                    setMailEkler((p) => p.filter((d) => idler.has(d)));
                }
            }
        } finally {
            mailGonderimSuruyor.current = false;
            if (ekranAcik.current) setMailGonderiliyor(false);
        }
    };

    // Firma yükleme bağlantısı WhatsApp vb. ile de paylaşılabilsin
    const baglantiKopyala = async (metin) => {
        try {
            await navigator.clipboard.writeText(metin);
            setSnackbar({ open: true, message: 'Bağlantı kopyalandı', severity: 'success' });
        } catch (_) {
            setSnackbar({ open: true, message: 'Kopyalanamadı — bağlantıyı seçip kopyalayın.', severity: 'warning' });
        }
    };

    // Firmanın yükleme bağlantısından gönderdikleri — en yeni üstte
    const firmadanGelenler = (seciliTalep?.dosyalar || [])
        .filter((d) => d.firmaYukledi)
        .sort((a, b) => new Date(b.yuklemeTarihi || 0) - new Date(a.yuklemeTarihi || 0));

    const handleOdemeKaydet = async () => {
        try {
            await talepGuncelle(id, odemeData);
            setOdemeEditing(false);
            setSnackbar({ open: true, message: 'Ödeme bilgisi kaydedildi!', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Ödeme bilgisi kaydedilemedi.', severity: 'error' });
        }
    };

    // Atama kaydet
    const handleAtamaKaydet = async () => {
        // Kurum Değerlendirme aşamasında daire uzmanı boş bırakılamaz (müşteri talebi)
        if (uzmanZorunlu && !String(atamaData['muraacatSonrasi.kurumDegerlendirme.daireUzman'] || '').trim()) {
            setSnackbar({ open: true, message: 'Bu aşamada "Daire Uzmanı" alanı zorunludur.', severity: 'warning' });
            return;
        }
        try {
            await talepGuncelle(id, atamaData);
            setAtamaEditing(false);
            setSnackbar({ open: true, message: 'Atamalar kaydedildi!', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: 'Atamalar kaydedilemedi.', severity: 'error' });
        }
    };

    // Aktif ana aşama index'i (eski MURACAAT_SONRASI kayıtları durumdan türetilir)
    const getActiveStepIndex = () => {
        if (!seciliTalep) return 0;
        return asamaIndexBul(seciliTalep);
    };

    // Durum değişikliği
    const handleDurumDegistir = async () => {
        try {
            await durumDegistir(id, durumDialog.yeniDurum, durumDialog.aciklama);
            setDurumDialog({ open: false, yeniDurum: '', aciklama: '' });
            setSnackbar({ open: true, message: 'Durum başarıyla güncellendi!', severity: 'success' });
        } catch (err) {
            // Backend'in gerekçesi gösterilsin (ör. "önce Daire Uzmanı'nı kaydetmelisiniz")
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Durum değiştirilemedi.', severity: 'error' });
        }
    };

    // 🔄 Eksik tamamla → Kurum Değerlendirme'ye aktar (dosya/notları belge ekine kaydeder)
    const handleEksikTamamla = async () => {
        if (!window.confirm('Kurum Eksik aşamasındaki dosya ve notlar belge ekine (Dosyalar/Notlar) kaydedilip durum "Kurum Değerlendirme"ye aktarılacak. Onaylıyor musunuz?')) return;
        try {
            const r = await eksikTamamla(id);
            setSnackbar({ open: true, message: r?.message || 'Eksik tamamlandı, Kurum Değerlendirme\'ye aktarıldı.', severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Eksik tamamlanamadı.', severity: 'error' });
        }
    };

    // 🔀 İş akışını stepper'dan direkt seç/değiştir (müşteri: 'buradan direkt seçip değiştirebilelim')
    const handleQuickDurum = async (key, label) => {
        if (!key || key === seciliTalep.durum) return;
        // müşteri: stepper'dan seçimde ekstra onay istenmesin, direkt uygulansın
        try {
            await durumDegistir(id, key, '');
            setSnackbar({ open: true, message: `Durum güncellendi: ${label}`, severity: 'success' });
        } catch (err) {
            setSnackbar({ open: true, message: err?.response?.data?.message || 'Durum değiştirilemedi.', severity: 'error' });
        }
    };

    // 🔒 Daire Uzmanı zorunluluğu (müşteri: "'kurum bekleniyor' seçildikten sonra uzman kaydetmek zorunlu olsun")
    // Kurum Değerlendirme / Kurum Eksik (2.2.x) aşamasındaki taleplerde alan zorunlu işaretlenir;
    // backend de "Kurum Bekleniyor"a geçişi uzman boşken reddeder.
    const uzmanZorunlu = String(seciliTalep?.durum || '').startsWith('2.2');
    const uzmanDolu = !!String(seciliTalep?.muraacatSonrasi?.kurumDegerlendirme?.daireUzman || '').trim();

    // müşteri: "Kurum Eksik Detayı" alt-formu (Firma Yetkilisi / Sorumlu Personel /
    // Beklenen Eksikler / Gelen Belgeler) tüm eksik durumlarından kaldırıldı.
    // Mevcut kayıtların verisi modelde duruyor ve "Eksiği Tamamla" aktarımında
    // belge ekine yazılmaya devam ediyor; sadece giriş arayüzü yok.

    // Not ekleme
    const handleNotEkle = async () => {
        if (!notText.trim()) return;
        try {
            const sonuc = await notEkle(id, notText, notAlan, notBildirimKisiler);
            setNotText('');
            setNotBildirimKisiler([]);
            setSnackbar({
                open: true,
                message: sonuc?.message || 'Not eklendi!',
                severity: 'success'
            });
        } catch (err) {
            setSnackbar({ open: true, message: 'Not eklenemedi.', severity: 'error' });
        }
    };

    // Çoklu dosya seçimi (müşteri: önce tür seçilmeli) — input + sürükle-bırak + yapıştırma ortak kullanır.
    // Müşteri: "açıklama yazılmadan kaydedilmesin" → dosya doğrudan yüklenmiyor,
    // önce her dosya için açıklama isteyen dialog açılıyor. Asıl yükleme dosyalariYukle'de.
    const uploadFiles = async (fileList) => {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        // Tür seçilmemişse artık reddetmiyoruz: eskiden burada duruyor ve kullanıcı
        // (özellikle telefon/tablette) hiçbir tepki alamıyordu. Tür de açıklamayla
        // birlikte dialogda soruluyor.
        setAciklamaDialog({ open: true, dosyalar: files });
    };

    // Dialog onaylanınca çalışır: [{ file, aciklama }] listesini sırayla yükler
    const dosyalariYukle = async (secimler) => {
        if (!dosyaKategori) {
            setSnackbar({ open: true, message: 'Lütfen dosya türünü seçin.', severity: 'warning' });
            return;
        }
        setAciklamaDialog({ open: false, dosyalar: [] });
        let basarili = 0, hatali = 0;
        let ilkHataMesaji = '';
        // Sıralı yükleme korunur: backend aynı dokümana ardışık yazıyor, paralel gönderim
        // race condition üretir. Kullanıcıya "3/7" bilgisi verilerek bekleyiş anlaşılır kılınır.
        for (let i = 0; i < secimler.length; i++) {
            const { file, aciklama } = secimler[i];
            setYukleme({ fileName: file.name, pct: 0, loaded: 0, total: file.size, index: i + 1, count: secimler.length });
            try {
                await dosyaEkle(id, file, 'dosyalar', dosyaKategori,
                    (p) => setYukleme((o) => (o ? { ...o, ...p } : o)), aciklama);
                basarili++;
            } catch (err) {
                hatali++;
                // Gerekçeyi yutmayalım: "Dosya açıklaması zorunludur" gibi mesajlar
                // kullanıcıya ne yapması gerektiğini söylüyor.
                if (!ilkHataMesaji) ilkHataMesaji = err?.response?.data?.message || err?.kullaniciMesaji || '';
            }
        }
        setYukleme(null);
        setSnackbar({
            open: true,
            message: hatali === 0
                ? `${basarili} dosya yüklendi!`
                : `${basarili} dosya yüklendi, ${hatali} başarısız.${ilkHataMesaji ? ` (${ilkHataMesaji})` : ''}`,
            severity: hatali === 0 ? 'success' : (basarili ? 'warning' : 'error')
        });
    };

    const handleDosyaYukle = async (e) => {
        await uploadFiles(e.target.files);
        if (e.target) e.target.value = '';
    };

    const handleDosyaDrop = async (e) => {
        e.preventDefault();
        setDosyaDragOver(false);
        await uploadFiles(e.dataTransfer?.files);
    };

    // 📋 Panodan yapıştırarak yükleme — sadece Dosyalar sekmesi açıkken
    usePanoDosyaYapistir((dosyalar) => {
        if (yukleme) {
            setSnackbar({ open: true, message: 'Yükleme sürüyor, bitmesini bekleyin.', severity: 'warning' });
            return;
        }
        uploadFiles(dosyalar);
    }, { aktif: activeTab === 1 });

    if (!seciliTalep && loading) {
        return (
            <LayoutWrapper>
                <Box sx={{ p: 3 }}>
                    <LinearProgress />
                    <Typography sx={{ mt: 2, color: '#64748b', textAlign: 'center' }}>Talep yükleniyor...</Typography>
                </Box>
            </LayoutWrapper>
        );
    }

    if (!seciliTalep && !loading) {
        return (
            <LayoutWrapper>
                <Box sx={{ p: 3, textAlign: 'center', mt: 8 }}>
                    <WarningIcon sx={{ fontSize: 64, color: '#d1d5db', mb: 2 }} />
                    <Typography variant="h6" sx={{ color: '#64748b', mb: 2 }}>Talep bulunamadı</Typography>
                    <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={listeyeDon} sx={{ textTransform: 'none' }}>
                        Listeye Dön
                    </Button>
                </Box>
            </LayoutWrapper>
        );
    }

    const renk = DURUM_RENKLERI[seciliTalep.durumRengi] || DURUM_RENKLERI.mavi;
    const activeStepIndex = getActiveStepIndex();

    return (
        <LayoutWrapper>
            <Box sx={{ p: { xs: 2, sm: 3 }, width: '100%', minWidth: 0 }}>
                {error && <Alert severity="error" onClose={clearError} sx={{ mb: 2 }}>{error}</Alert>}

                {/* Header */}
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 3 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <IconButton onClick={listeyeDon} aria-label={location.state?.geriDon?.etiket ? `${location.state.geriDon.etiket} ekranına dön` : 'Talep listesine dön'} sx={{ border: '1px solid #e2e8f0' }}>
                            <ArrowBackIcon />
                        </IconButton>
                        <Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 0.5 }}>
                                <Typography variant="h5" sx={{ fontWeight: 700, color: '#1e293b' }}>
                                    {seciliTalep.takipId}
                                </Typography>
                                <Chip
                                    label={DURUM_ETIKETLERI[seciliTalep.durum] || seciliTalep.durum}
                                    size="small"
                                    sx={{
                                        background: renk.bg,
                                        color: renk.text,
                                        border: `1px solid ${renk.border}`,
                                        fontWeight: 600,
                                        fontSize: '0.72rem'
                                    }}
                                />
                            </Box>
                            <Typography variant="body2" sx={{ color: '#64748b' }}>
                                {seciliTalep.talepTuru} • {seciliTalep.firmaUnvan || 'Firma bilgisi yok'}
                            </Typography>
                        </Box>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 1 }}>
                        <Button
                            variant="outlined"
                            startIcon={<EditIcon />}
                            onClick={() => navigate(`/dosya-takip/${id}/duzenle`)}
                            sx={{ textTransform: 'none', borderColor: '#e2e8f0', color: '#374151' }}
                        >
                            Düzenle
                        </Button>
                        <Button
                            variant="contained"
                            onClick={() => setDurumDialog({ open: true, yeniDurum: '', aciklama: '' })}
                            sx={{
                                textTransform: 'none',
                                background: renk.gradient
                            }}
                        >
                            Durum Değiştir
                        </Button>
                    </Box>
                </Box>

                {/* Talep Özet Kartı */}
                <Paper sx={{ p: 2.5, mb: 3, border: '1px solid #e2e8f0', background: `${renk.bg}` }}>
                    <Grid container spacing={3}>
                        <Grid item xs={12} md={3}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Firma</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600, color: '#1e293b' }}>{seciliTalep.firmaUnvan || '-'}</Typography>
                            <Typography variant="caption" sx={{ color: '#64748b' }}>{seciliTalep.firmaId}</Typography>
                        </Grid>
                        <Grid item xs={12} md={2}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Belge No</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 600, color: '#1e293b' }}>{seciliTalep.ytbNo || '-'}</Typography>
                        </Grid>
                        <Grid item xs={12} md={2}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Belge Türü</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>{seciliTalep.belgeTuru || '-'}</Typography>
                        </Grid>
                        <Grid item xs={12} md={2}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Oluşturma</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>
                                {seciliTalep.createdAt ? new Date(seciliTalep.createdAt).toLocaleDateString('tr-TR') : '-'}
                            </Typography>
                        </Grid>
                        <Grid item xs={12} md={3}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Oluşturan</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>
                                {seciliTalep.olusturanAdi || seciliTalep.olusturanKullanici?.adSoyad || '-'}
                            </Typography>
                        </Grid>
                    </Grid>
                    {/* Atama Durumu */}
                    <Grid item xs={12}>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
                            {(seciliTalep.muraacatOncesi?.gorusmeYapan?.adSoyad || seciliTalep.muraacatOncesi?.gorusmeYapanAdi) ? (
                                <Chip size="small" label={`Görüşme: ${seciliTalep.muraacatOncesi?.gorusmeYapan?.adSoyad || seciliTalep.muraacatOncesi?.gorusmeYapanAdi}`}
                                    sx={{ fontSize: '0.65rem', height: 22, background: '#dcfce7', color: '#16a34a' }} />
                            ) : (
                                <Chip size="small" label="⚠️ Görüşme atanımadı" onClick={() => setActiveTab(3)}
                                    sx={{ fontSize: '0.65rem', height: 22, background: '#fef3c7', color: '#92400e', cursor: 'pointer' }} />
                            )}
                            {takipEdenAdlari(seciliTalep).length > 0 && (
                                <Chip size="small" label={`Takip: ${takipEdenAdlari(seciliTalep).join(', ')}`}
                                    sx={{ fontSize: '0.65rem', height: 22, background: '#dbeafe', color: '#1e40af' }} />
                            )}
                            {/* ☑️ Müşteri (21.09.2026): listedeki E-TUYS takip kutusu dosya detayında da olsun */}
                            {etuysTakipGorunur(seciliTalep) && (
                                <Box sx={{ ml: 'auto', px: 1, py: 0.25, border: '1px solid #bbf7d0', background: '#fff' }}>
                                    <EtuysTakipKutusu talep={seciliTalep} onDegistir={etuysDegistir} />
                                </Box>
                            )}
                        </Box>
                    </Grid>
                </Paper>

                {/* Ek Bilgiler Kartı - Her zaman göster */}
                <Paper sx={{ p: 2.5, mb: 3, border: '1px solid #e2e8f0' }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: 0.5, mb: 2 }}>
                        <InfoIcon sx={{ fontSize: 18, color: '#f59e0b' }} /> Ek Bilgiler
                    </Typography>
                    <Grid container spacing={2}>
                        <Grid item xs={12} md={3}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>GM ID</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>{seciliTalep.gmId || '-'}</Typography>
                        </Grid>
                        <Grid item xs={12} md={3}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Belge Durumu</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>{seciliTalep.belgeDurumu || '-'}</Typography>
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Belge Görüntüleme Linki</Typography>
                            {(() => {
                                // Müşteri: link bizim sistemdeki seçili belgeye gitsin (iç navigasyon)
                                const belgeId = seciliTalep.belge?._id || seciliTalep.belge;
                                const ic = belgeId ? `${seciliTalep.belgeSistemi === 'YeniTesvik' ? '/yeni-tesvik' : '/tesvik'}/${belgeId}` : '';
                                const dis = seciliTalep.belgeGoruntulemeLinki;
                                if (ic) return (
                                    <Typography variant="body2">
                                        <MuiLink component="button" type="button" onClick={() => navigate(ic)} sx={{ cursor: 'pointer' }}>Belgeyi Görüntüle →</MuiLink>
                                    </Typography>
                                );
                                if (dis) return (
                                    <Typography variant="body2"><MuiLink href={dis} target="_blank" rel="noopener">{dis}</MuiLink></Typography>
                                );
                                return <Typography variant="body2" sx={{ fontWeight: 500 }}>-</Typography>;
                            })()}
                        </Grid>
                        <Grid item xs={12}>
                            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
                                <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>Açıklama / Not</Typography>
                                {seciliTalep.durumAciklamasiTarihi && (
                                    <Typography variant="caption" sx={{ color: '#94a3b8', fontSize: '0.65rem' }}>
                                        ({new Date(seciliTalep.durumAciklamasiTarihi).toLocaleDateString('tr-TR')} tarihinde yazıldı)
                                    </Typography>
                                )}
                            </Box>
                            <Typography variant="body2" sx={{ fontWeight: 500, mt: 0.5 }}>{seciliTalep.durumAciklamasi || '-'}</Typography>
                        </Grid>
                    </Grid>
                </Paper>

                {/* Kurum Eksik (2.2.3) → Kurum Değerlendirme aktarım aksiyonu */}
                {String(seciliTalep.durum || '').startsWith('2.2.3') && (
                    <Alert severity="info" sx={{ mb: 2 }}
                        action={<Button color="inherit" size="small" variant="outlined" onClick={handleEksikTamamla}>Eksiği Tamamla → Değerlendirmeye Aktar</Button>}>
                        Kurum Eksik aşamasındasınız. Eksikler tamamlandıysa bu aşamadaki dosya ve notlar belge ekine (Dosyalar/Notlar) kaydedilip durum otomatik <strong>Kurum Değerlendirme</strong>'ye taşınır.
                    </Alert>
                )}

                {/* Ana İçerik: Sol Timeline + Sağ Panel */}
                <Grid container spacing={3}>
                    {/* Sol: İş Akışı Timeline */}
                    <Grid item xs={12} md={4}>
                        <Paper sx={{ border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                            <Box sx={{ p: 2, borderBottom: '1px solid #f1f5f9', background: '#f8fafc' }}>
                                <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    <TimelineIcon sx={{ fontSize: 18, color: '#f59e0b' }} />
                                    İş Akışı Aşamaları
                                </Typography>
                            </Box>
                            <Box sx={{ p: 2 }}>
                                <Stepper activeStep={activeStepIndex} orientation="vertical">
                                    {WORKFLOW_STEPS.map((step, index) => {
                                        const isActive = index === activeStepIndex;
                                        const isCompleted = index < activeStepIndex;
                                        const isExpanded = expandedStep === index || isActive;

                                        return (
                                            <Step key={step.key} completed={isCompleted} expanded={isExpanded}>
                                                <StepLabel
                                                    onClick={() => setExpandedStep(expandedStep === index ? null : index)}
                                                    StepIconComponent={() => (
                                                        <Avatar sx={{
                                                            width: 32, height: 32,
                                                            background: isActive ? `${step.color}` : isCompleted ? '#22c55e' : '#e2e8f0',
                                                            color: isActive || isCompleted ? 'white' : '#9ca3af',
                                                            cursor: 'pointer',
                                                            transition: 'all 0.3s',
                                                            boxShadow: isActive ? `0 0 0 3px ${step.color}30` : 'none'
                                                        }}>
                                                            {isCompleted ? <CheckCircleIcon sx={{ fontSize: 18 }} /> :
                                                                isActive ? <PlayCircleIcon sx={{ fontSize: 18 }} /> :
                                                                    React.cloneElement(step.icon, { sx: { fontSize: 16 } })}
                                                        </Avatar>
                                                    )}
                                                    sx={{ cursor: 'pointer' }}
                                                >
                                                    <Typography variant="body2" sx={{
                                                        fontWeight: isActive ? 700 : 500,
                                                        color: isActive ? step.color : isCompleted ? '#22c55e' : '#6b7280',
                                                        fontSize: '0.85rem'
                                                    }}>
                                                        {step.label}
                                                    </Typography>
                                                </StepLabel>
                                                <StepContent>
                                                    <Collapse in={isExpanded}>
                                                        <Box sx={{ pl: 1, mt: 0.5 }}>
                                                            {step.subSteps.map(sub => {
                                                                const isCurrentSub = seciliTalep.durum === sub.key;
                                                                return (
                                                                    <Box key={sub.key}
                                                                        onClick={() => handleQuickDurum(sub.key, sub.label)}
                                                                        title="Bu duruma geç"
                                                                        sx={{
                                                                        display: 'flex', alignItems: 'center', gap: 1,
                                                                        py: 0.75, px: 1, mb: 0.5,
                                                                        cursor: 'pointer',
                                                                        background: isCurrentSub ? `${step.color}10` : 'transparent',
                                                                        border: isCurrentSub ? `1px solid ${step.color}30` : '1px solid transparent',
                                                                        transition: 'all 0.2s',
                                                                        '&:hover': { background: `${step.color}18`, border: `1px solid ${step.color}40` }
                                                                    }}>
                                                                        {isCurrentSub ?
                                                                            <PlayCircleIcon sx={{ fontSize: 14, color: step.color }} /> :
                                                                            <UncheckedIcon sx={{ fontSize: 14, color: '#d1d5db' }} />
                                                                        }
                                                                        <Typography variant="caption" sx={{
                                                                            fontSize: '0.72rem',
                                                                            fontWeight: isCurrentSub ? 600 : 400,
                                                                            color: isCurrentSub ? step.color : '#6b7280'
                                                                        }}>
                                                                            {sub.label}
                                                                        </Typography>
                                                                    </Box>
                                                                );
                                                            })}
                                                        </Box>
                                                    </Collapse>
                                                </StepContent>
                                            </Step>
                                        );
                                    })}
                                </Stepper>
                            </Box>
                        </Paper>
                    </Grid>

                    {/* Sağ: Detay Panelleri */}
                    <Grid item xs={12} md={8}>
                        {/* Tab Paneli */}
                        <Paper sx={{ border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                            <Tabs
                                value={activeTab}
                                onChange={(e, v) => setActiveTab(v)}
                                variant="scrollable"
                                scrollButtons="auto"
                                allowScrollButtonsMobile
                                sx={{
                                    borderBottom: '1px solid #e2e8f0',
                                    background: '#f8fafc',
                                    '& .MuiTab-root': { textTransform: 'none', fontWeight: 500, fontSize: '0.85rem', minHeight: 48 },
                                    '& .Mui-selected': { color: '#f59e0b !important' },
                                    '& .MuiTabs-indicator': { backgroundColor: '#f59e0b' }
                                }}
                            >
                                <Tab value={0} icon={<NoteIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Notlar" />
                                <Tab value={1} icon={<FolderIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Dosyalar" />
                                <Tab value={2} icon={<HistoryIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Durum Geçmişi" />
                                <Tab value={3} icon={<PersonIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Atamalar" />
                                {/* müşteri: belge takibe "Zamanlama" sekmesi — sadece tarih.
                                    DİKKAT: sona eklenmeli, aksi halde setActiveTab(3) derin bağlantısı kayar. */}
                                <Tab value={4} icon={<ScheduleIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Zamanlama" />
                                {/* müşteri: "Ödemeler modülü birde zamanlama kısmının sağ tarafına"
                                    Zamanlama gibi bu da SONA ekleniyor — araya girerse mevcut
                                    sekme indeksleri (ve derin bağlantılar) kayar. */}
                                <Tab value={5} icon={<PaymentsIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Ödemeler" />
                                <Tab value={7} icon={<AssignmentIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Evrak Talep" />
                                {/* müşteri: "o firmaya mail göndermek için bir kutu... sadece
                                    eksikler ve uzmanların paylaştığı notları göndermek için" */}
                                <Tab value={6} icon={<MailIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Firma Maili" />
                            </Tabs>

                            <Box sx={{ p: 3 }}>
                                {activeTab === 7 && <DosyaTakipEvrakTalepPanel key={id} dosyaTakipId={id} firma={seciliTalep?.firma}
                                    onMesaj={(message, severity = 'success') => setSnackbar({ open: true, message, severity })} />}
                                {/* TAB 0: NOTLAR */}
                                {activeTab === 0 && (
                                    <Box>
                                        {/* Not ekleme formu */}
                                        <Box sx={{ display: 'flex', gap: 1.5, mb: 3 }}>
                                            <TextField
                                                fullWidth
                                                size="small"
                                                placeholder="Not yazın..."
                                                value={notText}
                                                onChange={(e) => setNotText(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleNotEkle()}
                                                multiline
                                                maxRows={3}
                                                sx={{ '& .MuiOutlinedInput-root': { } }}
                                            />
                                            <TextField
                                                select
                                                size="small"
                                                value={notAlan}
                                                onChange={(e) => setNotAlan(e.target.value)}
                                                sx={{ minWidth: 160, '& .MuiOutlinedInput-root': { } }}
                                            >
                                                <MenuItem value="genelNotlar">Genel Not</MenuItem>
                                                <MenuItem value="muraacatOncesi.gorusmeNotlari">Görüşme Notu</MenuItem>
                                                <MenuItem value="muraacatOncesi.eksikEvraklar">Eksik Evrak</MenuItem>
                                                <MenuItem value="muraacatSonrasi.kurumDegerlendirme.gorusmeNotlari">Kurum Notu</MenuItem>
                                                <MenuItem value="kurumSonuclanma.sonucNotlari">Sonuç Notu</MenuItem>
                                                <MenuItem value="sozlesmeNotlari">Sözleşme Notu</MenuItem>
                                            </TextField>
                                            {/* 🔔 Bildirim gönderilecek personeller (müşteri: notu seçtiğimiz personele bildirim düşsün) */}
                                            <TextField
                                                select
                                                size="small"
                                                label="Bildirim"
                                                value={notBildirimKisiler}
                                                onChange={(e) => setNotBildirimKisiler(
                                                    typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value
                                                )}
                                                SelectProps={{
                                                    multiple: true,
                                                    renderValue: (secili) => secili.length === 0
                                                        ? 'Kimseye'
                                                        : `${secili.length} kişi`
                                                }}
                                                sx={{ minWidth: 140, '& .MuiOutlinedInput-root': { } }}
                                            >
                                                {(Array.isArray(users) ? users : []).map(u => (
                                                    <MenuItem key={u._id || u.id} value={u._id || u.id}>
                                                        <Checkbox size="small" checked={notBildirimKisiler.indexOf(u._id || u.id) > -1} />
                                                        {u.adSoyad}
                                                    </MenuItem>
                                                ))}
                                            </TextField>
                                            <Button
                                                variant="contained"
                                                onClick={handleNotEkle}
                                                disabled={!notText.trim()}
                                                sx={{
                                                    minWidth: 48,
                                                    background: '#d97706',
                                                    '&:hover': { background: '#b45309' }
                                                }}
                                            >
                                                <SendIcon sx={{ fontSize: 18 }} />
                                            </Button>
                                        </Box>

                                        {/* Not listesi */}
                                        {renderNotlar(seciliTalep, askDeleteConfirm)}
                                    </Box>
                                )}

                                {/* TAB 1: DOSYALAR */}
                                {activeTab === 1 && (
                                    <Box>
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 1, flexWrap: 'wrap' }}>
                                            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>Yüklenen Dosyalar</Typography>
                                            {/* Dar ekranda alt alta ve tam genişlik: yan yana dizilince
                                                düğme taşıyor ve telefonda görünmez oluyordu */}
                                            <Box sx={{
                                                display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap',
                                                width: { xs: '100%', sm: 'auto' }
                                            }}>
                                                <TextField
                                                    select size="small" label="Dosya Türü" value={dosyaKategori}
                                                    onChange={(e) => setDosyaKategori(e.target.value)}
                                                    sx={{ minWidth: { xs: '100%', sm: 210 }, flex: { xs: '1 1 100%', sm: '0 0 auto' } }}
                                                >
                                                    <MenuItem value=""><em>Tür seçin…</em></MenuItem>
                                                    {DOSYA_TURLERI.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                                                </TextField>
                                                <Button
                                                    variant="outlined"
                                                    component="label"
                                                    startIcon={<CloudUploadIcon />}
                                                    disabled={!!yukleme}
                                                    fullWidth={false}
                                                    sx={{
                                                        textTransform: 'none', borderColor: '#e2e8f0', color: '#374151',
                                                        width: { xs: '100%', sm: 'auto' }
                                                    }}
                                                >
                                                    {yukleme ? 'Yükleniyor…' : 'Dosya Yükle'}
                                                    <input hidden multiple type="file" onChange={handleDosyaYukle} disabled={!!yukleme} />
                                                </Button>
                                            </Box>
                                        </Box>

                                        {/* 📤 Yükleme göstergesi — müşteri: yükleniyor mu, bağlantı mı koptu belli olsun */}
                                        <UploadProgress active={!!yukleme} {...(yukleme || {})} />

                                        {/* 🖱️ Sürükle-bırak / çoklu yükleme bölgesi */}
                                        <Box
                                            component="label"
                                            onDragOver={(e) => { e.preventDefault(); if (dosyaKategori) setDosyaDragOver(true); }}
                                            onDragLeave={() => setDosyaDragOver(false)}
                                            onDrop={handleDosyaDrop}
                                            sx={{
                                                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                                gap: 0.5, py: { xs: 3.5, sm: 2.5 }, mb: 2, px: 2,
                                                cursor: yukleme ? 'not-allowed' : 'pointer',
                                                border: '2px dashed',
                                                borderColor: dosyaDragOver ? '#f59e0b' : '#e2e8f0',
                                                background: dosyaDragOver ? '#fffbeb' : '#fafafa',
                                                transition: 'all 0.2s', opacity: yukleme ? 0.65 : 1,
                                                pointerEvents: yukleme ? 'none' : 'auto',
                                                textAlign: 'center'
                                            }}
                                        >
                                            <CloudUploadIcon sx={{ fontSize: 28, color: dosyaDragOver ? '#f59e0b' : '#94a3b8' }} />
                                            <Typography variant="body2" sx={{ color: '#475569', fontWeight: 500 }}>
                                                Dosya seçmek için dokunun
                                            </Typography>
                                            <Typography variant="caption" sx={{ color: '#94a3b8' }}>
                                                Sürükleyip bırakabilir veya Ctrl/⌘+V ile yapıştırabilirsiniz • tür ve açıklama sonraki adımda sorulur
                                            </Typography>
                                            <input hidden multiple type="file" onChange={handleDosyaYukle} disabled={!!yukleme} />
                                        </Box>

                                        {renderDosyalar(seciliTalep, askDeleteConfirm, handleAciklamaKaydet, dosyaAc)}
                                    </Box>
                                )}

                                {/* TAB 2: DURUM GEÇMİŞİ */}
                                {activeTab === 2 && (
                                    <Box>
                                        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 2 }}>Durum Değişiklik Geçmişi</Typography>
                                        {(!seciliTalep.durumGecmisi || seciliTalep.durumGecmisi.length === 0) ? (
                                            <Box sx={{ textAlign: 'center', py: 4 }}>
                                                <HistoryIcon sx={{ fontSize: 48, color: '#d1d5db', mb: 1 }} />
                                                <Typography color="textSecondary">Henüz durum değişikliği yapılmamış</Typography>
                                            </Box>
                                        ) : (
                                            <List sx={{ p: 0 }}>
                                                {/* En yeni üstte. Tarihler düzeltilebildiği için sıralama dizi sırasına değil
                                                    tarihe göre; eşit tarihte kayıt sırası korunur. */}
                                                {seciliTalep.durumGecmisi
                                                    .map((g, sira) => ({ g, sira }))
                                                    .sort((a, b) => (new Date(b.g.tarih || 0) - new Date(a.g.tarih || 0)) || (b.sira - a.sira))
                                                    .map(({ g: gecmis }, index) => (
                                                    <ListItem key={gecmis._id || index} alignItems="flex-start" sx={{ px: 0 }}
                                                        secondaryAction={gecmis._id && (
                                                            <Tooltip title="Bu geçmiş kaydını sil">
                                                                <IconButton size="small" onClick={() => gecmisSil(gecmis._id)}
                                                                    sx={{ color: '#ef4444', '&:hover': { background: '#fef2f2' } }}>
                                                                    <DeleteIcon sx={{ fontSize: 16 }} />
                                                                </IconButton>
                                                            </Tooltip>
                                                        )}>
                                                        <ListItemAvatar>
                                                            <Avatar sx={{ width: 32, height: 32, background: '#f59e0b', fontSize: '0.75rem' }}>
                                                                {index + 1}
                                                            </Avatar>
                                                        </ListItemAvatar>
                                                        <ListItemText
                                                            primary={
                                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                                                    <Chip label={DURUM_ETIKETLERI[gecmis.oncekiDurum] || gecmis.oncekiDurum} size="small"
                                                                        sx={{ fontSize: '0.65rem', height: 22, background: '#fee2e2', color: '#dc2626' }} />
                                                                    <Typography variant="caption" sx={{ color: '#9ca3af' }}>→</Typography>
                                                                    <Chip label={DURUM_ETIKETLERI[gecmis.yeniDurum] || gecmis.yeniDurum} size="small"
                                                                        sx={{ fontSize: '0.65rem', height: 22, background: '#dcfce7', color: '#16a34a' }} />
                                                                </Box>
                                                            }
                                                            secondary={
                                                                <Typography variant="caption" component="div" sx={{ color: '#64748b', mt: 0.5, display: 'block' }}>
                                                                    {gecmis.degistirenAdi || 'Sistem'} • <GecmisTarihi gecmis={gecmis} onKaydet={gecmisTarihiKaydet} />
                                                                    {gecmis.aciklama && <><br /><em>"{gecmis.aciklama}"</em></>}
                                                                </Typography>
                                                            }
                                                        />
                                                    </ListItem>
                                                ))}
                                            </List>
                                        )}
                                    </Box>
                                )}

                                {/* TAB 3: ATAMALAR */}
                                {activeTab === 3 && (
                                    <Box>
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                                            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>Personel Atamaları</Typography>
                                            {!atamaEditing ? (
                                                <Button size="small" startIcon={<EditIcon />} onClick={() => {
                                                    setAtamaEditing(true);
                                                    setAtamaData({
                                                        'muraacatOncesi.gorusmeYapan': seciliTalep.muraacatOncesi?.gorusmeYapan?._id || '',
                                                        'muraacatOncesi.gorusmeYapanAdi': seciliTalep.muraacatOncesi?.gorusmeYapanAdi || '',
                                                        'muraacatOncesi.muraacatHazirlayanPersonel': seciliTalep.muraacatOncesi?.muraacatHazirlayanPersonel?._id || '',
                                                        'muraacatOncesi.muraacatHazirlayanAdi': seciliTalep.muraacatOncesi?.muraacatHazirlayanAdi || '',
                                                        'muraacatSonrasi.takibiYapanPersonel': seciliTalep.muraacatSonrasi?.takibiYapanPersonel?._id || '',
                                                        'muraacatSonrasi.takibiYapanAdi': seciliTalep.muraacatSonrasi?.takibiYapanAdi || '',
                                                        'muraacatSonrasi.ekTakipEdenler': (seciliTalep.muraacatSonrasi?.ekTakipEdenler || []).map((k) => k?._id || k).filter(Boolean),
                                                        'kurumSonuclanma.personel': seciliTalep.kurumSonuclanma?.personel?._id || '',
                                                        'kurumSonuclanma.personelAdi': seciliTalep.kurumSonuclanma?.personelAdi || '',
                                                        'muraacatSonrasi.kurumDegerlendirme.kurumDaire': seciliTalep.muraacatSonrasi?.kurumDegerlendirme?.kurumDaire || '',
                                                        'muraacatSonrasi.kurumDegerlendirme.daireUzman': seciliTalep.muraacatSonrasi?.kurumDegerlendirme?.daireUzman || ''
                                                    });
                                                }} sx={{ textTransform: 'none' }}>Düzenle</Button>
                                            ) : (
                                                <Box sx={{ display: 'flex', gap: 1 }}>
                                                    <Button size="small" onClick={() => setAtamaEditing(false)} sx={{ textTransform: 'none' }}>İptal</Button>
                                                    <Button size="small" variant="contained" startIcon={<SaveIcon />} onClick={handleAtamaKaydet}
                                                        sx={{ textTransform: 'none', background: '#059669' }}>Kaydet</Button>
                                                </Box>
                                            )}
                                        </Box>
                                        <Grid container spacing={2}>
                                            {[
                                                { label: 'Görüşme Yapan', idKey: 'muraacatOncesi.gorusmeYapan', nameKey: 'muraacatOncesi.gorusmeYapanAdi', value: seciliTalep.muraacatOncesi?.gorusmeYapan?.adSoyad || seciliTalep.muraacatOncesi?.gorusmeYapanAdi },
                                                { label: 'Müracaat Hazırlayan', idKey: 'muraacatOncesi.muraacatHazirlayanPersonel', nameKey: 'muraacatOncesi.muraacatHazirlayanAdi', value: seciliTalep.muraacatOncesi?.muraacatHazirlayanPersonel?.adSoyad || seciliTalep.muraacatOncesi?.muraacatHazirlayanAdi },
                                                // Müşteri (13.10.2026): "takibi yapan kısmına birden fazla kişi atayabilelim" — ilk seçilen birincil
                                                { label: 'Takibi Yapan', idKey: 'muraacatSonrasi.takibiYapanPersonel', nameKey: 'muraacatSonrasi.takibiYapanAdi', coklu: true, value: takipEdenAdlari(seciliTalep).join(', ') },
                                                { label: 'Sonuçlama Personeli', idKey: 'kurumSonuclanma.personel', nameKey: 'kurumSonuclanma.personelAdi', value: seciliTalep.kurumSonuclanma?.personel?.adSoyad || seciliTalep.kurumSonuclanma?.personelAdi }
                                            ].map((atama, i) => (
                                                <Grid item xs={12} md={6} key={i}>
                                                    <Paper sx={{ p: 2, border: '1px solid #e2e8f0', background: atama.value ? '#f0fdf4' : '#f9fafb' }}>
                                                        <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem', mb: 0.5, display: 'block' }}>
                                                            {atama.label}
                                                        </Typography>
                                                        {atamaEditing && atama.coklu ? (
                                                            <Autocomplete multiple size="small"
                                                                options={(Array.isArray(users) ? users : []).map((u) => String(u._id || u.id))}
                                                                getOptionLabel={(id) => (users || []).find((u) => String(u._id || u.id) === String(id))?.adSoyad || ''}
                                                                value={[atamaData[atama.idKey], ...(atamaData['muraacatSonrasi.ekTakipEdenler'] || [])].filter(Boolean).map(String)}
                                                                onChange={(e, secilen) => {
                                                                    const [birincil = '', ...ekler] = secilen;
                                                                    const user = (users || []).find((u) => String(u._id || u.id) === String(birincil));
                                                                    setAtamaData((prev) => ({
                                                                        ...prev,
                                                                        [atama.idKey]: birincil,
                                                                        [atama.nameKey]: user?.adSoyad || '',
                                                                        'muraacatSonrasi.ekTakipEdenler': ekler
                                                                    }));
                                                                }}
                                                                renderInput={(params) => <TextField {...params} placeholder="Kişi ekleyin" helperText="Birden fazla kişi seçebilirsiniz" />} />
                                                        ) : atamaEditing ? (
                                                            <TextField select fullWidth size="small" value={atamaData[atama.idKey] || ''}
                                                                onChange={(e) => {
                                                                    const user = users.find(u => (u._id || u.id) === e.target.value);
                                                                    setAtamaData(prev => ({ ...prev, [atama.idKey]: e.target.value, [atama.nameKey]: user?.adSoyad || '' }));
                                                                }}>
                                                                <MenuItem value=""><em>Seçiniz</em></MenuItem>
                                                                {(Array.isArray(users) ? users : []).map(u => (
                                                                    <MenuItem key={u._id || u.id} value={u._id || u.id}>{u.adSoyad}</MenuItem>
                                                                ))}
                                                            </TextField>
                                                        ) : (
                                                            <Typography variant="body2" sx={{ fontWeight: 500, color: atama.value ? '#1e293b' : '#9ca3af' }}>
                                                                {atama.value || 'Atanmadı'}
                                                            </Typography>
                                                        )}
                                                    </Paper>
                                                </Grid>
                                            ))}

                                            {/* Kurum Bilgileri */}
                                            <Grid item xs={12} md={6}>
                                                <Paper sx={{ p: 2, border: '1px solid #e2e8f0' }}>
                                                    <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem', mb: 0.5, display: 'block' }}>Kurum Dairesi</Typography>
                                                    {atamaEditing ? (
                                                        <Autocomplete freeSolo size="small" options={oneriler.daireler}
                                                            value={atamaData['muraacatSonrasi.kurumDegerlendirme.kurumDaire'] || ''}
                                                            onInputChange={(e, v) => setAtamaData(prev => ({ ...prev, 'muraacatSonrasi.kurumDegerlendirme.kurumDaire': v || '' }))}
                                                            renderOption={(props, option) => (
                                                                <li {...props} key={option} style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                                    <span style={{ flex: 1 }}>{option}</span>
                                                                    <IconButton size="small" edge="end" title="Öneriyi kaldır"
                                                                        onClick={(e) => { e.stopPropagation(); oneriKaldir('kurumDaire', option); }}>
                                                                        <DeleteIcon sx={{ fontSize: 15, color: '#ef4444' }} />
                                                                    </IconButton>
                                                                </li>
                                                            )}
                                                            renderInput={(params) => <TextField {...params} fullWidth size="small" placeholder="Daire seçin veya yazın" />} />
                                                    ) : (
                                                        <Typography variant="body2" sx={{ fontWeight: 500 }}>{seciliTalep.muraacatSonrasi?.kurumDegerlendirme?.kurumDaire || 'Belirtilmedi'}</Typography>
                                                    )}
                                                </Paper>
                                            </Grid>
                                            <Grid item xs={12} md={6}>
                                                <Paper sx={{ p: 2, border: '1px solid #e2e8f0' }}>
                                                    {/* müşteri: "kurum bekleniyor" seçildikten sonra uzman kaydetmek zorunlu */}
                                                    <Typography variant="caption" sx={{ color: uzmanZorunlu && !uzmanDolu ? '#dc2626' : '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem', mb: 0.5, display: 'block' }}>
                                                        Daire Uzmanı{uzmanZorunlu ? ' *' : ''}
                                                    </Typography>
                                                    {atamaEditing ? (
                                                        <Autocomplete freeSolo size="small" options={oneriler.uzmanlar}
                                                            value={atamaData['muraacatSonrasi.kurumDegerlendirme.daireUzman'] || ''}
                                                            onInputChange={(e, v) => setAtamaData(prev => ({ ...prev, 'muraacatSonrasi.kurumDegerlendirme.daireUzman': v || '' }))}
                                                            renderOption={(props, option) => (
                                                                <li {...props} key={option} style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                                    <span style={{ flex: 1 }}>{option}</span>
                                                                    <IconButton size="small" edge="end" title="Öneriyi kaldır"
                                                                        onClick={(e) => { e.stopPropagation(); oneriKaldir('daireUzman', option); }}>
                                                                        <DeleteIcon sx={{ fontSize: 15, color: '#ef4444' }} />
                                                                    </IconButton>
                                                                </li>
                                                            )}
                                                            renderInput={(params) => (
                                                                <TextField {...params} fullWidth size="small" placeholder="Uzman seçin veya yazın"
                                                                    error={uzmanZorunlu && !String(atamaData['muraacatSonrasi.kurumDegerlendirme.daireUzman'] || '').trim()}
                                                                    helperText={uzmanZorunlu && !String(atamaData['muraacatSonrasi.kurumDegerlendirme.daireUzman'] || '').trim()
                                                                        ? '"Kurum Bekleniyor" aşamasında bu alan zorunludur'
                                                                        : ''} />
                                                            )} />
                                                    ) : (
                                                        <Typography variant="body2" sx={{ fontWeight: 500, color: uzmanZorunlu && !uzmanDolu ? '#dc2626' : 'inherit' }}>
                                                            {seciliTalep.muraacatSonrasi?.kurumDegerlendirme?.daireUzman || (uzmanZorunlu ? 'Zorunlu — lütfen doldurun' : 'Belirtilmedi')}
                                                        </Typography>
                                                    )}
                                                </Paper>
                                            </Grid>
                                        </Grid>
                                    </Box>
                                )}

                                {/* TAB 4: ZAMANLAMA — müşteri: 4 tarih, sadece tarih yazılacak */}
                                {activeTab === 4 && (
                                    <Box>
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                                            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>Zamanlama</Typography>
                                            {!zamanlamaEditing ? (
                                                <Button size="small" startIcon={<EditIcon />} onClick={handleZamanlamaDuzenle} sx={{ textTransform: 'none' }}>Düzenle</Button>
                                            ) : (
                                                <Box sx={{ display: 'flex', gap: 1 }}>
                                                    <Button size="small" onClick={() => setZamanlamaEditing(false)} sx={{ textTransform: 'none' }}>İptal</Button>
                                                    <Button size="small" variant="contained" startIcon={<SaveIcon />} onClick={handleZamanlamaKaydet}
                                                        sx={{ textTransform: 'none', background: '#059669' }}>Kaydet</Button>
                                                </Box>
                                            )}
                                        </Box>
                                        <Grid container spacing={2}>
                                            {ZAMANLAMA_ALANLARI.map((alan) => (
                                                <Grid item xs={12} sm={6} key={alan.key}>
                                                    <Paper sx={{ p: 2, border: '1px solid #e2e8f0' }}>
                                                        <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem', mb: 0.5, display: 'block' }}>
                                                            {alan.label}
                                                        </Typography>
                                                        {zamanlamaEditing ? (
                                                            <TextField
                                                                fullWidth
                                                                size="small"
                                                                type="date"
                                                                InputLabelProps={{ shrink: true }}
                                                                value={zamanlamaData[alan.key] || ''}
                                                                onChange={(e) => setZamanlamaData((prev) => ({ ...prev, [alan.key]: e.target.value }))}
                                                                // Müşteri: "şu kısma tarih kopyala yapıştır ekleyebilir miyiz".
                                                                // <input type="date"> yapıştırılan "31.05.2027" gibi metni kabul
                                                                // etmez, sessizce yutar. Yardımcı metni ISO'ya çevirip alana yazar
                                                                // (firma formundaki tarih alanlarıyla aynı davranış).
                                                                inputProps={{
                                                                    onPaste: createFormDatePasteHandler(setZamanlamaData, alan.key)
                                                                }}
                                                            />
                                                        ) : (
                                                            <Typography variant="body2" sx={{ fontWeight: 500 }}>
                                                                {alan.oku(seciliTalep) ? new Date(alan.oku(seciliTalep)).toLocaleDateString('tr-TR') : 'Belirtilmedi'}
                                                            </Typography>
                                                        )}
                                                    </Paper>
                                                </Grid>
                                            ))}
                                        </Grid>
                                    </Box>
                                )}

                                {/* TAB 5: ÖDEMELER
                                    Müşteri: "1. Faturası ... seçeneği, 2. Harcı kim ödedi firma-biz seçimli";
                                    fatura durumu 15.09.2026'da "kesildi / kesilmedi / avans" oldu.
                                    Altında mini cari tablo (TalepCariPaneli): "2 sütun olarak SOL tarafta
                                    Ödenen Belge ... SAĞ tarafta Banka ... gelen-gideni yeşil/kırmızı".
                                    Hareketler firmanın carisine yazılır; dekont/makbuz orada yüklenir. */}
                                {activeTab === 5 && (
                                    <Box>
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                                            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>Ödemeler</Typography>
                                            {!odemeEditing ? (
                                                <Button size="small" startIcon={<EditIcon />} onClick={handleOdemeDuzenle} sx={{ textTransform: 'none' }}>Düzenle</Button>
                                            ) : (
                                                <Box sx={{ display: 'flex', gap: 1 }}>
                                                    <Button size="small" onClick={() => setOdemeEditing(false)} sx={{ textTransform: 'none' }}>İptal</Button>
                                                    <Button size="small" variant="contained" startIcon={<SaveIcon />} onClick={handleOdemeKaydet}
                                                        sx={{ textTransform: 'none', background: '#059669' }}>Kaydet</Button>
                                                </Box>
                                            )}
                                        </Box>

                                        <Grid container spacing={2}>
                                            {ODEME_ALANLARI.map((alan) => (
                                                <Grid item xs={12} sm={6} key={alan.key}>
                                                    <Paper sx={{ p: 2, border: '1px solid #e2e8f0' }}>
                                                        <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem', mb: 0.5, display: 'block' }}>
                                                            {alan.label}
                                                        </Typography>
                                                        {odemeEditing ? (
                                                            <TextField
                                                                fullWidth select size="small"
                                                                value={odemeData[alan.key] ?? ''}
                                                                onChange={(e) => setOdemeData((prev) => ({ ...prev, [alan.key]: e.target.value }))}
                                                            >
                                                                <MenuItem value=""><em>Belirtilmedi</em></MenuItem>
                                                                {alan.secenekler.map((s) => (
                                                                    <MenuItem key={s.deger} value={s.deger}>{s.etiket}</MenuItem>
                                                                ))}
                                                            </TextField>
                                                        ) : (
                                                            <Typography variant="body2" sx={{ fontWeight: 500 }}>
                                                                {alan.secenekler.find((s) => s.deger === alan.oku(seciliTalep))?.etiket || 'Belirtilmedi'}
                                                            </Typography>
                                                        )}
                                                    </Paper>
                                                </Grid>
                                            ))}

                                            <Grid item xs={12}>
                                                <Paper sx={{ p: 2, border: '1px solid #e2e8f0' }}>
                                                    <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem', mb: 0.5, display: 'block' }}>
                                                        Ödeme Notu
                                                    </Typography>
                                                    {odemeEditing ? (
                                                        <TextField
                                                            fullWidth multiline minRows={2} size="small"
                                                            placeholder="Örn. Harcın yarısı 12.09 tarihinde ödendi, kalanı belge çıkınca"
                                                            value={odemeData['odeme.notlar'] ?? ''}
                                                            onChange={(e) => setOdemeData((prev) => ({ ...prev, 'odeme.notlar': e.target.value }))}
                                                            inputProps={{ maxLength: 1000 }}
                                                        />
                                                    ) : (
                                                        <Typography variant="body2" sx={{ fontWeight: 500, whiteSpace: 'pre-wrap' }}>
                                                            {seciliTalep?.odeme?.notlar || 'Not yok'}
                                                        </Typography>
                                                    )}
                                                </Paper>
                                            </Grid>
                                        </Grid>

                                        {seciliTalep?.odeme?.guncellemeTarihi && (
                                            <Typography variant="caption" sx={{ color: '#94a3b8', mt: 1.5, display: 'block' }}>
                                                Son güncelleme: {new Date(seciliTalep.odeme.guncellemeTarihi).toLocaleString('tr-TR')}
                                            </Typography>
                                        )}

                                        <TalepCariPaneli
                                            talepId={id}
                                            firmaId={seciliTalep?.firma?._id}
                                            onMesaj={(message, severity) => setSnackbar({ open: true, message, severity })}
                                        />
                                    </Box>
                                )}

                                {/* TAB 6: FİRMA MAİLİ
                                    Müşteri: "küçük bir modül gibi sadece eksikler ve uzmanların
                                    paylaştığı notları göndermek için, ama ek gönderebilelim yine.
                                    Aşırı komplex olmasına gerek yok."
                                    Bu yüzden şablon yönetimi/zamanlama yok: sunucu eksikleri ve
                                    notları toplayıp taslak öneriyor, kullanıcı düzenleyip yolluyor. */}
                                {activeTab === 6 && (
                                    <Box>
                                        {/* 📎 Müşteri (22.09.2026): İşlem & Evrak'taki evrak talebi ("mailde iste" dahil) burada
                                            da, birebir aynı ekranla — dar alana sığmadığı için pencerede açılıyor */}
                                        <BelgeTakipEvrakTalepleri
                                            dosyaTakipId={id}
                                            firma={seciliTalep?.firma?._id ? seciliTalep.firma : null}
                                            onMesaj={(message, severity) => setSnackbar({ open: true, message, severity })}
                                        />
                                        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                                            Firma Maili (eksikler ve notlar)
                                        </Typography>
                                        {!mailTaslak ? (
                                            <Box sx={{ textAlign: 'center', py: 4 }}>
                                                <Button variant="contained" startIcon={<MailIcon />} onClick={() => mailTaslakYukle()}
                                                    disabled={loading || mailYukleniyor || mailGonderiliyor} sx={{ textTransform: 'none' }}>
                                                    {mailYukleniyor ? 'Hazırlanıyor…' : 'Mail Taslağı Hazırla'}
                                                </Button>
                                                <Typography variant="caption" sx={{ display: 'block', mt: 1.5, color: '#64748b' }}>
                                                    Firmadan beklenen eksikler ve uzman notları otomatik toplanır;
                                                    metni göndermeden önce düzenleyebilirsiniz.
                                                </Typography>
                                            </Box>
                                        ) : (
                                            <Box>
                                                {!mailTaslak.smtpHazir && (
                                                    <Alert severity="warning" sx={{ mb: 2 }}>
                                                        SMTP yapılandırması eksik — mail gönderilemez. Sunucu ayarlarını kontrol edin.
                                                    </Alert>
                                                )}
                                                <Grid container spacing={2}>
                                                    {/* Müşteri (21.09.2026): İşlem & Evrak'taki mail şablonu burada da kullanılsın */}
                                                    <Grid item xs={12}>
                                                        <TextField select fullWidth size="small" label="Mail şablonu"
                                                            value={mailTaslak.sablonId || 'standart'}
                                                            onChange={(e) => mailSablonuDegistir(e.target.value)}
                                                            disabled={mailYukleniyor || mailGonderiliyor}
                                                            helperText="Şablonlar İşlem & Evrak › İşlem Türleri'nden gelir; {evrakListesi} yerine firmadan beklenen eksikler ve notlar yazılır.">
                                                            {(mailTaslak.sablonlar || []).map((s) => (
                                                                <MenuItem key={s._id} value={s._id}>İşlem & Evrak: {s.ad}</MenuItem>
                                                            ))}
                                                            <MenuItem value="standart">Belge Takip standart metni</MenuItem>
                                                        </TextField>
                                                    </Grid>
                                                    <Grid item xs={12} sm={6}>
                                                        <TextField fullWidth size="small" label="Alıcı(lar)"
                                                            placeholder="ornek@firma.com, ikinci@firma.com"
                                                            value={mailTaslak.alici} disabled={mailGonderiliyor}
                                                            onChange={(e) => setMailTaslak((p) => ({ ...p, alici: e.target.value }))}
                                                            helperText="Birden fazla adres virgülle ayrılır" />
                                                        {/* müşteri: "firma bilgilerindeki maili otomatik çekebilir mi? Yetkili kişileri çekse
                                                            olur. Sonrasında bizim yazdığımız mailleri kaydedebilir" — kayıtlı ve daha önce
                                                            kullanılan adresler tek tıkla eklenir */}
                                                        {eklenebilirOneriler(mailTaslak.adresOnerileri, mailTaslak.alici, mailTaslak.cc).length > 0 && (
                                                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                                                                {eklenebilirOneriler(mailTaslak.adresOnerileri, mailTaslak.alici, mailTaslak.cc).map((o) => (
                                                                    <Chip key={o.adres} size="small" variant="outlined" icon={<AddIcon />}
                                                                        label={`${o.adres} · ${o.etiket}`}
                                                                        disabled={mailGonderiliyor} onClick={() => setMailTaslak((p) => ({ ...p, alici: adresEkle(p.alici, o.adres) }))}
                                                                        sx={{ maxWidth: '100%' }} />
                                                                ))}
                                                            </Box>
                                                        )}
                                                    </Grid>
                                                    <Grid item xs={12} sm={6}>
                                                        <TextField fullWidth size="small" label="CC (opsiyonel)"
                                                            value={mailTaslak.cc || ''} disabled={mailGonderiliyor}
                                                            onChange={(e) => setMailTaslak((p) => ({ ...p, cc: e.target.value }))} />
                                                    </Grid>
                                                    <Grid item xs={12}>
                                                        <TextField fullWidth size="small" label="Konu"
                                                            value={mailTaslak.konu} disabled={mailGonderiliyor}
                                                            onChange={(e) => setMailTaslak((p) => ({ ...p, konu: e.target.value }))} />
                                                    </Grid>
                                                    <Grid item xs={12}>
                                                        <TextField fullWidth multiline minRows={10} label="Mail Metni"
                                                            value={mailTaslak.govde} disabled={mailYukleniyor || mailGonderiliyor}
                                                            onChange={(e) => { govdeElleDegistiRef.current = true; setMailTaslak((p) => ({ ...p, govde: e.target.value })); }} />
                                                    </Grid>
                                                </Grid>

                                                {/* müşteri: "firma mailine yükleme linki koyabilir miyiz" */}
                                                {mailTaslak.yuklemeLinki && (
                                                    <Alert severity="info" sx={{ mt: 2, '& .MuiAlert-message': { minWidth: 0, flex: 1 } }}
                                                        action={
                                                            <Button size="small" startIcon={<ContentCopyIcon />} sx={{ textTransform: 'none' }}
                                                                onClick={() => baglantiKopyala(mailTaslak.yuklemeLinki)}>
                                                                Kopyala
                                                            </Button>
                                                        }>
                                                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                                            Firma yükleme bağlantısı metne eklendi
                                                        </Typography>
                                                        <Typography variant="caption" sx={{ display: 'block', wordBreak: 'break-all' }}>
                                                            {mailTaslak.yuklemeLinki}
                                                        </Typography>
                                                        <Typography variant="caption" sx={{ display: 'block', color: '#475569' }}>
                                                            Firmanın bu bağlantıdan gönderdiği dosyalar aşağıda "Firmadan Gelen Belgeler" bölümünde görünür.
                                                        </Typography>
                                                    </Alert>
                                                )}

                                                {mailTaslak.dosyalar?.length > 0 && (
                                                    <Paper sx={{ p: 2, mt: 2, border: '1px solid #e2e8f0' }}>
                                                        <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569', display: 'block', mb: 1 }}>
                                                            Ek olarak gönderilecek dosyalar ({mailEkler.length}/{mailTaslak.dosyalar.length})
                                                        </Typography>
                                                        <Box sx={{ maxHeight: 200, overflowY: 'auto' }}>
                                                            {mailTaslak.dosyalar.map((d) => (
                                                                <FormControlLabel key={d._id}
                                                                    sx={{ display: 'flex', alignItems: 'flex-start', ml: 0, mb: 0.25 }}
                                                                    control={<Checkbox size="small" sx={{ pt: 0.25 }}
                                                                        checked={mailEkler.includes(d._id)} disabled={mailGonderiliyor}
                                                                        onChange={() => setMailEkler((p) => p.includes(d._id)
                                                                            ? p.filter((x) => x !== d._id) : [...p, d._id])} />}
                                                                    label={
                                                                        <Box>
                                                                            <Typography variant="body2">{d.dosyaAdi}</Typography>
                                                                            {(d.kategori || d.aciklama) && (
                                                                                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>
                                                                                    {[d.kategori, d.aciklama].filter(Boolean).join(' — ')}
                                                                                </Typography>
                                                                            )}
                                                                        </Box>
                                                                    } />
                                                            ))}
                                                        </Box>
                                                    </Paper>
                                                )}

                                                <Box sx={{ display: 'flex', gap: 1, mt: 2, justifyContent: 'flex-end' }}>
                                                    <Button onClick={mailTaslagindanVazgec} disabled={mailGonderiliyor} sx={{ textTransform: 'none' }}>
                                                        Vazgeç
                                                    </Button>
                                                    <Button variant="contained" startIcon={<MailIcon />} onClick={firmaMailiGonder}
                                                        disabled={loading || mailYukleniyor || mailGonderiliyor || !mailTaslak.smtpHazir}
                                                        sx={{ textTransform: 'none', background: '#059669' }}>
                                                        {mailGonderiliyor ? 'Gönderiliyor…' : 'Gönder'}
                                                    </Button>
                                                </Box>
                                            </Box>
                                        )}

                                        {/* müşteri: "yüklenen belgeler belge takipde firma maili- gelen gibi bir alt kısımda
                                            görünebilir" — dosyalar talebin kendi listesinde durur, burada süzülüp gösterilir */}
                                        {firmadanGelenler.length > 0 && (
                                            <Box sx={{ mt: 3 }}>
                                                <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                                                    Firmadan Gelen Belgeler ({firmadanGelenler.length})
                                                </Typography>
                                                {firmadanGelenler.map((d) => (
                                                    <Paper key={d._id} sx={{ p: 1.5, mb: 1, border: '1px solid #bbf7d0', background: '#f0fdf4', display: 'flex', alignItems: 'center', gap: 1 }}>
                                                        <AttachFileIcon sx={{ color: '#059669', fontSize: 20 }} />
                                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                                            <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>{d.dosyaAdi}</Typography>
                                                            <Typography variant="caption" sx={{ color: '#475569', display: 'block' }}>
                                                                {[d.aciklama, d.yukleyenAdi, d.yuklemeTarihi ? new Date(d.yuklemeTarihi).toLocaleString('tr-TR') : '']
                                                                    .filter(Boolean).join(' · ')}
                                                            </Typography>
                                                        </Box>
                                                        <Tooltip title="Aç / Görüntüle">
                                                            <IconButton size="small" aria-label={`${d.dosyaAdi} önizle`} onClick={() => dosyaAc(seciliTalep._id, d)}>
                                                                <LinkIcon sx={{ fontSize: 18, color: '#8b5cf6' }} />
                                                            </IconButton>
                                                        </Tooltip>
                                                        <Tooltip title="İndir">
                                                            <IconButton size="small" onClick={() => dosyaIndir(seciliTalep._id, d)}>
                                                                <DownloadIcon sx={{ fontSize: 18, color: '#3b82f6' }} />
                                                            </IconButton>
                                                        </Tooltip>
                                                    </Paper>
                                                ))}
                                            </Box>
                                        )}

                                        {/* Geçmiş — "firmaya ne yazmıştık, ne zaman" */}
                                        {seciliTalep?.firmaMailleri?.length > 0 && (
                                            <Box sx={{ mt: 3 }}>
                                                <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                                                    Gönderilen Mailler ({seciliTalep.firmaMailleri.length})
                                                </Typography>
                                                {[...seciliTalep.firmaMailleri].reverse().map((m) => (
                                                    <Paper key={m._id} sx={{ p: 1.5, mb: 1, border: '1px solid #e2e8f0' }}>
                                                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{m.konu}</Typography>
                                                        <Typography variant="caption" sx={{ color: '#64748b', display: 'block' }}>
                                                            {(m.alicilar || []).join(', ')} · {new Date(m.tarih).toLocaleString('tr-TR')}
                                                            {m.cc?.length ? ` · CC: ${m.cc.join(', ')}` : ''}
                                                            {m.gonderenAdi ? ` · ${m.gonderenAdi}` : ''}
                                                            {m.ekDosyaAdlari?.length ? ` · ${m.ekDosyaAdlari.length} ek` : ''}
                                                        </Typography>
                                                        {m.reddedilenler?.length > 0 && (
                                                            <Typography variant="caption" color="warning.dark" sx={{ display: 'block' }}>
                                                                SMTP reddetti: {m.reddedilenler.join(', ')}
                                                            </Typography>
                                                        )}
                                                        <Typography variant="caption" sx={{ display: 'block', mt: 0.5, whiteSpace: 'pre-wrap', color: '#475569' }}>
                                                            {String(m.govde || '').slice(0, 300)}{String(m.govde || '').length > 300 ? '…' : ''}
                                                        </Typography>
                                                    </Paper>
                                                ))}
                                            </Box>
                                        )}
                                    </Box>
                                )}
                            </Box>
                        </Paper>
                    </Grid>
                </Grid>

                {/* Durum Değiştir Dialog */}
                <Dialog open={durumDialog.open} onClose={() => setDurumDialog({ open: false, yeniDurum: '', aciklama: '' })} maxWidth="sm" fullWidth fullScreen={darEkran}>
                    <DialogTitle sx={{ fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>
                        🔄 Durum Değiştir
                    </DialogTitle>
                    <DialogContent sx={{ pt: '16px !important' }}>
                        <Typography variant="body2" sx={{ color: '#64748b', mb: 2 }}>
                            Mevcut durum: <strong>{DURUM_ETIKETLERI[seciliTalep?.durum] || seciliTalep?.durum}</strong>
                        </Typography>
                        <TextField
                            fullWidth
                            select
                            label="Yeni Durum *"
                            value={durumDialog.yeniDurum}
                            onChange={(e) => setDurumDialog(prev => ({ ...prev, yeniDurum: e.target.value }))}
                            sx={{ mb: 2 }}
                        >
                            {SECILEBILIR_DURUMLAR.map((key) => (
                                <MenuItem key={key} value={key} disabled={key === seciliTalep?.durum}>
                                    {DURUM_ETIKETLERI[key] || key}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            fullWidth
                            multiline
                            rows={3}
                            label="Açıklama (Opsiyonel)"
                            value={durumDialog.aciklama}
                            onChange={(e) => setDurumDialog(prev => ({ ...prev, aciklama: e.target.value }))}
                            placeholder="Durum değişikliği hakkında not yazın..."
                        />
                    </DialogContent>
                    <DialogActions sx={{ p: 2, borderTop: '1px solid #e2e8f0' }}>
                        <Button onClick={() => setDurumDialog({ open: false, yeniDurum: '', aciklama: '' })} sx={{ textTransform: 'none' }}>
                            İptal
                        </Button>
                        <Button
                            variant="contained"
                            onClick={handleDurumDegistir}
                            disabled={!durumDialog.yeniDurum || loading}
                            sx={{
                                textTransform: 'none',
                                background: '#d97706',
                                '&:hover': { background: '#b45309' }
                            }}
                        >
                            Durumu Güncelle
                        </Button>
                    </DialogActions>
                </Dialog>

                <DosyaOnizlemeDialog dosya={onizleme} onClose={() => setOnizleme(null)} />

                {/* Snackbar */}
                <Snackbar
                    open={snackbar.open}
                    autoHideDuration={3000}
                    onClose={() => setSnackbar(prev => ({ ...prev, open: false }))}
                    anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                >
                    <Alert severity={snackbar.severity} onClose={() => setSnackbar(prev => ({ ...prev, open: false }))}>
                        {snackbar.message}
                    </Alert>
                </Snackbar>

                {/* Silme Onay Dialogı */}
                <Dialog open={confirmDialog.open} onClose={() => setConfirmDialog({ open: false, type: '', id: '', alan: '', label: '' })} maxWidth="xs" fullWidth>
                    <DialogTitle sx={{ fontWeight: 600, borderBottom: '1px solid #e2e8f0' }}>
                        ⚠️ Silme Onayı
                    </DialogTitle>
                    <DialogContent sx={{ pt: '16px !important' }}>
                        <Typography variant="body2" sx={{ color: '#374151' }}>
                            {confirmDialog.type === 'not'
                                ? `Bu notu silmek istediğinize emin misiniz?${confirmDialog.label ? `\n"${confirmDialog.label}"` : ''}`
                                : `Bu dosyayı silmek istediğinize emin misiniz?${confirmDialog.label ? `\n"${confirmDialog.label}"` : ''}`
                            }
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#ef4444', mt: 1, display: 'block' }}>
                            Bu işlem geri alınamaz.
                        </Typography>
                    </DialogContent>
                    <DialogActions sx={{ p: 2, borderTop: '1px solid #e2e8f0' }}>
                        <Button onClick={() => setConfirmDialog({ open: false, type: '', id: '', alan: '', label: '' })} sx={{ textTransform: 'none' }}>
                            İptal
                        </Button>
                        <Button
                            variant="contained"
                            color="error"
                            onClick={handleConfirmDelete}
                            sx={{ textTransform: 'none' }}
                        >
                            Sil
                        </Button>
                    </DialogActions>
                </Dialog>

                {/* 📝 Yükleme öncesi zorunlu açıklama (müşteri talebi) */}
                <YuklemeAciklamaDialog
                    open={aciklamaDialog.open}
                    dosyalar={aciklamaDialog.dosyalar}
                    kategori={dosyaKategori}
                    turler={DOSYA_TURLERI}
                    onKategoriChange={setDosyaKategori}
                    onIptal={() => setAciklamaDialog({ open: false, dosyalar: [] })}
                    onOnayla={dosyalariYukle}
                />
            </Box>
        </LayoutWrapper>
    );
};

// ============================================================================
// YARDIMCI RENDER FONKSİYONLARI
// ============================================================================

function renderNotlar(talep, onNotSil) {
    const tumNotlar = [];

    // Genel notlar
    (talep.genelNotlar || []).forEach(n => tumNotlar.push({ ...n, kaynak: 'Genel Not', alan: 'genelNotlar' }));
    (talep.muraacatOncesi?.gorusmeNotlari || []).forEach(n => tumNotlar.push({ ...n, kaynak: 'Görüşme Notu', alan: 'muraacatOncesi.gorusmeNotlari' }));
    (talep.muraacatOncesi?.muraacatGorusmeNotlari || []).forEach(n => tumNotlar.push({ ...n, kaynak: 'Müracaat Notu', alan: 'muraacatOncesi.muraacatGorusmeNotlari' }));
    (talep.muraacatOncesi?.eksikEvraklar || []).forEach(n => tumNotlar.push({ ...n, kaynak: 'Eksik Evrak', alan: 'muraacatOncesi.eksikEvraklar' }));
    (talep.muraacatSonrasi?.kurumDegerlendirme?.gorusmeNotlari || []).forEach(n => tumNotlar.push({ ...n, kaynak: 'Kurum Notu', alan: 'muraacatSonrasi.kurumDegerlendirme.gorusmeNotlari' }));
    (talep.kurumSonuclanma?.sonucNotlari || []).forEach(n => tumNotlar.push({ ...n, kaynak: 'Sonuç Notu', alan: 'kurumSonuclanma.sonucNotlari' }));
    (talep.sozlesmeNotlari || []).forEach(n => tumNotlar.push({ ...n, kaynak: 'Sözleşme Notu', alan: 'sozlesmeNotlari' }));

    tumNotlar.sort((a, b) => new Date(b.tarih || b.createdAt) - new Date(a.tarih || a.createdAt));

    if (tumNotlar.length === 0) {
        return (
            <Box sx={{ textAlign: 'center', py: 4 }}>
                <NoteIcon sx={{ fontSize: 48, color: '#d1d5db', mb: 1 }} />
                <Typography color="textSecondary">Henüz not eklenmemiş</Typography>
            </Box>
        );
    }

    return (
        <List sx={{ p: 0 }}>
            {tumNotlar.map((not, index) => (
                <ListItem key={not._id || index} alignItems="flex-start" sx={{ px: 0, py: 1 }}
                    secondaryAction={
                        not._id && onNotSil && (
                            <Tooltip title="Notu Sil">
                                <IconButton size="small" onClick={() => onNotSil('not', not._id, not.alan, not.metin?.substring(0, 50))}
                                    sx={{ color: '#ef4444', '&:hover': { background: '#fef2f2' } }}>
                                    <DeleteIcon sx={{ fontSize: 18 }} />
                                </IconButton>
                            </Tooltip>
                        )
                    }>
                    <ListItemAvatar>
                        <Avatar sx={{ width: 32, height: 32, background: '#fef3c7', color: '#d97706', fontSize: '0.7rem', fontWeight: 700 }}>
                            {not.yazanAdi?.charAt(0) || 'N'}
                        </Avatar>
                    </ListItemAvatar>
                    <ListItemText
                        primary={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.25 }}>
                                <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.8rem' }}>
                                    {not.yazanAdi || 'Sistem'}
                                </Typography>
                                <Chip label={not.kaynak} size="small" sx={{ height: 18, fontSize: '0.6rem', background: '#f1f5f9', color: '#64748b' }} />
                                <Typography variant="caption" sx={{ color: '#9ca3af', fontSize: '0.65rem' }}>
                                    {not.tarih ? new Date(not.tarih).toLocaleString('tr-TR') : '-'}
                                </Typography>
                                {/* Müşteri (30.09.2026): "Bildirim gönderince kime gönderdiğimiz görünmüyor
                                    ... Genel not - tarih - >> bildirim gönderdiğimiz kişi gibi yapabilir miyiz" */}
                                {(not.bildirilenler || []).length > 0 && (
                                    <Typography variant="caption" sx={{ color: '#2563eb', fontSize: '0.65rem', fontWeight: 600 }}>
                                        » {not.bildirilenler.join(', ')}
                                    </Typography>
                                )}
                            </Box>
                        }
                        secondary={
                            <Typography variant="body2" sx={{ color: '#374151', mt: 0.25, fontSize: '0.82rem', lineHeight: 1.5 }}>
                                {not.metin}
                            </Typography>
                        }
                    />
                </ListItem>
            ))}
        </List>
    );
}

// 📝 Dosya satırındaki serbest açıklama kutusu
// (müşteri: "dosyanın ne olduğunun anlaşılması için açıklama yazmak")
// Bileşen MODÜL seviyesinde tanımlı olmalı: renderDosyalar içinde tanımlansaydı her
// render'da yeni bir bileşen kimliği doğar, alt ağaç remount olur ve input her tuşta
// odağını kaybederdi (aynı tuzak PublicUpload'da da not düşülmüş).
const DosyaAciklamaKutusu = ({ dosya, onKaydet }) => {
    const kayitli = dosya.aciklama || '';
    const [deger, setDeger] = useState(kayitli);
    const [kaydediyor, setKaydediyor] = useState(false);

    // Kayıt sonrası talep yeniden yüklenince (veya başka biri değiştirince) senkron kal
    useEffect(() => { setDeger(kayitli); }, [kayitli]);

    const kaydet = async () => {
        const yeni = deger.trim();
        if (yeni === kayitli || !dosya._id) return;
        setKaydediyor(true);
        try { await onKaydet(dosya, yeni); }
        catch { setDeger(kayitli); } // başarısızsa kullanıcıyı yanıltmayalım
        finally { setKaydediyor(false); }
    };

    return (
        <TextField
            size="small"
            // müşteri: açıklama zorunlu → kuralın öncesinden kalan açıklamasız dosyalar
            // görünür olsun ki tamamlanabilsinler
            placeholder="Açıklama zorunlu…"
            error={!deger.trim()}
            value={deger}
            disabled={!dosya._id || kaydediyor}
            onChange={(e) => setDeger(e.target.value.slice(0, 300))}
            onBlur={kaydet}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            inputProps={{ maxLength: 300 }}
            sx={{
                width: { xs: '100%', sm: 260 },
                mr: 1,
                '& .MuiOutlinedInput-root': { fontSize: '0.8rem', background: '#fff' }
            }}
        />
    );
};

function renderDosyalar(talep, onDosyaSil, onAciklamaKaydet, onDosyaAc) {
    const tumDosyalar = [];

    (talep.dosyalar || []).forEach(d => tumDosyalar.push({ ...d, kaynak: 'Genel', alan: 'dosyalar' }));
    (talep.muraacatOncesi?.gorusmeEvraklari || []).forEach(d => tumDosyalar.push({ ...d, kaynak: 'Görüşme Evrakı', alan: 'muraacatOncesi.gorusmeEvraklari' }));
    (talep.muraacatOncesi?.muraacatKlasor || []).forEach(d => tumDosyalar.push({ ...d, kaynak: 'Müracaat Klasörü', alan: 'muraacatOncesi.muraacatKlasor' }));

    if (tumDosyalar.length === 0) {
        return (
            <Box sx={{ textAlign: 'center', py: 4 }}>
                <FolderIcon sx={{ fontSize: 48, color: '#d1d5db', mb: 1 }} />
                <Typography color="textSecondary">Henüz dosya yüklenmemiş</Typography>
            </Box>
        );
    }

    // 📂 Dosyaları türüne (kategori) göre grupla — müşteri: "türü seçince o türde yüklenenler görünsün"
    const gruplar = {};
    tumDosyalar.forEach(d => {
        // Firmanın yükleme bağlantısından gönderdikleri kendi başlığında toplanır
        const anahtar = d.kategori || (d.firmaYukledi ? 'Firmadan Gelen' : d.kaynak) || 'Diğer';
        (gruplar[anahtar] = gruplar[anahtar] || []).push(d);
    });

    const renderDosyaSatiri = (dosya, index) => (
        <ListItem key={dosya._id || index} sx={{
            px: 2, py: 1.5, mb: 1,
            border: '1px solid #e2e8f0',
            // Dar ekranda satır sarmalanmazsa açıklama kutusu ile düğmeler
            // dosya adının üstüne biniyor ve kutuya dokunmak imkânsızlaşıyor
            flexWrap: { xs: 'wrap', md: 'nowrap' },
            gap: { xs: 1, md: 0 },
            '&:hover': { background: '#f8fafc' }
        }}>
            <ListItemIcon sx={{ minWidth: 40 }}>
                <AttachFileIcon sx={{ color: '#f59e0b' }} />
            </ListItemIcon>
            <ListItemText
                primary={
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>{dosya.dosyaAdi}</Typography>
                }
                secondary={
                    <Typography variant="caption" sx={{ color: '#64748b' }}>
                        {dosya.kategori ? `${dosya.kategori} • ` : ''}{dosya.kaynak} • {dosya.yukleyenAdi || '-'} • {dosya.yuklemeTarihi ? new Date(dosya.yuklemeTarihi).toLocaleDateString('tr-TR') : '-'}
                        {dosya.dosyaBoyutu && ` • ${(dosya.dosyaBoyutu / 1024).toFixed(1)} KB`}
                    </Typography>
                }
            />
            {onAciklamaKaydet && <DosyaAciklamaKutusu dosya={dosya} onKaydet={onAciklamaKaydet} />}
            {dosya.dosyaYolu && (
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    {/* Yetkili API üzerinden uygulama içi önizleme */}
                    <Tooltip title="Aç / Görüntüle">
                        <IconButton size="small" aria-label={`${dosya.dosyaAdi} önizle`} onClick={() => onDosyaAc(talep._id, dosya)}>
                            <LinkIcon sx={{ fontSize: 18, color: '#8b5cf6' }} />
                        </IconButton>
                    </Tooltip>
                    {/* İndirme (imzalı URL → blob download) */}
                    <Tooltip title="İndir">
                        <IconButton size="small" onClick={() => dosyaIndir(talep._id, dosya)}>
                            <DownloadIcon sx={{ fontSize: 18, color: '#3b82f6' }} />
                        </IconButton>
                    </Tooltip>
                </Box>
            )}
            {dosya._id && onDosyaSil && (
                <Tooltip title="Dosyayı Sil">
                    <IconButton size="small" onClick={() => onDosyaSil('dosya', dosya._id, dosya.alan, dosya.dosyaAdi)}
                        sx={{ color: '#ef4444', ml: 0.5, '&:hover': { background: '#fef2f2' } }}>
                        <DeleteIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                </Tooltip>
            )}
        </ListItem>
    );

    return (
        <Box>
            {Object.keys(gruplar).map((grup) => (
                <Box key={grup} sx={{ mb: 2.5 }}>
                    {/* Tür başlığı */}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                        <FolderIcon sx={{ fontSize: 18, color: '#f59e0b' }} />
                        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#1e293b' }}>{grup}</Typography>
                        <Chip label={gruplar[grup].length} size="small" sx={{ height: 18, fontSize: '0.65rem', bgcolor: '#f1f5f9', color: '#475569' }} />
                    </Box>
                    <List sx={{ p: 0 }}>
                        {gruplar[grup].map((dosya, index) => renderDosyaSatiri(dosya, index))}
                    </List>
                </Box>
            ))}
        </Box>
    );
}

export default DosyaTakipDetail;
