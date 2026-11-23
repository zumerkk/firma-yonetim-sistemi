import { createDatePasteHandler } from '../../utils/dateUtils';
import React, { useEffect, useLayoutEffect, useMemo, useState, useRef, useCallback, memo } from 'react';
import { Box, Paper, Typography, Button, Tabs, Tab, Chip, Stack, IconButton, Tooltip, Menu, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions, Select, Drawer, Breadcrumbs, Snackbar, Alert, Checkbox, LinearProgress, ToggleButton, ToggleButtonGroup, Collapse } from '@mui/material';
import { flushSync } from 'react-dom';
import { DataGrid, useGridApiRef } from '@mui/x-data-grid';
import MakineSayisalHucre from '../../components/Tesvik/MakineSayisalHucre';
import { yerliTutarlariniGuncelle } from '../../utils/yerliTutar';
import { yapistirilanMakineSatiri } from '../../utils/hizliMakineYapistirma';
import FileUpload from '../../components/Files/FileUpload';
import yeniTesvikService from '../../services/yeniTesvikService';
import { Autocomplete, TextField, Divider, FormControlLabel } from '@mui/material';
import api, { uploadPost } from '../../utils/axios';
import currencyService from '../../services/currencyService';
import { dovizKodu, kurKodu, usdEksik, tlEksik, ithalTutarlariniGuncelle, eksikTutarlariDoldur, usdHesapla, tlHesapla } from '../../utils/ithalTutar';
import ExcelJS from 'exceljs';
import { GTIP_DATA } from '../../data/gtipData';
import { Add as AddIcon, Delete as DeleteIcon, FileUpload as ImportIcon, Download as ExportIcon, Replay as RecalcIcon, ContentCopy as CopyIcon, MoreVert as MoreIcon, Star as StarIcon, StarBorder as StarBorderIcon, Bookmarks as BookmarksIcon, Visibility as VisibilityIcon, Send as SendIcon, Check as CheckIcon, Percent as PercentIcon, Clear as ClearIcon, Fullscreen as FullscreenIcon, FullscreenExit as FullscreenExitIcon, ViewColumn as ViewColumnIcon, ArrowBack as ArrowBackIcon, Home as HomeIcon, Build as BuildIcon, History as HistoryIcon, Restore as RestoreIcon, FiberNew as FiberNewIcon, DeleteOutline as DeleteOutlineIcon, Timeline as TimelineIcon, TableView as TableViewIcon, CurrencyExchange as CurrencyExchangeIcon, Speed as SpeedIcon, ViewList as ViewListIcon, FlashOn as FlashOnIcon , Event as EventIcon } from '@mui/icons-material';
import { useNavigate, useLocation } from 'react-router-dom';
import { FixedSizeList as List } from 'react-window';
import { kullanilmisMi, birimEtiketi, KULLANILMIS_KODLARI, kullanilmisKoduNormalle } from '../../utils/makineFormat';
import IzgaraTarihHucresi from '../../components/Tesvik/IzgaraTarihHucresi';
import { BirimHucresi, GirdiHucresi, HafifDugme, HafifMetinDugme, MetinHucresi, Rozet, SecimHucresi } from '../../components/Tesvik/HafifHucreler';
import { makineSatiriCoz, iceAktarimBirlestir, excelSatirlariniOku, csvSatirlariniOku } from '../../utils/makineSablonu';
import { makineSablonuIndir } from '../../utils/makineSablonuExcel';
import UstKaydirmaCubugu from '../../components/common/UstKaydirmaCubugu';
import { makineOnbellegiKaydet, yerelYaz } from '../../utils/yerelDepo';
import MakineDetailModal from '../TesvikMakine/MakineDetailModal';
import EkipmanSatiri from '../../components/Tesvik/EkipmanSatiri';

// Makine listesi seçim hücrelerinin seçenekleri (HafifHucreler.SecimHucresi). Modül düzeyinde: memo'lu hücre
// her çizimde yeni dizi görmesin. Etiketler eski MUI Select menüleriyle aynı.
const IZGARA_SECENEK_1 = [{ deger: '', etiket: '-' }, { deger: 'EVET', etiket: 'E', uzun: 'EVET' }, { deger: 'HAYIR', etiket: 'H', uzun: 'HAYIR' }];
const IZGARA_SECENEK_2 = [{ deger: '', etiket: '-' }, { deger: 'Ana Makine', etiket: 'Ana', uzun: 'Ana Makine' }, { deger: 'Yardımcı Makine', etiket: 'Yrd', uzun: 'Yardımcı Makine' }];
const IZGARA_SECENEK_3 = [{ deger: '', etiket: '-' }, { deger: '2', etiket: 'Hayır' }, { deger: '1', etiket: 'Kullanılmış Komple' }, { deger: '3', etiket: 'Kullanılmış Münferit' }];
const IZGARA_SECENEK_4 = [{ deger: '', etiket: '-' }, { deger: 'Ana Makine', etiket: 'Ana', uzun: 'Ana Makine' }, { deger: 'Yardımcı Makine', etiket: 'Yard.', uzun: 'Yardımcı Makine' }];

  const numberOrZero = (v) => {
  const n = parseFloat((v ?? '').toString().replace(/[^\d.-]/g, ''));
  return isNaN(n) ? 0 : n;
};

// 🇹🇷 Türkçe sayı girişini güvenle parse et (786.861 => 786861, 1.651.332 => 1651332, 10,5 => 10.5)
const parseTrCurrency = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const str = (value ?? '').toString().trim();
  if (!str) return 0;
  if (str.includes('.') && str.includes(',')) {
    const normalized = str.replace(/\./g, '').replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  if (str.includes(',') && !str.includes('.')) {
    const normalized = str.replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  if (/^\d{1,3}(\.\d{3})+$/.test(str)) {
    const normalized = str.replace(/\./g, '');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : 0;
};

// 🔧 Default değerler: Yerli → Tip:Ana, FK:Hayır, DVR:Hayır | İthal → CKD/Arç/FK/DV:Hayır, Tip:Ana
// 🔠 Hızlı mod ↔ standart mod değer sözleşmesi
// Hızlı mod dar sütunlara sığsın diye eskiden 'A' / 'E' / 'H' gibi KISALTMALARI
// doğrudan değer olarak yazıyordu. Standart moddaki <Select>'lerin value'ları ise
// 'Ana Makine' / 'EVET' / 'HAYIR'. Hızlı modda bir hücreye dokunulunca kısa kod
// kaydediliyor, standart mod bu değeri tanımayıp boş ("-") gösteriyordu.
// Çözüm: DEĞER her iki modda da tam metin; kısaltma yalnızca ETİKET.
const EH_OPTIONS = ['', 'EVET', 'HAYIR'];
const EH_LABELS = { '': '-', 'EVET': 'E', 'HAYIR': 'H' };
const TIP_OPTIONS = ['', 'Ana Makine', 'Yardımcı Makine'];
const TIP_LABELS = { '': '-', 'Ana Makine': 'A', 'Yardımcı Makine': 'Y' };

const emptyYerli = () => ({ id: Math.random().toString(36).slice(2), siraNo: 0, makineId: '', gtipKodu: '', gtipAciklama: '', adi: '', miktar: 0, birim: '', birimAciklamasi: '', birimFiyatiTl: 0, toplamTl: 0, kdvIstisnasi: '', makineTechizatTipi:'Ana Makine', finansalKiralamaMi:'HAYIR', finansalKiralamaAdet:0, finansalKiralamaSirket:'', gerceklesenAdet:0, gerceklesenTutar:0, iadeDevirSatisVarMi:'HAYIR', iadeDevirSatisAdet:0, iadeDevirSatisTutar:0, dosyalar: [], silinmeTarihi: null });
const emptyIthal = () => ({ id: Math.random().toString(36).slice(2), siraNo: 0, makineId: '', gtipKodu: '', gtipAciklama: '', adi: '', miktar: 0, birim: '', birimAciklamasi: '', birimFiyatiFob: 0, doviz: '', toplamUsd: 0, toplamTl: 0, tlManuel: false, kurManuel: false, kurManuelDeger: 0, kullanilmisKod: '', kullanilmisAciklama: '', ckdSkd: 'HAYIR', aracMi: 'HAYIR', makineTechizatTipi:'Ana Makine', kdvMuafiyeti:'', gumrukVergisiMuafiyeti:'', finansalKiralamaMi:'HAYIR', finansalKiralamaAdet:0, finansalKiralamaSirket:'', gerceklesenAdet:0, gerceklesenTutar:0, iadeDevirSatisVarMi:'HAYIR', iadeDevirSatisAdet:0, iadeDevirSatisTutar:0, dosyalar: [], silinmeTarihi: null });

const loadLS = (key, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v : fallback; } catch { return fallback; }
};
// Kota dolduğunda sessizce yutmak yerine eski teşvik önbelleklerini atıp tekrar dener.
// (Eskiden buradaki `catch {}` yüzünden depo dolduğu fark edilmiyor, hata alakasız
//  ekranlarda "exceeded the quota" olarak patlıyordu.)
const saveLS = (key, val) => { makineOnbellegiKaydet(key, val); };


// 🔧 FIX: Hücre component'leri parent DIŞINDA tanımlı - remount sorunu çözüldü
const EditableCell = memo(({ value, onCommit, onDraft, style, disabled, placeholder, ...props }) => {
  const [local, setLocal] = useState(value ?? '');
  const ref = useRef(null);
  useEffect(() => { if (document.activeElement !== ref.current) setLocal(value ?? ''); }, [value]);
  return (
    <input
      ref={ref}
      type="text"
      value={local}
      onChange={(e) => { setLocal(e.target.value); onDraft?.(e.target.value); }}
      onBlur={() => { if (String(local) !== String(value)) onCommit(local); onDraft?.(null); }}
      onKeyDown={(e) => { 
        if (e.key === 'Enter') { e.preventDefault(); onCommit(local); }
        if (e.key === 'Tab') { onCommit(local); }
        if (e.key === 'Escape') { setLocal(value ?? ''); onDraft?.(null); }
      }}
      onPaste={(e) => {
        const metin = e.clipboardData?.getData('text/plain') || '';
        if (/[\t\r\n]/.test(metin)) setLocal(metin.split(/[\t\r\n]/)[0].trim());
        else e.stopPropagation();
      }}
      disabled={disabled}
      placeholder={placeholder}
      style={style}
      {...props}
    />
  );
});

// GtipKodInput: müşteri "GTIP NO seçiciye gerek yok, zaten kopyala yapıştır
// yapıyoruz" dedi. Modal arama yerine doğrudan yazılan/yapıştırılan alan.
// Öneri açılır listesi YOK — DataGrid hücreleri overflow:hidden olduğu için
// mutlak konumlu bir liste kırpılırdı. Bunun yerine kod tamamlanınca açıklama
// tek seferlik sorgulanıp doldurulur.
const GtipKodInput = memo(({ value, rowId, onCommit, disabled }) => {
  const [local, setLocal] = useState(value ?? '');
  const ref = useRef(null);
  useEffect(() => { if (document.activeElement !== ref.current) setLocal(value ?? ''); }, [value]);

  const commit = async () => {
    const kod = String(local || '').trim();
    if (kod === String(value ?? '')) return;
    let aciklama = '';
    if (kod) {
      try {
        const gtipService = (await import('../../services/gtipService')).default;
        const kayit = await gtipService.getByKod(kod);
        aciklama = kayit?.aciklama || '';
      } catch { /* açıklama bulunamazsa kod yine de kaydedilir */ }
    }
    onCommit(rowId, kod, aciklama);
  };

  return (
    <input
      ref={ref}
      type="text"
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); e.target.blur(); } }}
      onPaste={(e) => e.stopPropagation()}
      disabled={disabled}
      placeholder="GTIP yapıştır..."
      autoComplete="off"
      style={{
        width: '100%', border: '1px solid #cbd5e1',
        padding: '4px 6px', fontSize: '0.72rem', color: '#2563eb',
        outline: 'none', background: disabled ? '#f8fafc' : '#fff'
      }}
    />
  );
});

// GtipCell: TÜM arama state'i kendi içinde - parent'a HIÇ state değişikliği gitmiyor (typing sırasında)
const GtipCell = memo(({ value, rowId, onCommit, style, disabled }) => {
  const [local, setLocal] = useState(value ?? '');
  const [suggestions, setSuggestions] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const ref = useRef(null);
  const searchTimer = useRef(null);
  
  useEffect(() => { if (document.activeElement !== ref.current) setLocal(value ?? ''); }, [value]);
  
  const doSearch = (val) => {
    if (!val || val.length < 3) { setSuggestions([]); setShowDropdown(false); return; }
    setShowDropdown(true);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      try {
        const gtipService = (await import('../../services/gtipService')).default;
        const results = await gtipService.search(val, 8);
        setSuggestions(results || []);
      } catch (e) { setSuggestions([]); }
    }, 300);
  };
  
  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <input
        ref={ref}
        type="text"
        value={local}
        onChange={(e) => { setLocal(e.target.value); doSearch(e.target.value); }}
        onBlur={() => {
          setTimeout(() => {
            if (String(local) !== String(value)) onCommit(rowId, local);
            setShowDropdown(false);
          }, 200);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); onCommit(rowId, local); setShowDropdown(false); }
          if (e.key === 'Escape') { setShowDropdown(false); }
        }}
        onPaste={(e) => e.stopPropagation()}
        disabled={disabled}
        placeholder="GTIP..."
        autoComplete="off"
        style={{ ...style, color: '#2563eb' }}
      />
      {showDropdown && suggestions.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, zIndex: 9999,
          background: '#fff', border: '1px solid #cbd5e1', maxHeight: 180, overflowY: 'auto',
          minWidth: 280, fontSize: '10px'
        }}>
          {suggestions.map((item, idx) => (
            <div key={idx}
              onMouseDown={(e) => {
                e.preventDefault();
                setLocal(item.kod);
                setSuggestions([]);
                setShowDropdown(false);
                onCommit(rowId, item.kod, item.aciklama);
              }}
              style={{
                padding: '4px 6px', cursor: 'pointer', borderBottom: '1px solid #f1f5f9',
                display: 'flex', gap: 6, alignItems: 'flex-start',
                background: idx % 2 === 0 ? '#fff' : '#f8fafc'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = '#eff6ff'}
              onMouseLeave={(e) => e.currentTarget.style.background = idx % 2 === 0 ? '#fff' : '#f8fafc'}
            >
              <span style={{ fontWeight: 600, color: '#2563eb', whiteSpace: 'nowrap', minWidth: 75 }}>{item.kod}</span>
              <span style={{ color: '#374151', lineHeight: '1.2' }}>{item.aciklama}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

const MakineYonetimi = () => {
  const navigate = useNavigate(); // 🧭 Navigasyon hook'u
  const location = useLocation(); // 📍 Nereden gelindi takibi
  const [tab, setTab] = useState('yerli');
  const [selectedTesvik, setSelectedTesvik] = useState(null);
  // 🔧 Makineye çift tıklayınca Ekipman Takip'teki İŞLEM penceresi açılır.
  // Müşteri (29.09.2026): "Makine listesinde ilgili makineye çift tıklayınca ekipman takipde ilgili
  // firmanın ilgili belgesinin ilgili satırı aşağıya gelsin" + "modüler bir şekilde makine
  // listesinden çift tıkla açıp bu işlemleri (fatura girişi) yapabilelim."
  // Ekipman Takip ile AYNI bileşen kullanılır; iki ayrı ekran bakımı olmasın.
  const [surecHedefi, setSurecHedefi] = useState(null);   // İşlem penceresi
  const [surecSatiri, setSurecSatiri] = useState(null);   // listenin altında beliren Ekipman Takip satırı
  const surecAc = (satir, listType) => {
    if (!selectedTesvik?._id || !satir?.rowId) return;
    setSurecSatiri({ tesvikModel: 'YeniTesvik', tesvikId: selectedTesvik._id, listType, rowId: satir.rowId, machine: satir });
  };

  const [tesvikOptions, setTesvikOptions] = useState([]);
  const [loadingTesvik, setLoadingTesvik] = useState(false);
  // 🔧 FIX: Başlangıçta boş başla, teşvik seçildiğinde localStorage'dan yükle
  // Bu şekilde makine ID'leri teşvik bazlı kalıcı olacak
  const [yerliRows, setYerliRows] = useState([]);
  const [ithalRows, setIthalRows] = useState([]);
  const [hucreTaslagi, setHucreTaslagi] = useState(null);
  const [taslakKurSurumu, setTaslakKurSurumu] = useState(0);
  const hucreTaslagiDegisti = useCallback((taslak) => {
    setHucreTaslagi((onceki) => taslak.temizle
      ? (onceki?.id === taslak.id && onceki?.field === taslak.field && onceki?.liste === taslak.liste ? null : onceki)
      : taslak);
  }, []);
  
  // 🚀 ENTERPRISE: İki Modlu Sistem - Standard vs Hızlı Yönetim
  // 'standard' = Mevcut detaylı görünüm (küçük veri setleri için)
  // 'quick' = Hızlı Yönetim modu (toplu ekleme, 1000+ satır için optimize)
  const [viewMode, setViewMode] = useState('standard');
  const [quickTab, setQuickTab] = useState(tab);
  const quickScrollRef = useRef({ top: 0, left: 0 });
  const lastFocusedCellRef = useRef({ rowIdx: 0, colIdx: 0 });
  const revizeFinalizingRef = useRef(false); // Çift tıklama engeli
  const [bitirilecekBelgeId, setBitirilecekBelgeId] = useState(null);
  const gridApiRef = useGridApiRef();
  const hucreModlariRef = useRef({});
  const bekleyenIthalDuzenlemeleriRef = useRef(new Set());
  const ithalDuzenlemeSurumleriRef = useRef(new Map());
  const ithalHesapHatalariRef = useRef(new Map());
  const sonIthalRowsRef = useRef(ithalRows);
  sonIthalRowsRef.current = ithalRows;
  const hucreModlariDegisti = useCallback((model) => { hucreModlariRef.current = model; }, []);
  const aktifRevizeIdRef = useRef(null);
  const [revizeMesgul, setRevizeMesgul] = useState(false);
  const autoSaveTimerRef = useRef(null); // Auto-save iptal için
  const [birimListesi, setBirimListesi] = useState([]);
  const [dovizListesi, setDovizListesi] = useState([]);
  useEffect(() => {
    (async () => {
      try {
        const { data: birimRes } = await api.get('/lookup/unit?limit=200');
        const { data: dovizRes } = await api.get('/lookup/currency?limit=200');
        if (birimRes?.data) setBirimListesi(birimRes.data);
        if (dovizRes?.data) setDovizListesi(dovizRes.data);
      } catch (e) { /* silent */ }
    })();
  }, []);
  const [quickModeRows, setQuickModeRows] = useState([]); // Hızlı mod için geçici satırlar
  const [bulkProgress, setBulkProgress] = useState({ active: false, current: 0, total: 0, message: '' });
  const [pasteDialogOpen, setPasteDialogOpen] = useState(false);
  const [pasteData, setPasteData] = useState('');
  const [pendingBulkRows, setPendingBulkRows] = useState([]);
  const [uploadRowId, setUploadRowId] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectionModel, setSelectionModel] = useState([]);
  // Müşteri (21.09.2026): "Bu kısmı E-TUYS'taki gibi 10'lu listeler halinde sayfalara bölmek veya sistemi
  // rahatlatacak başka bir çözüm bulmak mümkün mü?" Hücreler hafifletildi (components/Tesvik/HafifHucreler);
  // ayrıca 10/25'lik sayfalar seçilebiliyor ve seçim bu tarayıcıda hatırlanıyor.
  const [sayfaBoyutu] = useState(() => {
    try { const v = Number(localStorage.getItem('mk_sayfaBoyutu')); return [10, 25, 50, 100, 200, 500].includes(v) ? v : 100; } catch { return 100; }
  });
  const sayfaBoyutuKaydet = useCallback((m) => { if (m?.pageSize) yerelYaz('mk_sayfaBoyutu', String(m.pageSize)); }, []);
  const [filterText, setFilterText] = useState('');
  const [bulkMenuAnchor, setBulkMenuAnchor] = useState(null);

  // 💱 Kur önbelleği ref'te: setState geri çağrılarındaki eşzamanlı hesaplar da okuyabilsin
  // (updateIthal ilk render'ın kapanışını kullanıyor). Anahtar "EUR->USD" / "EUR->TRY".
  const kurOnbellekRef = useRef({});
  const kurIstekleriRef = useRef({});
  const kurAl = useCallback(async (kaynak, hedef) => {
    const anahtar = `${kaynak}->${hedef}`;
    if (kurOnbellekRef.current[anahtar]) return kurOnbellekRef.current[anahtar];
    if (!kurIstekleriRef.current[anahtar]) {
      kurIstekleriRef.current[anahtar] = currencyService.getRate(kaynak, hedef)
        .then((sonuc) => {
          const deger = Number(sonuc);
          if (!(deger > 0)) return null;
          kurOnbellekRef.current[anahtar] = deger;
          return deger;
        })
        .catch(() => null)
        .finally(() => { delete kurIstekleriRef.current[anahtar]; });
    }
    return kurIstekleriRef.current[anahtar];
  }, []);
  // Bir dövizin $ paritesi ve TL kuru (USD/TL için istek atılmaz)
  const kurlariHazirla = useCallback(async (doviz) => {
    const kod = kurKodu(String(doviz || '').trim().toUpperCase());
    if (!kod) return;
    await Promise.all([kod !== 'USD' ? kurAl(kod, 'USD') : null, kod !== 'TRY' ? kurAl(kod, 'TRY') : null]);
  }, [kurAl]);
  const satirKurlari = (r) => {
    const kod = kurKodu(dovizKodu(r));
    return { parite: kurOnbellekRef.current[`${kod}->USD`], kur: kurOnbellekRef.current[`${kod}->TRY`] };
  };
  const [gumrukMuaf, setGumrukMuaf] = useState(false);
  const [kdvMuaf, setKdvMuaf] = useState(false);
  const [contextAnchor, setContextAnchor] = useState(null);
  const [contextRow, setContextRow] = useState(null);
  const [rowClipboard, setRowClipboard] = useState(null);
  const [partialOpen, setPartialOpen] = useState(false);
  const [partialQty, setPartialQty] = useState(0);
  // Madde 10: "toplu işlem - toplu tarih vs girebilelim"
  // Seçili satırlara TEK SEFERDE hem durum hem TARİH yazan diyalog. Mevcut toplu
  // menü hep bugünün tarihini yazıyordu; bakanlık kararları geriye dönük girildiği
  // için tarihin seçilebilmesi gerekiyor.
  const [topluOpen, setTopluOpen] = useState(false);
  const [topluIslem, setTopluIslem] = useState('onay'); // talep | onay | kismi_onay | red
  const [topluTarih, setTopluTarih] = useState('');
  const [topluAdet, setTopluAdet] = useState(0);
  const [topluKurOpen, setTopluKurOpen] = useState(false);
  const [topluKur, setTopluKur] = useState('');
  const [favAnchor, setFavAnchor] = useState(null);
  const [favType, setFavType] = useState(null); // 'gtip'|'unit'|'currency'
  const [favRowId, setFavRowId] = useState(null);
  const [tplAnchor, setTplAnchor] = useState(null);
  const [templatesYerli, setTemplatesYerli] = useState(()=>{ try{return JSON.parse(localStorage.getItem('mk_tpl_yerli')||'[]');}catch{return [];} });
  const [templatesIthal, setTemplatesIthal] = useState(()=>{ try{return JSON.parse(localStorage.getItem('mk_tpl_ithal')||'[]');}catch{return [];} });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [density, setDensity] = useState('compact');
  const [fullScreen, setFullScreen] = useState(false);
  const [columnsAnchor, setColumnsAnchor] = useState(null);
  // Varsayilan olarak GIZLI sutunlar.
  //
  // Musteri (11 Eylul 2026): "Bu YUKLE - TIK ISARETI - KOPYALA - TALEP - KARAR
  // sekmelerini kaldirabiliriz."
  //
  // Silmek yerine gizliyoruz: besi de calisan islevler ve "Sutunlar" menusunden
  // tek tikla geri acilabiliyorlar; fikir degisirse yeni dagitim gerekmiyor.
  // Gizlenebilmelerinin sebebi islevlerinin baska yerden karsilanmasi:
  //   talep / karar -> T.Tarih ve K.Tarih sutunlari (tarih girilince durum
  //                    kendiliginden yaziliyor) + arac cubugundaki Toplu Islem
  //   copy          -> satira sag tik menusu ve Ctrl+C / Ctrl+V
  //   dosya, etuysSecili -> satir bazinda nadiren kullaniliyor, tabloyu daraltiyordu
  const [columnVisibilityModel, setColumnVisibilityModel] = useState({
    gtipAciklama: false,
    dosya: false,          // YUKLE
    etuysSecili: false,    // TIK ISARETI
    copy: false,           // KOPYALA
    talep: false,          // TALEP
    karar: false           // KARAR
  });
  const [columnOrderYerli, setColumnOrderYerli] = useState(()=>{ try{return JSON.parse(localStorage.getItem('mk_cols_order_yerli')||'[]')}catch{return []};});
  const [columnOrderIthal, setColumnOrderIthal] = useState(()=>{ try{return JSON.parse(localStorage.getItem('mk_cols_order_ithal')||'[]')}catch{return []};});
  const [groupBy, setGroupBy] = useState('none'); // none|gtip|birim|kullanilmis
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // 🆕 Revizyon state'leri
  const [isReviseMode, setIsReviseMode] = useState(false);
  const [isReviseStarted, setIsReviseStarted] = useState(false);
  const [revList, setRevList] = useState([]);
  // 🗒️ NOTLAR — müşteri: "Taleplerde yaptığımız gibi not kısmı" (tarihli + kim yazdı)
  const [notListesi, setNotListesi] = useState([]);
  const [yeniNot, setYeniNot] = useState('');
  const [notKaydediliyor, setNotKaydediliyor] = useState(false);
  const [notlarAcik, setNotlarAcik] = useState(false); // tabloda yer kaplamasın — varsayılan kapalı

  // Belgenin makine notlarını yükle
  const notlariYukle = useCallback(async (tesvikId) => {
    if (!tesvikId) { setNotListesi([]); return; }
    try {
      const res = await api.get(`/yeni-tesvik/${tesvikId}/makine-not`);
      setNotListesi(res.data?.data || []);
    } catch (e) {
      console.error('Makine notları yüklenemedi:', e);
      setNotListesi([]);
    }
  }, []);

  const notEkle = async () => {
    const metin = yeniNot.trim();
    if (!metin || !selectedTesvik?._id) return;
    setNotKaydediliyor(true);
    try {
      const res = await api.post(`/yeni-tesvik/${selectedTesvik._id}/makine-not`, { metin });
      setNotListesi(res.data?.data || []);
      setYeniNot('');
      openToast('success', 'Not eklendi');
    } catch (e) {
      console.error('Not ekleme hatası:', e);
      openToast('error', e?.response?.data?.message || 'Not eklenemedi');
    } finally {
      setNotKaydediliyor(false);
    }
  };

  const notSil = async (notId) => {
    if (!selectedTesvik?._id) return;
    if (!window.confirm('Bu notu silmek istediğinize emin misiniz?')) return;
    try {
      const res = await api.delete(`/yeni-tesvik/${selectedTesvik._id}/makine-not/${notId}`);
      setNotListesi(res.data?.data || []);
      openToast('success', 'Not silindi');
    } catch (e) {
      console.error('Not silme hatası:', e);
      openToast('error', e?.response?.data?.message || 'Not silinemedi');
    }
  };

  // Sıra numarası güncelleme fonksiyonu
  const updateRowSiraNo = (type, rowId, newSiraNo) => {
    if (type === 'yerli') {
      updateYerli(rowId, { siraNo: Number(newSiraNo) || 0 });
    } else {
      updateIthal(rowId, { siraNo: Number(newSiraNo) || 0 });
    }
  };

  // Makine verilerini yükle (teşvik ID'sine göre) - Önce backend, sonra localStorage
  const loadMakineData = async (tesvikId, { yerelYedek = true, veri } = {}) => {
    if (!tesvikId) return;
    try {
      // 1) Önce backend'den veri çek
      const data = veri || await yeniTesvikService.get(tesvikId);
      
      // Tarihli makine notlarını yükle
      notlariYukle(tesvikId);

      const backendYerli = data?.makineListeleri?.yerli || [];
      const backendIthal = data?.makineListeleri?.ithal || [];
      
      // 2) Backend'de veri varsa onu kullan
      if (backendYerli.length > 0 || backendIthal.length > 0 || !yerelYedek) {
        // Backend verisini UI formatına çevir
        const yerli = backendYerli.map((r, idx) => ({
          id: r.rowId || Math.random().toString(36).slice(2),
          siraNo: r.siraNo || (idx + 1), // Sıra No boş kayıtlarda görünür kalsın (müşteri: standart modda # görünmüyor)
          makineId: r.makineId || '',
          rowId: r.rowId || '',
          gtipKodu: r.gtipKodu || '',
          gtipAciklama: r.gtipAciklamasi || '',
          adi: r.adiVeOzelligi || '',
          miktar: r.miktar || 0,
          birim: r.birim || '',
          birimAciklamasi: r.birimAciklamasi || '',
          birimFiyatiTl: r.birimFiyatiTl || 0,
          toplamTl: r.toplamTutariTl || 0,
          kdvIstisnasi: r.kdvIstisnasi || '',
          makineTechizatTipi: r.makineTechizatTipi || '',
          finansalKiralamaMi: r.finansalKiralamaMi || '',
          finansalKiralamaAdet: r.finansalKiralamaAdet || 0,
          finansalKiralamaSirket: r.finansalKiralamaSirket || '',
          gerceklesenAdet: r.gerceklesenAdet || 0,
          gerceklesenTutar: r.gerceklesenTutar || 0,
          iadeDevirSatisVarMi: r.iadeDevirSatisVarMi || '',
          iadeDevirSatisAdet: r.iadeDevirSatisAdet || 0,
          iadeDevirSatisTutar: r.iadeDevirSatisTutar || 0,
          etuysSecili: !!r.etuysSecili,
          talep: r.talep,
          karar: r.karar,
          dosyalar: r.dosyalar || []
        }));
        const ithal = backendIthal.map((r, idx) => ({
          id: r.rowId || Math.random().toString(36).slice(2),
          siraNo: r.siraNo || (idx + 1), // Sıra No boş kayıtlarda görünür kalsın (müşteri: standart modda # görünmüyor)
          makineId: r.makineId || '',
          rowId: r.rowId || '',
          gtipKodu: r.gtipKodu || '',
          gtipAciklama: r.gtipAciklamasi || '',
          adi: r.adiVeOzelligi || '',
          miktar: r.miktar || 0,
          birim: r.birim || '',
          birimAciklamasi: r.birimAciklamasi || '',
          birimFiyatiFob: r.birimFiyatiFob || 0,
          doviz: r.gumrukDovizKodu || '',
          toplamUsd: r.toplamTutarFobUsd || 0,
          toplamTl: r.toplamTutarFobTl || 0,
          tlManuel: r.tlManuel || false,
          kurManuel: r.kurManuel || false,
          kurManuelDeger: r.kurManuelDeger || 0, usdManuel: !!r.usdManuel,
          // Saklanan değer HAYIR/KM/KK gibi olabiliyor; Select bakanlık kodu
          // bekliyor. Çevrilmezse ızgarada BOŞ görünür (bkz. makineFormat notu).
          kullanilmisKod: kullanilmisKoduNormalle(r.kullanilmisMakine),
          kullanilmisAciklama: r.kullanilmisMakineAciklama || '',
          ckdSkd: r.ckdSkdMi || '',
          aracMi: r.aracMi || '',
          makineTechizatTipi: r.makineTechizatTipi || '',
          kdvMuafiyeti: r.kdvMuafiyeti || '',
          gumrukVergisiMuafiyeti: r.gumrukVergisiMuafiyeti || '',
          finansalKiralamaMi: r.finansalKiralamaMi || '',
          finansalKiralamaAdet: r.finansalKiralamaAdet || 0,
          finansalKiralamaSirket: r.finansalKiralamaSirket || '',
          gerceklesenAdet: r.gerceklesenAdet || 0,
          gerceklesenTutar: r.gerceklesenTutar || 0,
          iadeDevirSatisVarMi: r.iadeDevirSatisVarMi || '',
          iadeDevirSatisAdet: r.iadeDevirSatisAdet || 0,
          iadeDevirSatisTutar: r.iadeDevirSatisTutar || 0,
          etuysSecili: !!r.etuysSecili,
          talep: r.talep,
          karar: r.karar,
          dosyalar: r.dosyalar || []
        }));
        setYerliRows(yerli);
        setIthalRows(ithal);
        // localStorage'ı da güncelle
        saveLS(`mk_${tesvikId}_yerli`, yerli);
        saveLS(`mk_${tesvikId}_ithal`, ithal);
        return;
      }
      
      // 3) Backend boşsa localStorage'dan yükle
      const localYerli = loadLS(`mk_${tesvikId}_yerli`, []);
      const localIthal = loadLS(`mk_${tesvikId}_ithal`, []);
      setYerliRows(localYerli);
      setIthalRows(localIthal);
    } catch (error) {
      console.error('Makine verileri yüklenirken hata:', error);
      // Hata durumunda localStorage'dan yükle
      const yerli = loadLS(`mk_${tesvikId}_yerli`, []);
      const ithal = loadLS(`mk_${tesvikId}_ithal`, []);
      setYerliRows(yerli);
      setIthalRows(ithal);
    }
  };


  // Invalid Date temizleyici - Mongoose CastError önlemi
  const cleanDateFields = useCallback((obj) => {
    if (!obj) return obj;
    const result = { ...obj };
    ['talepTarihi', 'kararTarihi', 'silinmeTarihi'].forEach(key => {
      if (key in result) {
        const v = result[key];
        if (!v || v === '' || v === 'Invalid Date') {
          result[key] = null;
        } else {
          const d = (v instanceof Date) ? v : new Date(v);
          if (isNaN(d.getTime())) result[key] = null;
        }
      }
    });
    return result;
  }, []);

  const [revertOpen, setRevertOpen] = useState(false);
  // 📜 Revizyon Geçmişi (müşteri: kim hangi makineyi ekledi/sildi, ne zaman)
  const [revGecmisOpen, setRevGecmisOpen] = useState(false);
  const [revGecmisList, setRevGecmisList] = useState([]);
  const [selectedRevizeId, setSelectedRevizeId] = useState('');
  // 🗑️ Silinen satırları gösterme (UI içinde takip)
  const [deletedRows, setDeletedRows] = useState([]); // { type:'yerli'|'ithal', row, date }
  const [deletedOpen, setDeletedOpen] = useState(false);
  // Manuel kur dialog state'leri
  const [manuelKurDialogOpen, setManuelKurDialogOpen] = useState(false);
  const [manuelKurEditingRow, setManuelKurEditingRow] = useState(null);
  // ⚙️ İşlem günlükleri (talep/karar/silme)
  const [activityLog, setActivityLog] = useState([]); // { type:'talep'|'karar'|'sil', list:'yerli'|'ithal', row, payload, date }
  // 🛎️ Bildirimler
  const [toast, setToast] = useState({ open:false, severity:'info', message:'' });
  // Hücre içi sürükle-bırak yükleme göstergesi (hangi satır yükleniyor + yüzde)
  const [hucreYukleme, setHucreYukleme] = useState(null);
  const [hucreYuklemePct, setHucreYuklemePct] = useState(0);
  const openToast = useCallback((severity, message) => setToast({ open:true, severity, message }), []);
  const closeToast = () => setToast(t => ({ ...t, open:false }));
  
  // 🚀 ENTERPRISE: Auto-save ve sync state'leri
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [syncStatus, setSyncStatus] = useState('idle'); // 'idle' | 'syncing' | 'synced' | 'error'
  const autoSaveTimeoutRef = useRef(null);
  
  // 🚀 ENTERPRISE: Batch işlemleri için state
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [batchEditField, setBatchEditField] = useState('');
  const [batchEditValue, setBatchEditValue] = useState('');
  const [quickStatsOpen, setQuickStatsOpen] = useState(false);
  
  // Manuel Kaydet ve Bitir, odaktaki hücreyi aynı kayıt akışıyla tamamlar.
  const autoSaveToDb = () => duzenlemeleriKaydet(false);
  
  // 🚀 ENTERPRISE: Değişiklik takibi (auto-save devre dışı - sadece manuel kaydet)
  useEffect(() => {
    if (!selectedTesvik?._id || !isReviseStarted) return;
    setHasUnsavedChanges(true);
  }, [yerliRows, ithalRows, selectedTesvik, isReviseStarted]);
  
  // 🚀 ENTERPRISE: Batch edit uygula
  const applyBatchEdit = useCallback(() => {
    if (!batchEditField || selectionModel.length === 0) return;
    
    const updateFn = (rows) => rows.map(r => {
      if (!selectionModel.includes(r.id)) return r;
      return { ...r, [batchEditField]: batchEditValue };
    });
    
    if (tab === 'yerli') {
      setYerliRows(updateFn);
    } else {
      setIthalRows(updateFn);
    }
    
    setBatchEditOpen(false);
    setBatchEditField('');
    setBatchEditValue('');
    openToast('success', `${selectionModel.length} satır güncellendi`);
  }, [batchEditField, batchEditValue, selectionModel, tab]);
  
  // 🆕 Revize Metası Dialog state
  const [metaOpen, setMetaOpen] = useState(false);
  const [metaForm, setMetaForm] = useState({ talepNo:'', belgeNo:'', belgeId:'', basvuruTarihi:'', odemeTalebi:'' });
  const getActiveRevize = ()=> (Array.isArray(revList) && revList.length>0 ? revList[0] : null);
  const openMeta = ()=>{
    const active = getActiveRevize();
    if (active) {
      setMetaForm({
        talepNo: active.talepNo||'',
        belgeNo: active.belgeNo || (selectedTesvik?.tesvikId || selectedTesvik?.gmId || ''),
        belgeId: active.belgeId || (selectedTesvik?.tesvikId || selectedTesvik?.gmId || ''),
        basvuruTarihi: active.basvuruTarihi ? new Date(active.basvuruTarihi).toISOString().slice(0,10) : (selectedTesvik?.belgeYonetimi?.belgeTarihi ? new Date(selectedTesvik.belgeYonetimi.belgeTarihi).toISOString().slice(0,10) : ''),
        odemeTalebi: active.odemeTalebi||''
      });
    } else {
      setMetaForm({ talepNo:'', belgeNo:(selectedTesvik?.tesvikId || selectedTesvik?.gmId || ''), belgeId:(selectedTesvik?.tesvikId || selectedTesvik?.gmId || ''), basvuruTarihi:(selectedTesvik?.belgeYonetimi?.belgeTarihi ? new Date(selectedTesvik.belgeYonetimi.belgeTarihi).toISOString().slice(0,10) : ''), odemeTalebi:'' });
    }
    setMetaOpen(true);
  };
  const saveMeta = async()=>{
    try{
      const active = getActiveRevize();
      if (!active || !selectedTesvik?._id) { openToast('error','Aktif revize bulunamadı'); return; }
      const meta = { ...metaForm, basvuruTarihi: metaForm.basvuruTarihi ? new Date(metaForm.basvuruTarihi) : undefined };
      await yeniTesvikService.updateMakineRevizyonMeta(selectedTesvik._id, active.revizeId, meta);
      const list = await yeniTesvikService.listMakineRevizyonlari(selectedTesvik._id, { ozet: true }); setRevList(list.reverse());
      setMetaOpen(false);
      openToast('success','Revize metası güncellendi.');
    }catch(e){ openToast('error','Revize metası kaydedilemedi.'); }
  };
  // 🗂️ Dosyalar Görüntüle Dialog
  const [filesOpen, setFilesOpen] = useState(false);
  const [filesList, setFilesList] = useState([]);
  const [filesPath, setFilesPath] = useState('');
  const openFilesDialog = async(path)=>{
    try{ setFilesPath(path); setFilesOpen(true); const res = await api.get('/files', { params:{ path } }); setFilesList(res.data?.data?.files||[]); }catch{ setFilesList([]); }
  };

  useEffect(() => { document.title = 'Makine Teçhizat Yönetimi'; }, []);
  useEffect(() => {
    // Sayfa açılışında son 20 belgeyi getirip listeyi doldur
    (async () => {
      try {
        setLoadingTesvik(true);
        const res = await api.get('/yeni-tesvik', { params: { limit: 20 } });
        setTesvikOptions(res.data?.data?.tesvikler || []);
      } catch (e) {
        setTesvikOptions([]);
      } finally {
        setLoadingTesvik(false);
      }
    })();
  }, []);

  // 🎯 Auto-select: Detay sayfasından "Makine Listesine Git" ile gelindiyse belgeyi otomatik seç
  // 🐛 fix: yalnızca BİR kez uygulanır — eskiden tesvikOptions her değişince (her aramada)
  // yeniden tetiklenip ilk belgeye geri atıyordu ("firma değiştiremiyoruz" şikayeti).
  const autoSelectUygulandi = useRef(false);
  useEffect(() => {
    const autoId = location?.state?.autoSelectBelgeId;
    if (!autoId || tesvikOptions.length === 0 || autoSelectUygulandi.current) return;
    autoSelectUygulandi.current = true;
    const found = tesvikOptions.find(t => t._id === autoId);
    if (found) {
      setSelectedTesvik(found);
      loadMakineData(found._id);
    } else {
      // Liste kısa olabilir, direkt API'den çek
      (async () => {
        try {
          const res = await api.get(`/yeni-tesvik/${autoId}`);
          const t = res.data?.data || res.data;
          if (t?._id) {
            setSelectedTesvik(t);
            loadMakineData(t._id);
            setTesvikOptions(prev => prev.find(x => x._id === t._id) ? prev : [t, ...prev]);
          }
        } catch (e) { console.error('Auto-select hata:', e); }
      })();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tesvikOptions, location?.state?.autoSelectBelgeId]);
  
  // Seçili teşvik değişince revizyon listesini getir ve modu sıfırla
  useEffect(()=>{
    aktifRevizeIdRef.current = null;
    (async()=>{
      if (!selectedTesvik?._id) { 
        setRevList([]); 
        setIsReviseMode(false); 
        setIsReviseStarted(false);
        return; 
      }
      try {
        const list = await yeniTesvikService.listMakineRevizyonlari(selectedTesvik._id, { ozet: true });
        setRevList(Array.isArray(list) ? list.reverse() : []);
      } catch { setRevList([]); }
      // Teşvik bazlı silinenler ve işlem loglarını yükle
      try {
        // Sadece geçerli belgeye ait lokaller yüklensin; global fallback kullanılmasın
        const del = loadLS(`mk_deleted_${selectedTesvik._id}`, []);
        const act = loadLS(`mk_activity_${selectedTesvik._id}`, []);
        setDeletedRows(del);
        setActivityLog(act);
      } catch {}
      // NOT: Makine verileri loadTesvikMakineListeleri fonksiyonuyla veritabanından yükleniyor
      // localStorage sadece önbellek olarak kullanılıyor, veritabanı öncelikli
      setIsReviseMode(false);
      setIsReviseStarted(false);
    })();
  }, [selectedTesvik]);
  // 🔧 Debounced localStorage save - scroll pozisyonunu korumak için
  const saveTimeoutYerliRef = useRef(null);
  const saveTimeoutIthalRef = useRef(null);
  
  useEffect(() => { 
    if (!selectedTesvik?._id) return;
    // Önceki timeout'u temizle
    if (saveTimeoutYerliRef.current) clearTimeout(saveTimeoutYerliRef.current);
    // 1.5 saniye gecikme ile kaydet (scroll pozisyonunu korur)
    saveTimeoutYerliRef.current = setTimeout(() => {
      saveLS(`mk_${selectedTesvik._id}_yerli`, yerliRows);
    }, 1500);
    return () => { if (saveTimeoutYerliRef.current) clearTimeout(saveTimeoutYerliRef.current); };
  }, [yerliRows, selectedTesvik]);
  
  useEffect(() => { 
    if (!selectedTesvik?._id) return;
    if (saveTimeoutIthalRef.current) clearTimeout(saveTimeoutIthalRef.current);
    saveTimeoutIthalRef.current = setTimeout(() => {
      saveLS(`mk_${selectedTesvik._id}_ithal`, ithalRows);
    }, 1500);
    return () => { if (saveTimeoutIthalRef.current) clearTimeout(saveTimeoutIthalRef.current); };
  }, [ithalRows, selectedTesvik]);

  // 🚨 Sayfa kapatılırken/yenilenirken verileri anında kaydet (veri kaybını önle)
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (selectedTesvik?._id) {
        // Debounce timeout'larını iptal et ve anında kaydet
        if (saveTimeoutYerliRef.current) clearTimeout(saveTimeoutYerliRef.current);
        if (saveTimeoutIthalRef.current) clearTimeout(saveTimeoutIthalRef.current);
        saveLS(`mk_${selectedTesvik._id}_yerli`, yerliRows);
        saveLS(`mk_${selectedTesvik._id}_ithal`, ithalRows);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [selectedTesvik, yerliRows, ithalRows]);

  // 💱 Eksik ithal tutarlarını doldur (bkz. utils/ithalTutar): boş $/TL ve dövizden hiç çevrilmemiş $.
  // Dolu TL o günün kuruyla YENİDEN hesaplanmaz — eskiden her açılışta ve her satır değişiminde tüm
  // satırların TL'si günlük kurla yeniden yazılıyor, liste kaydedilince eski makinelerin tutarı
  // kendi kendine değişiyordu (müşteri 05.10.2026: "fiyatlar ... değişiyor").
  useEffect(() => {
    const eksikler = (ithalRows || []).filter((r) => usdEksik(r) || tlEksik(r));
    if (!eksikler.length) return undefined;
    let iptal = false;
    (async () => {
      await Promise.all([...new Set(eksikler.map(dovizKodu))].map(kurlariHazirla));
      if (iptal) return;
      setIthalRows((rows) => {
        let degisti = false;
        const sonraki = rows.map((r) => {
          const s = eksikTutarlariDoldur(r, satirKurlari(r));
          if (s !== r) degisti = true;
          return s;
        });
        return degisti ? sonraki : rows;
      });
    })();
    return () => { iptal = true; };
  }, [ithalRows, kurlariHazirla]); // eslint-disable-line react-hooks/exhaustive-deps

  // Düzenlenmekte olan hücre toplamları anında gösterir. Kaydetme ve Escape,
  // DataGrid'in kendi düzenleme yaşam döngüsünü kullanmaya devam eder.
  useEffect(() => {
    if (hucreTaslagi?.liste !== 'ithal') return undefined;
    const satir = ithalRows.find((r) => r.id === hucreTaslagi.id);
    if (!satir) return undefined;
    let iptal = false;
    kurlariHazirla(satir.doviz).then(() => {
      if (!iptal) setTaslakKurSurumu((surum) => surum + 1);
    });
    return () => { iptal = true; };
  }, [hucreTaslagi?.liste, hucreTaslagi?.id, ithalRows, kurlariHazirla]);

  const gorunenYerliRows = useMemo(() => yerliRows.map((satir) => {
    if (hucreTaslagi?.liste !== 'yerli' || satir.id !== hucreTaslagi.id) return satir;
    const { field, value } = hucreTaslagi;
    return yerliTutarlariniGuncelle({ ...satir, [field]: value,
      ...(field === 'toplamTl' ? { tlYerliManuel: true } : {}) }, [field]);
  }), [yerliRows, hucreTaslagi]);
  const gorunenIthalRows = useMemo(() => ithalRows.map((satir) => {
    if (hucreTaslagi?.liste !== 'ithal' || satir.id !== hucreTaslagi.id) return satir;
    const { field, value } = hucreTaslagi;
    const girdi = { ...satir, [field]: value };
    if (field === 'toplamTl') return { ...girdi, tlManuel: true };
    if (field === 'toplamUsd') girdi.usdManuel = true;
    if (field === 'miktar' || field === 'birimFiyatiFob') {
      girdi.tlManuel = false;
      girdi.usdManuel = false;
    }
    return ithalTutarlariniGuncelle(girdi, [field], satirKurlari(girdi));
  // Kurlar ref'te tutulur; tamamlanan kur isteği taslağın yeniden hesaplanmasını sağlar.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ithalRows, hucreTaslagi, taslakKurSurumu]);
  const gorunenYerliMap = new Map(gorunenYerliRows.map((r) => [r.id, r]));
  const gorunenIthalMap = new Map(gorunenIthalRows.map((r) => [r.id, r]));

  const yerliToplamTl = useMemo(() => gorunenYerliRows.reduce((s, r) => s + numberOrZero(r.toplamTl), 0), [gorunenYerliRows]);
  const ithalToplamUsd = useMemo(() => gorunenIthalRows.reduce((s, r) => s + numberOrZero(r.toplamUsd), 0), [gorunenIthalRows]);
  const ithalToplamTl = useMemo(() => gorunenIthalRows.reduce((s, r) => s + numberOrZero(r.toplamTl), 0), [gorunenIthalRows]);

  const filteredYerliRows = useMemo(() => {
    const q = (filterText || '').toLowerCase();
    if (!q) return yerliRows;
    return yerliRows.filter(r => (r.adi||'').toLowerCase().includes(q) || (r.gtipKodu||'').toLowerCase().includes(q));
  }, [yerliRows, filterText]);
  const filteredIthalRows = useMemo(() => {
    const q = (filterText || '').toLowerCase();
    if (!q) return ithalRows;
    return ithalRows.filter(r => (r.adi||'').toLowerCase().includes(q) || (r.gtipKodu||'').toLowerCase().includes(q));
  }, [ithalRows, filterText]);

  const totals = {
    yerli: {
      filtered: filteredYerliRows.reduce((s,r)=> s + numberOrZero(gorunenYerliMap.get(r.id)?.toplamTl), 0),
      all: gorunenYerliRows.reduce((s,r)=> s + numberOrZero(r.toplamTl), 0)
    },
    ithal: {
      filteredUsd: filteredIthalRows.reduce((s,r)=> s + numberOrZero(gorunenIthalMap.get(r.id)?.toplamUsd), 0),
      filteredTl: filteredIthalRows.reduce((s,r)=> s + numberOrZero(gorunenIthalMap.get(r.id)?.toplamTl), 0),
      allUsd: gorunenIthalRows.reduce((s,r)=> s + numberOrZero(r.toplamUsd), 0),
      allTl: gorunenIthalRows.reduce((s,r)=> s + numberOrZero(r.toplamTl), 0)
    }
  };

  const groupSummary = useMemo(()=>{
    const list = tab==='yerli' ? filteredYerliRows : filteredIthalRows;
    const map = new Map();
    const keyFn = groupBy==='gtip' ? (r)=> r.gtipKodu || '-' : groupBy==='birim' ? (r)=> r.birim || '-' : groupBy==='kullanilmis' ? (r)=> (kullanilmisMi(r.kullanilmisKod) ? 'KULLANILMIŞ' : 'YENİ') : null;
    if (!keyFn) return [];
    for (const r of list) {
      const k = keyFn(r);
      const o = map.get(k) || { count:0, toplamTl:0, toplamUsd:0 };
      o.count += 1;
      o.toplamTl += numberOrZero(r.toplamTl);
      o.toplamUsd += numberOrZero(r.toplamUsd);
      map.set(k,o);
    }
    return Array.from(map.entries()).map(([k,v])=> ({ key:k, ...v }));
  }, [tab, filteredYerliRows, filteredIthalRows, groupBy]);

  // 🚀 ENTERPRISE: Enhanced Keyboard shortcuts
  useEffect(()=>{
    const handler = (e)=>{
      if (revizeFinalizingRef.current) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
        return;
      }
      // ? veya Shift+/ - Yardım
      if (e.key==='?' || (e.shiftKey && e.key==='/')) { e.preventDefault(); setHelpOpen(true); }
      
      // Ctrl+Enter - Yeni satır ekle
      if ((e.ctrlKey||e.metaKey) && e.key==='Enter') { e.preventDefault(); if(isReviseStarted) addRow(); else openToast('warning', 'Satır eklemek için önce revize talebi başlatmanız gerekmektedir.'); }
      
      // Ctrl+S - Manuel kaydet
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s') { 
        e.preventDefault(); 
        if (isReviseStarted && (hasUnsavedChanges || hucreTaslagi)) {
          autoSaveToDb();
          openToast('info', 'Kaydediliyor...');
        } else if (!isReviseStarted) {
          openToast('warning', 'Kaydetmek için önce revize başlatın');
        }
      }
      
      // Ctrl+B - Toplu düzenleme (seçim varsa)
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='b' && selectionModel.length > 0 && isReviseStarted) { 
        e.preventDefault(); 
        setBatchEditOpen(true); 
      }
      
      // Ctrl+I - İstatistikleri göster
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='i') { 
        e.preventDefault(); 
        setQuickStatsOpen(true); 
      }
      
      // Tab değiştirme: Ctrl+1 (Yerli), Ctrl+2 (İthal)
      if ((e.ctrlKey||e.metaKey) && e.key==='1') { e.preventDefault(); setTab('yerli'); }
      if ((e.ctrlKey||e.metaKey) && e.key==='2') { e.preventDefault(); setTab('ithal'); }
      
      // Ctrl+A - Tümünü seç (aktif tabda)
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='a' && document.activeElement?.tagName !== 'INPUT') { 
        e.preventDefault(); 
        const list = tab === 'yerli' ? yerliRows : ithalRows;
        setSelectionModel(list.map(r => r.id));
      }
      
      // Escape - Seçimi temizle
      if (e.key === 'Escape' && selectionModel.length > 0) { 
        e.preventDefault(); 
        setSelectionModel([]); 
      }
      
      // Kopyala/Yapıştır
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='c' && selectionModel.length===1 && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); const id=selectionModel[0]; const list=tab==='yerli'?yerliRows:ithalRows; const row=list.find(r=>r.id===id); if(row) { setRowClipboard(row); openToast('info', 'Satır kopyalandı'); } }
      if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='v' && selectionModel.length===1 && rowClipboard && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); const id=selectionModel[0]; if(tab==='yerli') setYerliRows(rows=>{const idx=rows.findIndex(r=>r.id===id); const ins={...rowClipboard,id:Math.random().toString(36).slice(2)}; return [...rows.slice(0,idx+1),ins,...rows.slice(idx+1)];}); else setIthalRows(rows=>{const idx=rows.findIndex(r=>r.id===id); const ins={...rowClipboard,id:Math.random().toString(36).slice(2)}; return [...rows.slice(0,idx+1),ins,...rows.slice(idx+1)];}); openToast('success', 'Satır yapıştırıldı'); }
      
      // Delete - Seçili satırları sil
      if (e.key==='Delete' && selectionModel.length>0 && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); selectionModel.forEach(id=> delRow(id)); setSelectionModel([]); }
    };
    window.addEventListener('keydown', handler);
    return ()=> window.removeEventListener('keydown', handler);
  }, [selectionModel, tab, yerliRows, ithalRows, rowClipboard, isReviseStarted, hasUnsavedChanges, hucreTaslagi, autoSaveToDb]);

  // 🔧 SCROLL POZİSYONU KORUMA - YENİ YAKLAŞIM
  // DataGrid container ref'leri
  const yerliGridRef = useRef(null);
  const ithalGridRef = useRef(null);
  // Scroll pozisyonlarını sakla
  const scrollPositionRef = useRef({ yerli: { top: 0, left: 0 }, ithal: { top: 0, left: 0 } });
  // Render sayacı - scroll restore tetiklemek için
  const renderCountRef = useRef(0);
  // Restore işlemi sırasında scroll event'lerini yoksay
  const isRestoringRef = useRef(false);

  // Scroll event listener - pozisyon takibi (sürekli)
  useEffect(() => {
    const setupScrollListener = (gridRef, type) => {
      const scroller = gridRef.current?.querySelector('.MuiDataGrid-virtualScroller');
      if (!scroller) return null;
      
      const handleScroll = () => {
        // Restore sırasında kaydetme
        if (!isRestoringRef.current) {
          scrollPositionRef.current[type] = { 
            top: scroller.scrollTop, 
            left: scroller.scrollLeft 
          };
        }
      };
      
      scroller.addEventListener('scroll', handleScroll, { passive: true });
      return () => scroller.removeEventListener('scroll', handleScroll);
    };
    
    // DOM hazır olduğunda listener'ları kur
    const timer = setTimeout(() => {
      const cleanupYerli = setupScrollListener(yerliGridRef, 'yerli');
      const cleanupIthal = setupScrollListener(ithalGridRef, 'ithal');
      return () => {
        cleanupYerli?.();
        cleanupIthal?.();
      };
    }, 50);
    
    return () => clearTimeout(timer);
  }, [selectedTesvik?._id]);

  // 🔧 KRİTİK: useLayoutEffect ile her render sonrası scroll pozisyonunu geri yükle
  // Bu, DOM güncellemesinden SONRA ama paint'ten ÖNCE çalışır
  useLayoutEffect(() => {
    renderCountRef.current += 1;
    
    const gridRef = tab === 'yerli' ? yerliGridRef : ithalGridRef;
    const savedPosition = scrollPositionRef.current[tab];
    const scroller = gridRef.current?.querySelector('.MuiDataGrid-virtualScroller');
    
    if (scroller && (savedPosition.top > 0 || savedPosition.left > 0)) {
      isRestoringRef.current = true;
      
      // Hemen restore et
      scroller.scrollTop = savedPosition.top;
      scroller.scrollLeft = savedPosition.left;
      
      // Kısa bir süre sonra restore flag'ini kaldır
      requestAnimationFrame(() => {
        scroller.scrollTop = savedPosition.top;
        scroller.scrollLeft = savedPosition.left;
        setTimeout(() => {
          isRestoringRef.current = false;
        }, 50);
      });
    }
  }, [yerliRows, ithalRows, tab]);

  // Eski fonksiyon uyumluluk için (artık kullanılmıyor)
  const saveScrollPosition = useCallback(() => {}, []);
  const restoreScrollPosition = useCallback(() => {}, []);

  // 🔧 OPTIMIZED: updateYerli ve updateIthal - functional update pattern
  const updateYerli = useCallback((id, patch) => {
    setYerliRows(rows => rows.map(r => r.id === id ? calcYerli({ ...r, ...patch }, Object.keys(patch)) : r));
  }, []);

  const updateIthal = useCallback((id, patch, surumuKoru = false) => {
    if (!surumuKoru && ['miktar', 'birimFiyatiFob', 'doviz', 'toplamUsd', 'toplamTl', 'tlManuel', 'usdManuel', 'kurManuel', 'kurManuelDeger'].some((alan) => Object.hasOwn(patch, alan))) {
      const surumler = ithalDuzenlemeSurumleriRef.current;
      surumler.set(id, (surumler.get(id) || 0) + 1);
    }
    setIthalRows(rows => rows.map(r => r.id === id ? calcIthal({ ...r, ...patch }, Object.keys(patch)) : r));
  }, []);

  const processYerliRowUpdate = (newRow, oldRow) => {
    const patch = Object.fromEntries(Object.entries(newRow).filter(([key, value]) => value !== oldRow[key]));
    if ('toplamTl' in patch) {
      patch.toplamTl = parseTrCurrency(patch.toplamTl);
      patch.tlYerliManuel = true;
    }
    updateYerli(newRow.id, patch);
    return calcYerli({ ...oldRow, ...patch }, Object.keys(patch));
  };
  const ithalSatirDuzenle = async (newRow, oldRow, surum, zorlaHesapla = false) => {
    const yenidenDene = zorlaHesapla || ithalHesapHatalariRef.current.has(newRow.id);
    const degisenler = Object.keys(newRow).filter((alan) => newRow[alan] !== oldRow[alan]);
    const patch = Object.fromEntries(degisenler.map((alan) => [alan, newRow[alan]]));
    const girdiler = ['miktar', 'birimFiyatiFob', 'doviz'].filter((alan) => degisenler.includes(alan));
    if (girdiler.length) {
      patch.tlManuel = false;
      patch.usdManuel = false;
      if (girdiler.includes('doviz')) Object.assign(patch, { kurManuel: false, kurManuelDeger: 0 });
    }
    if (degisenler.includes('toplamUsd')) Object.assign(patch, { toplamUsd: parseTrCurrency(newRow.toplamUsd), usdManuel: true });
    if (degisenler.includes('toplamTl')) Object.assign(patch, {
      toplamTl: parseTrCurrency(newRow.toplamTl), tlManuel: true, __manualTLInput: newRow.toplamTl
    });
    // Girdileri kur isteğinden önce yaz. Sonraki hücre eski miktar/fiyatla başlamasın.
    updateIthal(newRow.id, patch, true);
    const kurGerekli = girdiler.length || degisenler.includes('toplamUsd') || yenidenDene;
    if (kurGerekli) await kurlariHazirla(newRow.doviz);
    const hesap = { ...newRow, ...patch };
    const kurlar = satirKurlari(hesap);
    if (kurGerekli && dovizKodu(hesap) && Number(hesap.miktar) * Number(hesap.birimFiyatiFob) > 0
      && (usdHesapla(hesap, kurlar.parite) === null || tlHesapla(hesap, kurlar.kur) === null)) {
      throw new Error(`${hesap.siraNo}. satırın ${hesap.doviz} kuru alınamadı. Kaydetmeyi tekrar deneyin.`);
    }
    const updatedRow = calcIthal(hesap, yenidenDene ? [...Object.keys(patch), 'miktar', 'birimFiyatiFob'] : Object.keys(patch));
    // Açıkça yazılan TL, daha önce seçilmiş manuel kurdan önceliklidir.
    if (degisenler.includes('toplamTl')) Object.assign(updatedRow, { toplamTl: patch.toplamTl, tlManuel: true });
    if (ithalDuzenlemeSurumleriRef.current.get(newRow.id) === surum) ithalHesapHatalariRef.current.delete(newRow.id);
    satiriYaz(updatedRow, surum, !!kurGerekli);
    return updatedRow;
  };
  const processIthalRowUpdate = (newRow, oldRow, zorlaHesapla = false) => {
    const surumler = ithalDuzenlemeSurumleriRef.current;
    const surum = (surumler.get(newRow.id) || 0) + 1;
    surumler.set(newRow.id, surum);
    const islem = ithalSatirDuzenle(newRow, oldRow, surum, zorlaHesapla).catch((hata) => {
      if (ithalDuzenlemeSurumleriRef.current.get(newRow.id) === surum) {
        ithalHesapHatalariRef.current.set(newRow.id, hata.message);
        openToast('error', hata.message);
      }
      return newRow;
    });
    const bekleyenler = bekleyenIthalDuzenlemeleriRef.current;
    bekleyenler.add(islem);
    const temizle = () => bekleyenler.delete(islem);
    islem.then(temizle, temizle);
    return islem;
  };

  const ithalHesabiTamamlanmamis = (satir) => ithalHesapHatalariRef.current.has(satir.id)
    || (!!dovizKodu(satir) && (usdEksik(satir) || tlEksik(satir)));
  const ithalHesaplariniTamamla = async () => {
    await Promise.all(bekleyenIthalDuzenlemeleriRef.current);
    const eksikler = sonIthalRowsRef.current.filter(ithalHesabiTamamlanmamis);
    await Promise.all(eksikler.map((satir) => processIthalRowUpdate(satir, satir, true)));
    const kalan = sonIthalRowsRef.current.find(ithalHesabiTamamlanmamis);
    if (kalan) throw new Error(ithalHesapHatalariRef.current.get(kalan.id) || `${kalan.siraNo}. satırın ${kalan.doviz} tutarları hesaplanamadı.`);
  };

  const calcYerli = yerliTutarlariniGuncelle;
  // İthal satırın tutarları — kural utils/ithalTutar'da (yalnız girdisi değişen tutar hesaplanır)
  const calcIthal = (r, degisenler = Object.keys(r)) => ithalTutarlariniGuncelle(r, degisenler, satirKurlari(r));
  const satiriYaz = (satir, surum, hemenYaz = false) => {
    const yaz = () => setIthalRows((rows) => {
      if (ithalDuzenlemeSurumleriRef.current.get(satir.id) !== surum) return rows;
      const patch = Object.fromEntries(['toplamUsd', 'toplamTl', 'tlManuel', 'usdManuel'].filter((alan) => Object.hasOwn(satir, alan)).map((alan) => [alan, satir[alan]]));
      // Kur beklenirken değişen ad/açıklama gibi alanlar eski kopyayla ezilmez.
      return rows.map((r) => (r.id === satir.id ? { ...r, ...patch } : r));
    });
    // Kaydetme sırasındaki tekrar, tamamlanan hesabı doğrulamadan önce ekrana işler.
    if (hemenYaz) flushSync(yaz);
    else yaz();
  };


  const addRow = () => {
    if (!isReviseStarted) {
      openToast('warning', 'Satır eklemek için önce revize talebi başlatmanız gerekmektedir.');
      return;
    }
    if (tab === 'yerli') setYerliRows(rows => { const nextSira = (rows[rows.length-1]?.siraNo || rows.length) + 1; return [...rows, { ...emptyYerli(), siraNo: nextSira }]; });
    else setIthalRows(rows => { const nextSira = (rows[rows.length-1]?.siraNo || rows.length) + 1; return [...rows, { ...emptyIthal(), siraNo: nextSira }]; });
  };
  const delRow = (id) => {
    if (tab === 'yerli') setYerliRows(rows => { const row = rows.find(r=> r.id===id); if (row && isReviseMode) { setDeletedRows(list=> { const next = [{ type:'yerli', row, date:new Date() }, ...list].slice(0,200); if(selectedTesvik?._id){ saveLS(`mk_deleted_${selectedTesvik._id}`, next); } return next; }); setActivityLog(log=> { const next = [{ type:'sil', list:'yerli', row, payload:null, date:new Date() }, ...log].slice(0,200); if(selectedTesvik?._id){ saveLS(`mk_activity_${selectedTesvik._id}`, next); } return next; }); } return rows.filter(r => r.id !== id); });
    else setIthalRows(rows => { const row = rows.find(r=> r.id===id); if (row && isReviseMode) { setDeletedRows(list=> { const next = [{ type:'ithal', row, date:new Date() }, ...list].slice(0,200); if(selectedTesvik?._id){ saveLS(`mk_deleted_${selectedTesvik._id}`, next); } return next; }); setActivityLog(log=> { const next = [{ type:'sil', list:'ithal', row, payload:null, date:new Date() }, ...log].slice(0,200); if(selectedTesvik?._id){ saveLS(`mk_activity_${selectedTesvik._id}`, next); } return next; }); } return rows.filter(r => r.id !== id); });
  };

  const handleUploadComplete = (files) => {
    if (!uploadRowId) return;
    const map = (r) => r.id === uploadRowId ? { ...r, dosyalar: [...(r.dosyalar||[]), ...files] } : r;
    if (tab === 'yerli') setYerliRows(rows => rows.map(map)); else setIthalRows(rows => rows.map(map));
  };

  // 🛡️ Yardımcı: Satırın rowId'sini garanti altına al (gerekirse autosave yap)
  const ensureRowId = async (liste, row) => {
    if (revizeFinalizingRef.current) return null;
    // Eğer zaten rowId varsa döndür
    if (row?.rowId) return row.rowId;
    if (!selectedTesvik?._id) return null;
    await ithalHesaplariniTamamla();
    // 1) Mevcut ekranı DB'ye kaydet (rowId'ler backend tarafından üretilecek)
    const payload = {
      yerli: yerliRows.map(r=>({ siraNo:r.siraNo, makineId:r.makineId, rowId:r.rowId, gtipKodu:r.gtipKodu, gtipAciklamasi:r.gtipAciklama, adiVeOzelligi:r.adi, miktar:r.miktar, birim:r.birim, birimAciklamasi:r.birimAciklamasi, birimFiyatiTl:r.birimFiyatiTl, toplamTutariTl:r.toplamTl, kdvIstisnasi:r.kdvIstisnasi, makineTechizatTipi:r.makineTechizatTipi, finansalKiralamaMi:r.finansalKiralamaMi, finansalKiralamaAdet:r.finansalKiralamaAdet, finansalKiralamaSirket:r.finansalKiralamaSirket, gerceklesenAdet:r.gerceklesenAdet, gerceklesenTutar:r.gerceklesenTutar, iadeDevirSatisVarMi:r.iadeDevirSatisVarMi, iadeDevirSatisAdet:r.iadeDevirSatisAdet, iadeDevirSatisTutar:r.iadeDevirSatisTutar, silinmeTarihi:r.silinmeTarihi, etuysSecili: !!r.etuysSecili, talep: cleanDateFields(r.talep), karar: cleanDateFields(r.karar) })),
      ithal: sonIthalRowsRef.current.map(r=>({ siraNo:r.siraNo, makineId:r.makineId, rowId:r.rowId, gtipKodu:r.gtipKodu, gtipAciklamasi:r.gtipAciklama, adiVeOzelligi:r.adi, miktar:r.miktar, birim:r.birim, birimAciklamasi:r.birimAciklamasi, birimFiyatiFob:r.birimFiyatiFob, gumrukDovizKodu:r.doviz, toplamTutarFobUsd:r.toplamUsd, toplamTutarFobTl:r.toplamTl, kurManuel:r.kurManuel, kurManuelDeger:r.kurManuelDeger, usdManuel: !!r.usdManuel, kullanilmisMakine:r.kullanilmisKod, kullanilmisMakineAciklama:r.kullanilmisAciklama, ckdSkdMi:r.ckdSkd, aracMi:r.aracMi, makineTechizatTipi:r.makineTechizatTipi, kdvMuafiyeti:r.kdvMuafiyeti, gumrukVergisiMuafiyeti:r.gumrukVergisiMuafiyeti, finansalKiralamaMi:r.finansalKiralamaMi, finansalKiralamaAdet:r.finansalKiralamaAdet, finansalKiralamaSirket:r.finansalKiralamaSirket, gerceklesenAdet:r.gerceklesenAdet, gerceklesenTutar:r.gerceklesenTutar, iadeDevirSatisVarMi:r.iadeDevirSatisVarMi, iadeDevirSatisAdet:r.iadeDevirSatisAdet, iadeDevirSatisTutar:r.iadeDevirSatisTutar, silinmeTarihi:r.silinmeTarihi, etuysSecili: !!r.etuysSecili, talep: cleanDateFields(r.talep), karar: cleanDateFields(r.karar) }))
    };
    await yeniTesvikService.saveMakineListeleri(selectedTesvik._id, payload);
    // 2) DB'den güncel listeyi çek ve ilgili satırı yakala
    const data = await yeniTesvikService.get(selectedTesvik._id);
    const list = (liste==='yerli' ? (data?.makineListeleri?.yerli||[]) : (data?.makineListeleri?.ithal||[]));
    // Önce sıra numarası ile bul, bulamazsa diğer alanlara bak
    let found = list.find(x => x.siraNo === row.siraNo);
    if (!found) {
      // Sıra numarası ile bulunamadıysa, diğer alanlarla dene
      const key = (x)=> `${x.gtipKodu||''}|${x.adiVeOzelligi||''}|${Number(x.miktar)||0}|${x.birim||''}`;
      const targetKey = `${row.gtipKodu||''}|${row.adi||row.adiVeOzelligi||''}|${Number(row.miktar)||0}|${row.birim||''}`;
      found = list.find(x => key(x) === targetKey);
    }
    const newRowId = found?.rowId || null;
    // 3) UI state'e rowId'yi uygula
    if (newRowId) {
      if (liste==='yerli') updateYerli(row.id, { rowId: newRowId }); else updateIthal(row.id, { rowId: newRowId });
    }
    return newRowId;
  };

  const openUpload = (rowId) => { setUploadRowId(rowId); setUploadOpen(true); };
  const closeUpload = () => { setUploadOpen(false); setUploadRowId(null); };

  // 📗 Boş şablon indir — müşteri: "Listeleri içe aktarmak için standart boş bir Excel şablonu
  // oluşturabilir miyiz?" Düzen müşterinin mak_list_sablon.xlsx'i (YERLİ / İTHAL); başlıklar içe
  // aktarmanın tanıdığı adların ta kendisi (utils/makineSablonu).
  const sablonIndir = async () => {
    try {
      await makineSablonuIndir();
      openToast('success', 'Boş şablon indirildi — doldurup "İçe Aktar" ile yükleyin');
    } catch (e) {
      console.error('Şablon oluşturulamadı:', e);
      openToast('error', 'Şablon oluşturulamadı');
    }
  };

  const exportExcel = async () => {
    // Daha profesyonel Excel çıktı: stil, dondurulmuş başlık, filtre, numara formatları,
    // veri doğrulama (EVET/HAYIR ve Makine Tipi), toplam satırları ve özet sayfası.

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Firma Yönetim Sistemi';
    wb.created = new Date();

    // Yardımcı: kolon index → harf
    const colLetter = (n) => {
      let s = ''; let x = n;
      while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); }
      return s;
    };

    // Yardımcı: sayfayı profesyonel hale getir - 🔧 GELİŞTİRİLMİŞ OKUNURLURLUK
    const finalizeSheet = (ws, numRows) => {
      // Başlık satırı - Daha belirgin
      const header = ws.getRow(1);
      header.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
      header.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      header.height = 28;
      header.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } }; // Koyu mavi başlık
        cell.border = { 
          top: { style: 'medium', color: { argb: 'FF0D47A1' } }, 
          left: { style: 'thin', color: { argb: 'FF0D47A1' } }, 
          bottom: { style: 'medium', color: { argb: 'FF0D47A1' } }, 
          right: { style: 'thin', color: { argb: 'FF0D47A1' } } 
        };
      });
      // Satır stilleri - Daha iyi okunurluk
      ws.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          row.alignment = { vertical: 'middle', wrapText: false };
          row.font = { size: 10 };
          row.height = 18;
          // Tüm hücrelere kenarlık ekle
          row.eachCell((cell) => {
            cell.border = cell.border || { 
              top: { style: 'thin', color: { argb: 'FFD0D0D0' } }, 
              left: { style: 'thin', color: { argb: 'FFD0D0D0' } }, 
              bottom: { style: 'thin', color: { argb: 'FFD0D0D0' } }, 
              right: { style: 'thin', color: { argb: 'FFD0D0D0' } } 
            };
          });
        }
      });
      // Dondur ve filtre ekle
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      const lastCol = colLetter(ws.columnCount);
      ws.autoFilter = `A1:${lastCol}1`;
      // Baskı ve kenar boşlukları
      ws.pageSetup = { fitToPage: true, orientation: 'landscape', margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5 } };
      // 🔧 GELİŞTİRİLMİŞ Zebra şerit (okunabilirlik) - Daha belirgin renk farkı
      for (let r = 2; r <= numRows; r++) {
        const row = ws.getRow(r);
        const bgColor = r % 2 === 0 ? 'FFF8F9FA' : 'FFFFFFFF'; // Açık gri / Beyaz
        row.eachCell((cell) => {
          // Sadece daha önce özel renk atanmamış hücreleri renklendir
          if (!cell.fill || cell.fill.fgColor?.argb === 'FFFFFFFF' || !cell.fill.fgColor) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
          }
        });
      }
    };

    // Lookup/Validation sayfası (gizli)
    const wsLists = wb.addWorksheet('Lists');
    wsLists.state = 'veryHidden';
    wsLists.getCell('A1').value = 'EVETHAYIR';
    wsLists.getCell('A2').value = 'EVET';
    wsLists.getCell('A3').value = 'HAYIR';
    wsLists.getCell('B1').value = 'MAKINE_TIPI';
    wsLists.getCell('B2').value = 'Ana Makine';
    wsLists.getCell('B3').value = 'Yardımcı Makine';

    // 🔧 GELİŞTİRİLMİŞ Alan setleri - Daha geniş sütunlar, daha iyi okunurluk
    const yerliColumns = [
      { header: 'Sıra No', key: 'siraNo', width: 10 },
      { header: 'Makine ID', key: 'makineId', width: 14 },
      { header: 'GTIP No', key: 'gtipKodu', width: 16 },
      { header: 'GTIP Açıklama', key: 'gtipAciklama', width: 40 },
      { header: 'Adı ve Özelliği', key: 'adi', width: 45 },
      { header: 'Miktarı', key: 'miktar', width: 12, numFmt: '#,##0' },
      { header: 'Birimi', key: 'birim', width: 10 },
      { header: 'Birim Açıklaması', key: 'birimAciklamasi', width: 18 },
      { header: 'Birim Fiyatı (TL)', key: 'birimFiyatiTl', width: 22, numFmt: '#,##0.00' },
      { header: 'Toplam Tutar (TL)', key: 'toplamTl', width: 22, numFmt: '#,##0.00' },
      { header: 'Makine Tipi', key: 'makineTechizatTipi', width: 16 },
      { header: 'KDV Muafiyeti', key: 'kdvIstisnasi', width: 14 },
      { header: 'Finansal Kir.', key: 'finansalKiralamaMi', width: 14 },
      { header: 'F.K. Adet', key: 'finansalKiralamaAdet', width: 12, numFmt: '#,##0' },
      { header: 'F.K. Şirket', key: 'finansalKiralamaSirket', width: 20 },
      { header: 'Gerç. Adet', key: 'gerceklesenAdet', width: 12, numFmt: '#,##0' },
      { header: 'Gerç. Tutar', key: 'gerceklesenTutar', width: 16, numFmt: '#,##0' },
      { header: 'İade/Devir/Satış', key: 'iadeDevirSatisVarMi', width: 16 },
      { header: 'İ/D/S Adet', key: 'iadeDevirSatisAdet', width: 12, numFmt: '#,##0' },
      { header: 'İ/D/S Tutar', key: 'iadeDevirSatisTutar', width: 16, numFmt: '#,##0' },
      { header: 'Durum', key: 'durum', width: 12 },
      { header: 'Silinme Tar.', key: 'silinmeTarihi', width: 14 },
      { header: 'Müracaat Tar.', key: 'muracaatTarihi', width: 14 },
      { header: 'Onay Tarihi', key: 'onayTarihi', width: 14 },
      { header: 'Talep Ad.', key: 'talepAdedi', width: 12, numFmt: '#,##0' },
      { header: 'Karar Kodu', key: 'kararKodu', width: 12 },
      { header: 'Karar Durumu', key: 'kararDurumu', width: 14 },
      { header: 'Onay. Adet', key: 'onaylananAdet', width: 12, numFmt: '#,##0' },
      { header: 'Değişiklik', key: 'degisiklikDurumu', width: 14 }
    ];

    const ithalColumns = [
      { header: 'Sıra No', key: 'siraNo', width: 10 },
      { header: 'Makine ID', key: 'makineId', width: 14 },
      { header: 'GTIP No', key: 'gtipKodu', width: 16 },
      { header: 'GTIP Açıklama', key: 'gtipAciklama', width: 40 },
      { header: 'Adı ve Özelliği', key: 'adi', width: 45 },
      { header: 'Miktarı', key: 'miktar', width: 12, numFmt: '#,##0' },
      { header: 'Birimi', key: 'birim', width: 10 },
      { header: 'Birim Açıklaması', key: 'birimAciklamasi', width: 18 },
      { header: 'Birim Fiyatı (FOB)', key: 'birimFiyatiFob', width: 22, numFmt: '#,##0.00' },
      { header: 'Döviz', key: 'doviz', width: 10 },
      { header: 'Manuel Kur', key: 'kurManuel', width: 12 },
      { header: 'Man. Kur Değ.', key: 'kurManuelDeger', width: 14, numFmt: '#,##0.0000' },
      { header: 'Uyg. Kur', key: 'uygulanankur', width: 14, numFmt: '#,##0.0000' },
      { header: 'Toplam ($)', key: 'toplamUsd', width: 18, numFmt: '#,##0.00' },
      { header: 'Toplam (TL)', key: 'toplamTl', width: 20, numFmt: '#,##0.00' },
      { header: 'Kullanılmış', key: 'kullanilmisKod', width: 12 },
      { header: 'Makine Tipi', key: 'makineTechizatTipi', width: 16 },
      { header: 'KDV Muaf.', key: 'kdvMuafiyeti', width: 12 },
      { header: 'G.V. Muaf.', key: 'gumrukVergisiMuafiyeti', width: 12 },
      { header: 'Finansal Kir.', key: 'finansalKiralamaMi', width: 14 },
      { header: 'F.K. Adet', key: 'finansalKiralamaAdet', width: 12, numFmt: '#,##0' },
      { header: 'F.K. Şirket', key: 'finansalKiralamaSirket', width: 20 },
      { header: 'Gerç. Adet', key: 'gerceklesenAdet', width: 12, numFmt: '#,##0' },
      { header: 'Gerç. Tutar', key: 'gerceklesenTutar', width: 16, numFmt: '#,##0' },
      { header: 'İade/Devir/Satış', key: 'iadeDevirSatisVarMi', width: 16 },
      { header: 'İ/D/S Adet', key: 'iadeDevirSatisAdet', width: 12, numFmt: '#,##0' },
      { header: 'İ/D/S Tutar', key: 'iadeDevirSatisTutar', width: 16, numFmt: '#,##0' },
      { header: 'Durum', key: 'durum', width: 12 },
      { header: 'Silinme Tar.', key: 'silinmeTarihi', width: 14 },
      { header: 'Müracaat Tar.', key: 'muracaatTarihi', width: 14 },
      { header: 'Onay Tarihi', key: 'onayTarihi', width: 14 },
      { header: 'Talep Ad.', key: 'talepAdedi', width: 12, numFmt: '#,##0' },
      { header: 'Karar Kodu', key: 'kararKodu', width: 12 },
      { header: 'Karar Durumu', key: 'kararDurumu', width: 14 },
      { header: 'Onay. Adet', key: 'onaylananAdet', width: 12, numFmt: '#,##0' },
      { header: 'Değişiklik', key: 'degisiklikDurumu', width: 14 }
    ];

    // Karar kodu helper - Enterprise Excel Export
    const getKararKodu = (karar) => karar?.kararDurumu === 'onay' ? 1 : karar?.kararDurumu === 'kismi_onay' ? 2 : karar?.kararDurumu === 'red' ? 3 : '';
    // Karar durumu adı + kod parantez içinde: "ONAY (1)", "KISMİ (2)", "RED (3)", "beklemede"
    const getKararAdi = (karar) => {
      if (karar?.kararDurumu === 'onay') return 'ONAY (1)';
      if (karar?.kararDurumu === 'kismi_onay') return 'KISMİ (2)';
      if (karar?.kararDurumu === 'red') return 'RED (3)';
      return 'beklemede';
    };
    // Renk kodları: 1=Yeşil, 2=Sarı, 3=Kırmızı
    const kararRenkler = { 1: 'FF22C55E', 2: 'FFEAB308', 3: 'FFEF4444' };
    const kararBgRenkler = { 1: 'FFDCFCE7', 2: 'FFFEF9C3', 3: 'FFFEE2E2' };
    // Beklemede renk
    const beklemedeBgRenk = 'FFF3F4F6';
    const beklemedeFontRenk = 'FF6B7280';

    // Yerli sayfası
    const wsYerli = wb.addWorksheet('Yerli');
    wsYerli.columns = yerliColumns;
    const yerliKararKoduCol = yerliColumns.findIndex(c => c.key === 'kararKodu') + 1;
    const yerliKararDurumuCol = yerliColumns.findIndex(c => c.key === 'kararDurumu') + 1;
    
    yerliRows.forEach((r) => {
      // Karar kodunu hesapla
      const kararKodu = getKararKodu(r.karar);
      const kararAdi = getKararAdi(r.karar);
      
      // Silinme durumunu belirle
      const isSilindi = !!r.silinmeTarihi;
      const durumText = isSilindi ? 'SİLİNDİ' : 'AKTİF';
      const silinmeTarihiText = r.silinmeTarihi ? new Date(r.silinmeTarihi).toLocaleDateString('tr-TR') : '';
      
      // 🔧 FIX: Birim açıklamasını doğru şekilde göster
      const birimGosterim = birimEtiketi(r.birim, r.birimAciklamasi);
      
      // Toplam TL'yi Excel içinde formülle üretelim
      const row = wsYerli.addRow({ 
        ...r, 
        makineId: r.makineId || '', // 🔧 FIX: Makine ID'yi garantile
        birim: r.birim || '', // Birim kodu
        birimAciklamasi: birimGosterim, // 🔧 FIX: Birim açıklamasını düzelt (ADET vb.)
        birimFiyatiTl: Number(r.birimFiyatiTl) || 0, // 🔧 FIX: Fiyatı sayıya çevir (string olabilir)
        toplamTl: undefined,
        durum: durumText,
        silinmeTarihi: silinmeTarihiText,
        muracaatTarihi: r?.talep?.talepTarihi ? new Date(r.talep.talepTarihi).toLocaleDateString('tr-TR') : '',
        onayTarihi: r?.karar?.kararTarihi ? new Date(r.karar.kararTarihi).toLocaleDateString('tr-TR') : '',
        talepAdedi: r?.talep?.istenenAdet || '',
        kararKodu: kararKodu,
        kararDurumu: kararAdi,
        onaylananAdet: r?.karar?.onaylananAdet || '',
        degisiklikDurumu: isSilindi ? '🗑️ SİLİNDİ' : r.degistirildi ? '✏️ DEĞİŞTİ' : ''
      });
      const miktarCol = yerliColumns.findIndex(c => c.key === 'miktar') + 1;
      const bfCol = yerliColumns.findIndex(c => c.key === 'birimFiyatiTl') + 1;
      const toplamCol = yerliColumns.findIndex(c => c.key === 'toplamTl') + 1;
      row.getCell(toplamCol).value = { formula: `${colLetter(miktarCol)}${row.number}*${colLetter(bfCol)}${row.number}` };
      
      // Karar durumuna göre renklendirme - Enterprise Level
      if (kararKodu && kararRenkler[kararKodu]) {
        // Karar kodu hücresi
        row.getCell(yerliKararKoduCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kararBgRenkler[kararKodu] } };
        row.getCell(yerliKararKoduCol).font = { bold: true, color: { argb: kararRenkler[kararKodu] } };
        // Karar durumu hücresi (artık "ONAY (1)" formatında)
        row.getCell(yerliKararDurumuCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kararBgRenkler[kararKodu] } };
        row.getCell(yerliKararDurumuCol).font = { bold: true, color: { argb: kararRenkler[kararKodu] } };
      } else if (!kararKodu && r.karar) {
        // Beklemede durumu
        row.getCell(yerliKararKoduCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: beklemedeBgRenk } };
        row.getCell(yerliKararKoduCol).font = { color: { argb: beklemedeFontRenk } };
        row.getCell(yerliKararDurumuCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: beklemedeBgRenk } };
        row.getCell(yerliKararDurumuCol).font = { color: { argb: beklemedeFontRenk } };
      }
      
      // Silinmiş/Değiştirilmiş satırları vurgula - Tüm satır renklendir
      const degisiklikCol = yerliColumns.findIndex(c => c.key === 'degisiklikDurumu') + 1;
      const durumCol = yerliColumns.findIndex(c => c.key === 'durum') + 1;
      const silinmeTarihiCol = yerliColumns.findIndex(c => c.key === 'silinmeTarihi') + 1;
      
      if (isSilindi) {
        // Silinen satır: Tüm satır açık kırmızı arka plan
        row.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE5E5' } };
        });
        row.getCell(degisiklikCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(degisiklikCol).font = { bold: true, color: { argb: 'FFDC2626' } };
        row.getCell(durumCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(durumCol).font = { bold: true, color: { argb: 'FFDC2626' } };
        row.getCell(silinmeTarihiCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(silinmeTarihiCol).font = { bold: true, color: { argb: 'FFDC2626' } };
      } else if (r.degistirildi) {
        // Değiştirilen satır: Tüm satır açık sarı arka plan
        row.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF8E1' } };
        });
        row.getCell(degisiklikCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        row.getCell(degisiklikCol).font = { bold: true, color: { argb: 'FF92400E' } };
      }
    });
    // Numara formatlarını uygula
    yerliColumns.forEach((c, idx) => { if (c.numFmt) wsYerli.getColumn(idx + 1).numFmt = c.numFmt; });
    finalizeSheet(wsYerli, wsYerli.rowCount);
    
    // 🔧 FİYAT SÜTUNLARINI VURGULA - Yerli
    const birimFiyatColY = yerliColumns.findIndex(c => c.key === 'birimFiyatiTl') + 1;
    const toplamTlColY = yerliColumns.findIndex(c => c.key === 'toplamTl') + 1;
    // Başlık hücrelerini sarı yap
    wsYerli.getCell(1, birimFiyatColY).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    wsYerli.getCell(1, birimFiyatColY).font = { bold: true, size: 11, color: { argb: 'FF92400E' } };
    wsYerli.getCell(1, toplamTlColY).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    wsYerli.getCell(1, toplamTlColY).font = { bold: true, size: 11, color: { argb: 'FF92400E' } };
    // Veri hücrelerini açık sarı yap
    for (let r = 2; r <= wsYerli.rowCount; r++) {
      const row = wsYerli.getRow(r);
      row.getCell(birimFiyatColY).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
      row.getCell(birimFiyatColY).font = { bold: true, color: { argb: 'FF78350F' } };
      row.getCell(toplamTlColY).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
      row.getCell(toplamTlColY).font = { bold: true, color: { argb: 'FF78350F' } };
    }
    
    // Veri doğrulama: EVET/HAYIR ve Makine Tipi
    const idxKdvY = yerliColumns.findIndex(c => c.key === 'kdvIstisnasi') + 1;
    const idxFkY = yerliColumns.findIndex(c => c.key === 'finansalKiralamaMi') + 1;
    const idxIadeY = yerliColumns.findIndex(c => c.key === 'iadeDevirSatisVarMi') + 1;
    const idxTipY = yerliColumns.findIndex(c => c.key === 'makineTechizatTipi') + 1;
    const endRowY = Math.max(wsYerli.rowCount + 100, 1000); // boş satırlar için ileriye kadar
    wsYerli.dataValidations.add(`${colLetter(idxKdvY)}2:${colLetter(idxKdvY)}${endRowY}`, { type: 'list', allowBlank: true, formulae: ['=Lists!$A$2:$A$3'] });
    wsYerli.dataValidations.add(`${colLetter(idxFkY)}2:${colLetter(idxFkY)}${endRowY}`, { type: 'list', allowBlank: true, formulae: ['=Lists!$A$2:$A$3'] });
    wsYerli.dataValidations.add(`${colLetter(idxIadeY)}2:${colLetter(idxIadeY)}${endRowY}`, { type: 'list', allowBlank: true, formulae: ['=Lists!$A$2:$A$3'] });
    wsYerli.dataValidations.add(`${colLetter(idxTipY)}2:${colLetter(idxTipY)}${endRowY}`, { type: 'list', allowBlank: true, formulae: ['=Lists!$B$2:$B$3'] });
    // Toplam satırı (TL)
    const totalRowY = wsYerli.addRow({});
    const toplamColY = yerliColumns.findIndex(c => c.key === 'toplamTl') + 1;
    totalRowY.getCell(toplamColY).value = { formula: `SUM(${colLetter(toplamColY)}2:${colLetter(toplamColY)}${wsYerli.rowCount - 1})` };
    totalRowY.font = { bold: true };

    // İthal sayfası
    const wsIthal = wb.addWorksheet('İthal');
    wsIthal.columns = ithalColumns;
    const ithalKararKoduCol = ithalColumns.findIndex(c => c.key === 'kararKodu') + 1;
    const ithalKararDurumuCol = ithalColumns.findIndex(c => c.key === 'kararDurumu') + 1;
    
    ithalRows.forEach((r) => {
      // Manuel kur durumunu ve uygulanan kuru hesapla
      let uygulanankur = 0;
      if (r.kurManuel && r.kurManuelDeger > 0) {
        uygulanankur = r.kurManuelDeger;
      } else if (r.doviz && r.doviz !== 'TRY' && r.toplamUsd > 0 && r.toplamTl > 0) {
        // Otomatik kuru hesapla
        uygulanankur = r.toplamTl / r.toplamUsd;
      } else if (r.doviz === 'TRY') {
        uygulanankur = 1;
      }
      
      // Karar kodunu hesapla
      const kararKodu = getKararKodu(r.karar);
      const kararAdi = getKararAdi(r.karar);
      
      // Silinme durumunu belirle
      const isSilindi = !!r.silinmeTarihi;
      const durumText = isSilindi ? 'SİLİNDİ' : 'AKTİF';
      const silinmeTarihiText = r.silinmeTarihi ? new Date(r.silinmeTarihi).toLocaleDateString('tr-TR') : '';
      
      // 🔧 FIX: Birim açıklamasını doğru şekilde göster
      const birimGosterim = birimEtiketi(r.birim, r.birimAciklamasi);
      
      // Satırı ekle
      const rowData = { 
        ...r, 
        makineId: r.makineId || '', // 🔧 FIX: Makine ID'yi garantile
        birim: r.birim || '', // Birim kodu
        birimAciklamasi: birimGosterim, // 🔧 FIX: Birim açıklamasını düzelt (ADET vb.)
        birimFiyatiFob: Number(r.birimFiyatiFob) || 0, // 🔧 FIX: Fiyatı sayıya çevir (string olabilir)
        kurManuel: r.kurManuel ? 'EVET' : 'HAYIR',
        uygulanankur: uygulanankur,
        durum: durumText,
        silinmeTarihi: silinmeTarihiText,
        muracaatTarihi: r?.talep?.talepTarihi ? new Date(r.talep.talepTarihi).toLocaleDateString('tr-TR') : '',
        onayTarihi: r?.karar?.kararTarihi ? new Date(r.karar.kararTarihi).toLocaleDateString('tr-TR') : '',
        talepAdedi: r?.talep?.istenenAdet || '',
        kararKodu: kararKodu,
        kararDurumu: kararAdi,
        onaylananAdet: r?.karar?.onaylananAdet || '',
        degisiklikDurumu: isSilindi ? '🗑️ SİLİNDİ' : r.degistirildi ? '✏️ DEĞİŞTİ' : ''
      };
      const row = wsIthal.addRow(rowData);
      
      // E-TUYS/manuel FOB $ zaten USD'dir; menşe dövizli birim fiyatla yeniden hesaplanmaz.
      const usdCol = ithalColumns.findIndex(c => c.key === 'toplamUsd') + 1;
      row.getCell(usdCol).value = Number(r.toplamUsd) || 0;
      
      // Karar durumuna göre renklendirme - Enterprise Level
      if (kararKodu && kararRenkler[kararKodu]) {
        // Karar kodu hücresi
        row.getCell(ithalKararKoduCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kararBgRenkler[kararKodu] } };
        row.getCell(ithalKararKoduCol).font = { bold: true, color: { argb: kararRenkler[kararKodu] } };
        // Karar durumu hücresi (artık "ONAY (1)" formatında)
        row.getCell(ithalKararDurumuCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kararBgRenkler[kararKodu] } };
        row.getCell(ithalKararDurumuCol).font = { bold: true, color: { argb: kararRenkler[kararKodu] } };
      } else if (!kararKodu && r.karar) {
        // Beklemede durumu
        row.getCell(ithalKararKoduCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: beklemedeBgRenk } };
        row.getCell(ithalKararKoduCol).font = { color: { argb: beklemedeFontRenk } };
        row.getCell(ithalKararDurumuCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: beklemedeBgRenk } };
        row.getCell(ithalKararDurumuCol).font = { color: { argb: beklemedeFontRenk } };
      }
      
      // Silinmiş/Değiştirilmiş satırları vurgula - Tüm satır renklendir
      const degisiklikCol = ithalColumns.findIndex(c => c.key === 'degisiklikDurumu') + 1;
      const durumCol = ithalColumns.findIndex(c => c.key === 'durum') + 1;
      const silinmeTarihiCol = ithalColumns.findIndex(c => c.key === 'silinmeTarihi') + 1;
      
      if (isSilindi) {
        // Silinen satır: Tüm satır açık kırmızı arka plan
        row.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE5E5' } };
        });
        row.getCell(degisiklikCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(degisiklikCol).font = { bold: true, color: { argb: 'FFDC2626' } };
        row.getCell(durumCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(durumCol).font = { bold: true, color: { argb: 'FFDC2626' } };
        row.getCell(silinmeTarihiCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(silinmeTarihiCol).font = { bold: true, color: { argb: 'FFDC2626' } };
      } else if (r.degistirildi) {
        // Değiştirilen satır: Tüm satır açık sarı arka plan
        row.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF8E1' } };
        });
        row.getCell(degisiklikCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        row.getCell(degisiklikCol).font = { bold: true, color: { argb: 'FF92400E' } };
      }
    });
    ithalColumns.forEach((c, idx) => { if (c.numFmt) wsIthal.getColumn(idx + 1).numFmt = c.numFmt; });
    finalizeSheet(wsIthal, wsIthal.rowCount);
    
    // 🔧 FİYAT SÜTUNLARINI VURGULA - İthal
    const birimFiyatColI = ithalColumns.findIndex(c => c.key === 'birimFiyatiFob') + 1;
    const toplamUsdColI = ithalColumns.findIndex(c => c.key === 'toplamUsd') + 1;
    const toplamTlColI = ithalColumns.findIndex(c => c.key === 'toplamTl') + 1;
    // Başlık hücrelerini sarı yap
    wsIthal.getCell(1, birimFiyatColI).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    wsIthal.getCell(1, birimFiyatColI).font = { bold: true, size: 11, color: { argb: 'FF92400E' } };
    wsIthal.getCell(1, toplamUsdColI).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    wsIthal.getCell(1, toplamUsdColI).font = { bold: true, size: 11, color: { argb: 'FF1E40AF' } };
    wsIthal.getCell(1, toplamTlColI).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
    wsIthal.getCell(1, toplamTlColI).font = { bold: true, size: 11, color: { argb: 'FF92400E' } };
    // Veri hücrelerini vurgula
    for (let r = 2; r <= wsIthal.rowCount; r++) {
      const row = wsIthal.getRow(r);
      row.getCell(birimFiyatColI).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
      row.getCell(birimFiyatColI).font = { bold: true, color: { argb: 'FF78350F' } };
      row.getCell(toplamUsdColI).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
      row.getCell(toplamUsdColI).font = { bold: true, color: { argb: 'FF1E40AF' } };
      row.getCell(toplamTlColI).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
      row.getCell(toplamTlColI).font = { bold: true, color: { argb: 'FF78350F' } };
    }
    
    // Manuel kur kolonlarını vurgula
    const kurManuelCol = ithalColumns.findIndex(c => c.key === 'kurManuel') + 1;
    const kurDegerCol = ithalColumns.findIndex(c => c.key === 'kurManuelDeger') + 1;
    const uygulanankurCol = ithalColumns.findIndex(c => c.key === 'uygulanankur') + 1;
    
    // Başlık hücrelerini renklendir
    wsIthal.getCell(1, kurManuelCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4ADE80' } };
    wsIthal.getCell(1, kurDegerCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4ADE80' } };
    wsIthal.getCell(1, uygulanankurCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF60A5FA' } };
    
    // Manuel kur kullanılan satırları vurgula
    wsIthal.eachRow((row, rowNumber) => {
      if (rowNumber > 1 && row.getCell(kurManuelCol).value === 'EVET') {
        row.getCell(kurManuelCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
        row.getCell(kurDegerCol).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
        row.getCell(kurDegerCol).font = { bold: true, color: { argb: 'FF065F46' } };
      }
    });
    // Veri doğrulama sütunları: EVET/HAYIR + Makine Tipi
    const idxKdvI = ithalColumns.findIndex(c => c.key === 'kdvMuafiyeti') + 1;
    const idxGvI = ithalColumns.findIndex(c => c.key === 'gumrukVergisiMuafiyeti') + 1;
    const idxFkI = ithalColumns.findIndex(c => c.key === 'finansalKiralamaMi') + 1;
    const idxIadeI = ithalColumns.findIndex(c => c.key === 'iadeDevirSatisVarMi') + 1;
    const idxTipI = ithalColumns.findIndex(c => c.key === 'makineTechizatTipi') + 1;
    const endRowI = Math.max(wsIthal.rowCount + 100, 1000);
    [idxKdvI, idxGvI, idxFkI, idxIadeI].forEach((idx) => wsIthal.dataValidations.add(`${colLetter(idx)}2:${colLetter(idx)}${endRowI}`, { type: 'list', allowBlank: true, formulae: ['=Lists!$A$2:$A$3'] }));
    wsIthal.dataValidations.add(`${colLetter(idxTipI)}2:${colLetter(idxTipI)}${endRowI}`, { type: 'list', allowBlank: true, formulae: ['=Lists!$B$2:$B$3'] });
    // Toplam satırları ($ ve TL)
    const totalRowI = wsIthal.addRow({});
    const colUsd = ithalColumns.findIndex(c => c.key === 'toplamUsd') + 1;
    const colTl = ithalColumns.findIndex(c => c.key === 'toplamTl') + 1;
    totalRowI.getCell(colUsd).value = { formula: `SUM(${colLetter(colUsd)}2:${colLetter(colUsd)}${wsIthal.rowCount - 1})` };
    totalRowI.getCell(colTl).value = { formula: `SUM(${colLetter(colTl)}2:${colLetter(colTl)}${wsIthal.rowCount - 1})` };
    totalRowI.font = { bold: true };

    // Manuel kur istatistikleri
    const manuelKurSayisi = ithalRows.filter(r => r.kurManuel).length;
    const manuelKurOrtalama = manuelKurSayisi > 0 
      ? ithalRows.filter(r => r.kurManuel).reduce((sum, r) => sum + (r.kurManuelDeger || 0), 0) / manuelKurSayisi
      : 0;
    
    // Karar istatistikleri
    const yerliOnay = yerliRows.filter(r => r.karar?.kararDurumu === 'onay').length;
    const yerliKismi = yerliRows.filter(r => r.karar?.kararDurumu === 'kismi_onay').length;
    const yerliRed = yerliRows.filter(r => r.karar?.kararDurumu === 'red').length;
    const ithalOnay = ithalRows.filter(r => r.karar?.kararDurumu === 'onay').length;
    const ithalKismi = ithalRows.filter(r => r.karar?.kararDurumu === 'kismi_onay').length;
    const ithalRed = ithalRows.filter(r => r.karar?.kararDurumu === 'red').length;
    
    // Özet sayfası
    const wsSummary = wb.addWorksheet('Özet');
    wsSummary.columns = [ { header: 'Alan', key: 'k', width: 35 }, { header: 'Değer', key: 'v', width: 45 } ];
    wsSummary.addRows([
      { k: 'Tarih', v: new Date().toLocaleString('tr-TR') },
      { k: 'Belge', v: selectedTesvik ? `${selectedTesvik.tesvikId || selectedTesvik.gmId} — ${selectedTesvik.yatirimciUnvan || selectedTesvik.firma?.tamUnvan || ''}` : '-' },
      { k: '', v: '' }, // Boş satır
      { k: 'YERLİ LİSTE', v: '' },
      { k: 'Yerli Toplam Satır', v: yerliRows.length },
      { k: 'Yerli Toplam (TL)', v: yerliToplamTl },
      { k: '✅ Onay (Kod: 1)', v: yerliOnay },
      { k: '⚠️ Kısmi Onay (Kod: 2)', v: yerliKismi },
      { k: '❌ Red (Kod: 3)', v: yerliRed },
      { k: '', v: '' }, // Boş satır
      { k: 'İTHAL LİSTE', v: '' },
      { k: 'İthal Toplam Satır', v: ithalRows.length },
      { k: 'İthal Toplam ($)', v: ithalToplamUsd },
      { k: 'İthal Toplam (TL)', v: ithalToplamTl },
      { k: '✅ Onay (Kod: 1)', v: ithalOnay },
      { k: '⚠️ Kısmi Onay (Kod: 2)', v: ithalKismi },
      { k: '❌ Red (Kod: 3)', v: ithalRed },
      { k: '', v: '' }, // Boş satır
      { k: 'DÖVİZ KURU BİLGİLERİ', v: '' },
      { k: 'Manuel Kur Kullanılan Satır Sayısı', v: manuelKurSayisi },
      { k: 'Ortalama Manuel Kur', v: manuelKurOrtalama > 0 ? manuelKurOrtalama.toFixed(4) : '-' },
      { k: 'Manuel Kur Kullanım Oranı', v: ithalRows.length > 0 ? `%${((manuelKurSayisi / ithalRows.length) * 100).toFixed(1)}` : '-' },
      { k: '', v: '' }, // Boş satır
      { k: 'KARAR KODLARI', v: '' },
      { k: '1 = ONAY (Yeşil)', v: 'Tam onay verilmiş' },
      { k: '2 = KISMİ (Sarı)', v: 'Kısmi onay verilmiş' },
      { k: '3 = RED (Kırmızı)', v: 'Reddedilmiş' }
    ]);
    wsSummary.getColumn(2).numFmt = '#,##0';
    wsSummary.getRow(1).font = { bold: true };
    
    // Başlık satırlarını vurgula
    [4, 11, 19, 24].forEach(rowNum => {
      const row = wsSummary.getRow(rowNum);
      row.font = { bold: true, size: 12 };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
    });
    
    // Manuel kur bilgilerini vurgula
    [20, 21, 22].forEach(rowNum => {
      wsSummary.getRow(rowNum).getCell(1).font = { color: { argb: 'FF065F46' } };
    });
    
    // Karar satırlarını renklendir
    // Yerli karar satırları (7, 8, 9)
    wsSummary.getRow(7).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }; cell.font = { bold: true, color: { argb: 'FF15803D' } }; });
    wsSummary.getRow(8).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } }; cell.font = { bold: true, color: { argb: 'FFA16207' } }; });
    wsSummary.getRow(9).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }; cell.font = { bold: true, color: { argb: 'FFDC2626' } }; });
    // İthal karar satırları (15, 16, 17)
    wsSummary.getRow(15).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }; cell.font = { bold: true, color: { argb: 'FF15803D' } }; });
    wsSummary.getRow(16).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } }; cell.font = { bold: true, color: { argb: 'FFA16207' } }; });
    wsSummary.getRow(17).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }; cell.font = { bold: true, color: { argb: 'FFDC2626' } }; });
    // Karar kod açıklamaları (25, 26, 27)
    wsSummary.getRow(25).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }; });
    wsSummary.getRow(26).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } }; });
    wsSummary.getRow(27).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }; });

    // Çıktıyı indir
    const buff = await wb.xlsx.writeBuffer();
    const blob = new Blob([buff], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `makine_tec_yonetimi_${new Date().toISOString().slice(0,10)}.xlsx`;
    a.click(); window.URL.revokeObjectURL(url);
  };

  const loadTesvikMakineListeleri = async (tesvikId) => {
    if (!tesvikId) return;
    const data = await yeniTesvikService.get(tesvikId);
    // Detay ile seçili teşviki zenginleştir (belge tarihi gibi alanları meta için kullanacağız)
    setSelectedTesvik(prev => ({ ...(prev||{}), ...(data||{}) }));
    // Muafiyetleri destek unsurlarından türet
    const destekList = Array.isArray(data?.destekUnsurlari) ? data.destekUnsurlari : [];
    const hasGumruk = destekList.some(d => (d?.destekUnsuru || '').toLowerCase() === 'gümrük vergisi muafiyeti');
    const hasKdv = destekList.some(d => (d?.destekUnsuru || '').toLowerCase() === 'kdv istisnası' || (d?.destekUnsuru || '').toLowerCase() === 'kdv i̇stisnası');
    setGumrukMuaf(!!hasGumruk);
    setKdvMuaf(!!hasKdv);
    const yerli = (data?.makineListeleri?.yerli || []).map(r => ({
      id: r.rowId || Math.random().toString(36).slice(2),
      rowId: r.rowId,
      siraNo: r.siraNo || 0,
      makineId: r.makineId || '',
      gtipKodu: r.gtipKodu || '',
      gtipAciklama: r.gtipAciklamasi || '',
      adi: r.adiVeOzelligi || '',
      miktar: r.miktar || 0,
      birim: r.birim || '', birimAciklamasi: r.birimAciklamasi || '',
      birimFiyatiTl: r.birimFiyatiTl || 0,
      toplamTl: r.toplamTutariTl || 0,
      kdvIstisnasi: r.kdvIstisnasi || '',
      makineTechizatTipi: r.makineTechizatTipi || '',
      finansalKiralamaMi: r.finansalKiralamaMi || '',
      finansalKiralamaAdet: r.finansalKiralamaAdet || 0,
      finansalKiralamaSirket: r.finansalKiralamaSirket || '',
      gerceklesenAdet: r.gerceklesenAdet || 0,
      gerceklesenTutar: r.gerceklesenTutar || 0,
      iadeDevirSatisVarMi: r.iadeDevirSatisVarMi || '',
      iadeDevirSatisAdet: r.iadeDevirSatisAdet || 0,
      iadeDevirSatisTutar: r.iadeDevirSatisTutar || 0,
      silinmeTarihi: r.silinmeTarihi ? new Date(r.silinmeTarihi) : null,
      talep: r.talep || null,
      karar: r.karar || null,
      etuysSecili: !!r.etuysSecili
    }));
    const ithal = (data?.makineListeleri?.ithal || []).map(r => ({
      id: r.rowId || Math.random().toString(36).slice(2),
      rowId: r.rowId,
      siraNo: r.siraNo || 0,
      makineId: r.makineId || '',
      gtipKodu: r.gtipKodu || '',
      gtipAciklama: r.gtipAciklamasi || '',
      adi: r.adiVeOzelligi || '',
      miktar: r.miktar || 0,
      birim: r.birim || '', birimAciklamasi: r.birimAciklamasi || '',
      birimFiyatiFob: r.birimFiyatiFob || 0,
      doviz: r.gumrukDovizKodu || '',
      toplamUsd: r.toplamTutarFobUsd || 0,
      toplamTl: r.toplamTutarFobTl || 0,
      kurManuel: r.kurManuel || false,
      kurManuelDeger: r.kurManuelDeger || 0, usdManuel: !!r.usdManuel,
      kdvIstisnasi: r.kdvIstisnasi || '',
      // Saklanan değer HAYIR/KM/KK gibi olabiliyor; Select bakanlık kodu
          // bekliyor. Çevrilmezse ızgarada BOŞ görünür (bkz. makineFormat notu).
          kullanilmisKod: kullanilmisKoduNormalle(r.kullanilmisMakine),
      kullanilmisAciklama: r.kullanilmisMakineAciklama || '',
      ckdSkd: r.ckdSkdMi || '',
      aracMi: r.aracMi || '',
      makineTechizatTipi: r.makineTechizatTipi || '',
      kdvMuafiyeti: r.kdvMuafiyeti || '',
      gumrukVergisiMuafiyeti: r.gumrukVergisiMuafiyeti || '',
      finansalKiralamaMi: r.finansalKiralamaMi || '',
      finansalKiralamaAdet: r.finansalKiralamaAdet || 0,
      finansalKiralamaSirket: r.finansalKiralamaSirket || '',
      gerceklesenAdet: r.gerceklesenAdet || 0,
      gerceklesenTutar: r.gerceklesenTutar || 0,
      iadeDevirSatisVarMi: r.iadeDevirSatisVarMi || '',
      iadeDevirSatisAdet: r.iadeDevirSatisAdet || 0,
      iadeDevirSatisTutar: r.iadeDevirSatisTutar || 0,
      silinmeTarihi: r.silinmeTarihi ? new Date(r.silinmeTarihi) : null,
      talep: r.talep || null,
      karar: r.karar || null,
      etuysSecili: !!r.etuysSecili
    }));
    
    // 🔧 LocalStorage'dan kaydedilmiş siraNo ve makineId değerlerini al ve birleştir
    const lsYerli = loadLS(`mk_${tesvikId}_yerli`, []);
    const lsIthal = loadLS(`mk_${tesvikId}_ithal`, []);
    
    // Veritabanı verisini localStorage ile birleştir (siraNo ve makineId için localStorage öncelikli)
    const mergedYerli = yerli.map((row, idx) => {
      const lsRow = lsYerli.find(ls => ls.rowId === row.rowId || ls.gtipKodu === row.gtipKodu);
      return {
        ...row,
        siraNo: lsRow?.siraNo || row.siraNo || (idx + 1), // localStorage > DB > index+1
        makineId: lsRow?.makineId || row.makineId || ''
      };
    });
    
    const mergedIthal = ithal.map((row, idx) => {
      const lsRow = lsIthal.find(ls => ls.rowId === row.rowId || ls.gtipKodu === row.gtipKodu);
      return {
        ...row,
        siraNo: lsRow?.siraNo || row.siraNo || (idx + 1), // localStorage > DB > index+1
        makineId: lsRow?.makineId || row.makineId || ''
      };
    });
    
    setYerliRows(mergedYerli);
    setIthalRows(mergedIthal);
  };

  const searchTesvik = async (q) => {
    try {
      setLoadingTesvik(true);
      const text = (q || '').trim();
      if (text.length < 2) {
        // 2 karakter altı: son kayıtlar
        const res = await api.get('/yeni-tesvik', { params: { limit: 20 } });
        setTesvikOptions(res.data?.data?.tesvikler || []);
        return;
      }
      // müşteri: makine listesinde eski + yeni belgeler birlikte aransın (birleşik arama)
      const res = await api.get('/tesvik/birlesik-arama', { params: { q: text } });
      setTesvikOptions(res.data?.data?.tesvikler || []);
    } catch (e) {
      setTesvikOptions([]);
    } finally {
      setLoadingTesvik(false);
    }
  };
  // ⏱️ Arama debounce (300ms) — her tuş vuruşunda 2 koleksiyonu taramamak için
  const searchDebounceRef = useRef(null);
  const searchTesvikDebounced = (q) => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => searchTesvik(q), 300);
  };


  // 📥 Excel / CSV içe aktarma. Başlık sözlüğü, satır çözümü ve birleştirme utils/makineSablonu'nda
  // (ikiz ekranla ortak, testli). Müşteri: "excel ile içe aktarınca güncellenen-yeni eklenen makineler
  // eklenecek, diğerlerine dokunulmayacak". Boş hücre mevcut değeri silmez; müşterinin YERLİ/İTHAL
  // şablonu, kendi dışa aktarımımız ve eski dosyalar aynı yoldan okunur.
  const importExcel = async (file) => {
    try {
      const lookupGtipDescription = (gtipKodu) => {
        if (!gtipKodu) return '';
        const cleanKodu = gtipKodu.toString().replace(/\D/g, '');
        if (!cleanKodu) return '';
        const found = GTIP_DATA.GTIP_CODES.find(c => {
          const cleanC = c.replace(/^"|"$/g, '').split(' - ')[0].replace(/\D/g, '');
          return cleanC === cleanKodu || cleanC.startsWith(cleanKodu) || cleanKodu.startsWith(cleanC);
        });
        if (found) {
          const parts = found.replace(/^"|"$/g, '').split(' - ');
          parts.shift();
          return parts.join(' - ').trim();
        }
        return '';
      };
      const { yerli, ithal } = file.name.toLowerCase().endsWith('.csv')
        ? csvSatirlariniOku(await file.text(), file.name)
        : excelSatirlariniOku(await file.arrayBuffer());
      if (!yerli.length && !ithal.length) {
        openToast('error', 'Dosyada makine satırı bulunamadı. Sayfa adları "YERLİ" / "İTHAL" olmalı; boş şablonu indirip kullanabilirsiniz.');
        return;
      }
      const coz = (satirlar, tur) => satirlar.map((r, i) => makineSatiriCoz(r, tur, { sira: i + 1, gtipAciklamaBul: lookupGtipDescription }));
      const ozet = [];
      let eksikli = 0;
      const ozetle = (ad, s) => {
        ozet.push(`${ad}: ${s.added} yeni eklendi, ${s.updated} güncellendi, ${s.untouched} satıra dokunulmadı`);
        eksikli += s.warned;
      };
      if (yerli.length) {
        const sonuc = iceAktarimBirlestir(yerliRows, coz(yerli, 'yerli'), calcYerli);
        setYerliRows(sonuc.list);
        ozetle('Yerli', sonuc);
      }
      if (ithal.length) {
        const sonuc = iceAktarimBirlestir(ithalRows, coz(ithal, 'ithal'), calcIthal);
        setIthalRows(sonuc.list);
        ozetle('İthal', sonuc);
      }
      if (eksikli) ozet.push(`${eksikli} yeni satırda ad/birim/miktar/döviz eksik`);
      openToast(eksikli ? 'warning' : 'success', `${ozet.join(' · ')}.`);
    } catch (err) {
      console.error("İçe aktarma hatası:", err);
      openToast('error', 'Dosya okunurken veya dönüştürülürken bir hata oluştu');
    }
  };

  // "Kurları yeniden hesapla": TL'si elle girilmemiş satırlarda $ (parite) ve TL (kur) bugünkü kurla
  const recalcIthalTotals = async () => {
    await Promise.all([...new Set(ithalRows.map(dovizKodu))].map(kurlariHazirla));
    setIthalRows((rows) => rows.map((r) => (r.tlManuel ? r : calcIthal(r, ['doviz']))));
  };

  const duplicateRow = (rows, id) => {
    const idx = rows.findIndex(r => r.id === id);
    if (idx === -1) return rows;
    const copy = { ...rows[idx], id: Math.random().toString(36).slice(2) };
    return [...rows.slice(0, idx + 1), copy, ...rows.slice(idx + 1)];
  };

  // Favorites storage helpers
  const loadFav = (key) => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } };
  const saveFav = (key, list) => { yerelYaz(key, JSON.stringify(list)); };
  const getFavKey = (type) => type==='gtip' ? 'fav_gtip' : type==='unit' ? 'fav_units' : 'fav_currencies';
  const addFavorite = (type, item) => { const key = getFavKey(type); const list = loadFav(key); const exists = list.find(x => x.kod === item.kod); if (!exists){ const next = [item, ...list].slice(0,50); saveFav(key,next);} };
  const removeFavorite = (type, code) => { const key = getFavKey(type); const list = loadFav(key).filter(x => x.kod !== code); saveFav(key,list); };
  const openFavMenu = (event, type, rowId) => { setFavAnchor(event.currentTarget); setFavType(type); setFavRowId(rowId); };
  const closeFavMenu = () => { setFavAnchor(null); setFavType(null); setFavRowId(null); };

  // Templates helpers
  const saveTemplate = () => {
    if (!contextRow) return;
    const tpl = tab==='yerli' ? (({ gtipKodu, gtipAciklama, adi, miktar, birim, birimFiyatiTl, kdvIstisnasi })=>({ gtipKodu, gtipAciklama, adi, miktar, birim, birimFiyatiTl, kdvIstisnasi })) (contextRow)
                              : (({ gtipKodu, gtipAciklama, adi, miktar, birim, birimFiyatiFob, doviz, kullanilmisKod, kullanilmisAciklama, ckdSkd, aracMi })=>({ gtipKodu, gtipAciklama, adi, miktar, birim, birimFiyatiFob, doviz, kullanilmisKod, kullanilmisAciklama, ckdSkd, aracMi })) (contextRow);
    if (tab==='yerli') {
      const next = [tpl, ...templatesYerli].slice(0,50); setTemplatesYerli(next); yerelYaz('mk_tpl_yerli', JSON.stringify(next));
    } else {
      const next = [tpl, ...templatesIthal].slice(0,50); setTemplatesIthal(next); yerelYaz('mk_tpl_ithal', JSON.stringify(next));
    }
  };
  const insertTemplate = (tpl) => {
    if (tab==='yerli') setYerliRows(rows => [...rows, calcYerli({ id: Math.random().toString(36).slice(2), ...tpl })]);
    else setIthalRows(rows => [...rows, calcIthal({ id: Math.random().toString(36).slice(2), ...tpl })]);
  };

  // Madde 10: "toplu işlem - toplu tarih vs girebilelim".
  // tarih verilmezse eski davranış korunur (satırdaki tarih, yoksa bugün).
  // Toplu talep/karar yanıtındaki satırları ekrana işler. Belge baştan YÜKLENMEZ: eskiden sonunda
  // setSelectedTesvik(fresh) çağrılıyor, seçili belge etkisi revize modunu kapatıp kaydedilmemiş
  // düzenlemeleri atıyordu (müşteri: "Toplu işlem yapınca otomatik olarak revizeyi bitiriyor").
  const topluSonucuUygula = (result, islemler, alan) => {
    const guncelSatirlar = result?.data?.makineListeleri?.[tab] || [];
    for (const { row, rowId } of islemler) {
      const guncel = guncelSatirlar.find(r => r.rowId === rowId) || guncelSatirlar.find(r => result?.ozet?.guncellenen?.includes(r.rowId) && Number(r.siraNo) === Number(row.siraNo) && r.adiVeOzelligi === row.adi);
      if (!guncel) continue;
      const degisim = { rowId: guncel.rowId, [alan]: guncel[alan] };
      if (tab === 'yerli') updateYerli(row.id, degisim); else updateIthal(row.id, degisim);
    }
  };

  // Müşteri: "Toplu işlem yapmak aşırı yavaş oluyor, 10 tane makineye talep tarihinin dolması bile
  // 1dk sürüyor neredeyse, tek tek doluyor tarihler." Her satır ayrı istekti ve her yanıt belgenin
  // tamamını dönüyordu; artık seçilen satırlar TEK istekte uygulanıyor.
  const topluIslemleriHazirla = async (satirIcin) => {
    const list = tab === 'yerli' ? yerliRows : ithalRows;
    const selected = list.filter(row => selectionModel.includes(row.id));
    let savedRows = null;
    if (selected.some(row => !row.rowId)) {
      // Kimliği olmayan bütün satırları bir kez kaydet; her satırda yeniden
      // kaydetmek önceki satırın yeni kimliğini geçersiz kılıyordu.
      await ensureRowId(tab, selected.find(row => !row.rowId));
      const fresh = await yeniTesvikService.get(selectedTesvik._id);
      savedRows = fresh?.makineListeleri?.[tab] || [];
      const setRows = tab === 'yerli' ? setYerliRows : setIthalRows;
      setRows(rows => rows.map((row, index) => ({ ...row, rowId: savedRows[index]?.rowId || row.rowId })));
    }
    return selected.map(row => ({
      row,
      rowId: savedRows ? savedRows[list.indexOf(row)]?.rowId : row.rowId,
      match: { siraNo: row.siraNo, makineId: row.makineId, gtipKodu: row.gtipKodu,
        adiVeOzelligi: row.adi, miktar: row.miktar, birim: row.birim },
      ...satirIcin(row)
    }));
  };

  const handleBulkTalep = async (tarih) => {
    if (revizeFinalizingRef.current) return;
    if (!selectedTesvik || selectionModel.length === 0) return;
    try {
      const islemler = await topluIslemleriHazirla((row) => ({
        talep: { durum: 'bakanliga_gonderildi', istenenAdet: Number(row.miktar) || 0, talepTarihi: tarih || row?.talep?.talepTarihi || new Date() }
      }));
      if (islemler.length === 0) return;
      const result = await yeniTesvikService.setMakineTalepToplu(selectedTesvik._id, {
        liste: tab, islemler: islemler.map(({ rowId, match, talep }) => ({ rowId, match, talep }))
      });
      topluSonucuUygula(result, islemler, 'talep');
      openToast(result?.ozet?.bulunamayan?.length ? 'warning' : 'success', result?.message || 'Talep durumları güncellendi');
    } catch (e) {
      openToast('error', e?.response?.data?.message || 'Toplu talep güncellenemedi');
    }
  };

  // Kısmi onay adedi ve tarih dışarıdan (toplu diyalog) gelir; ikisi de verilmezse eski davranış
  // (prompt / satırdaki tarih, yoksa bugün) korunur.
  const handleBulkKarar = async (type, adet, tarih) => {
    if (revizeFinalizingRef.current) return;
    if (!selectedTesvik || selectionModel.length === 0) return;
    let onayAdet = Number(adet) || 0;
    if (type === 'kismi_onay' && !onayAdet) {
      const v = window.prompt('Kısmi onay adedi');
      onayAdet = Number(v) || 0;
    }
    try {
      const islemler = await topluIslemleriHazirla((row) => ({
        karar: {
          kararDurumu: type,
          onaylananAdet: type === 'kismi_onay' ? onayAdet : (type === 'onay' ? Number(row.miktar) || 0 : 0),
          kararTarihi: tarih || row?.karar?.kararTarihi || new Date()
        }
      }));
      if (islemler.length === 0) return;
      const result = await yeniTesvikService.setMakineKararToplu(selectedTesvik._id, {
        liste: tab, islemler: islemler.map(({ rowId, match, karar }) => ({ rowId, match, karar }))
      });
      topluSonucuUygula(result, islemler, 'karar');
      openToast(result?.ozet?.bulunamayan?.length ? 'warning' : 'success', result?.message || 'Karar durumları güncellendi');
    } catch (e) {
      openToast('error', e?.response?.data?.message || 'Toplu karar güncellenemedi');
    }
  };

  // İptal, sunucudaki başlangıç görüntüsünü tek işlemle geri yükler; otomatik/manuel
  // kaydedilmiş fiyatlar, ekle-sil ve hemen yazılan talep/karar tarihleri de geri alınır.
  const revizeIptal = async () => {
    if (!selectedTesvik?._id || !aktifRevizeIdRef.current || revizeFinalizingRef.current) return;
    revizeFinalizingRef.current = true;
    setRevizeMesgul(true);
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    try {
      const sonuc = await yeniTesvikService.cancelMakineRevizyon(selectedTesvik._id, aktifRevizeIdRef.current);
      await loadMakineData(selectedTesvik._id, { yerelYedek: false, veri: { makineListeleri: sonuc.makineListeleri } });
      aktifRevizeIdRef.current = null;
      const list = await yeniTesvikService.listMakineRevizyonlari(selectedTesvik._id, { ozet: true }).catch(() => []);
      setRevList(list.reverse());
      setIsReviseMode(false); setIsReviseStarted(false);
      setSelectionModel([]);
      setHasUnsavedChanges(false);
      openToast('info', 'Revizyon iptal edildi; başlangıçtaki makine listesi geri yüklendi');
    } catch (e) {
      openToast('error', e?.response?.data?.message || 'Revizyon iptal edilemedi; tekrar deneyin');
    } finally {
      revizeFinalizingRef.current = false;
      setRevizeMesgul(false);
    }
  };

  const seciliBelgeId = selectedTesvik?._id;
  const duzenlemeleriKaydet = async (sonlandir) => {
    if (!seciliBelgeId || revizeFinalizingRef.current) return;
    if (sonlandir && !window.confirm('Revize bitir?')) return;
    revizeFinalizingRef.current = true;
    clearTimeout(autoSaveTimerRef.current);
    clearTimeout(autoSaveTimeoutRef.current);
    try {
      flushSync(() => {
        const grid = gridApiRef.current;
        for (const [id, alanlar] of Object.entries(hucreModlariRef.current)) {
          for (const [field, { mode }] of Object.entries(alanlar)) {
            if (mode === 'edit' && grid.getCellMode(id, field) === 'edit') {
              grid.stopCellEditMode({ id, field });
            }
          }
        }
        const odak = document.activeElement;
        if (odak?.matches('input, select, textarea')) odak.blur();
        setRevizeMesgul(true);
      });
      openToast('info', 'Revize kaydediliyor...');
      await ithalHesaplariniTamamla();
      setBitirilecekBelgeId({ belgeId: seciliBelgeId, sonlandir });
    } catch (error) {
      revizeFinalizingRef.current = false;
      setRevizeMesgul(false);
      openToast('error', `Makine listesi kaydedilemedi: ${error?.response?.data?.message || error.message}`);
    }
  };

  const revizeBitir = () => duzenlemeleriKaydet(true);

  useEffect(() => {
    if (!bitirilecekBelgeId) return;
    const { belgeId, sonlandir } = bitirilecekBelgeId;
    setBitirilecekBelgeId(null);
    const kaydet = async () => {
      try {
        if (belgeId !== seciliBelgeId) throw new Error('Seçili belge değişti.');
        const payload = {
          yerli: yerliRows.map(r=>({ siraNo:r.siraNo, makineId:r.makineId, rowId:r.rowId, gtipKodu:r.gtipKodu, gtipAciklamasi:r.gtipAciklama, adiVeOzelligi:r.adi, miktar:r.miktar, birim:r.birim, birimAciklamasi:r.birimAciklamasi, birimFiyatiTl:r.birimFiyatiTl, toplamTutariTl:r.toplamTl, kdvIstisnasi:r.kdvIstisnasi, makineTechizatTipi:r.makineTechizatTipi, finansalKiralamaMi:r.finansalKiralamaMi, finansalKiralamaAdet:r.finansalKiralamaAdet, finansalKiralamaSirket:r.finansalKiralamaSirket, gerceklesenAdet:r.gerceklesenAdet, gerceklesenTutar:r.gerceklesenTutar, iadeDevirSatisVarMi:r.iadeDevirSatisVarMi, iadeDevirSatisAdet:r.iadeDevirSatisAdet, iadeDevirSatisTutar:r.iadeDevirSatisTutar, silinmeTarihi:r.silinmeTarihi, etuysSecili: !!r.etuysSecili, talep: cleanDateFields(r.talep), karar: cleanDateFields(r.karar) })),
          ithal: ithalRows.map(r=>({ siraNo:r.siraNo, makineId:r.makineId, rowId:r.rowId, gtipKodu:r.gtipKodu, gtipAciklamasi:r.gtipAciklama, adiVeOzelligi:r.adi, miktar:r.miktar, birim:r.birim, birimAciklamasi:r.birimAciklamasi, birimFiyatiFob:r.birimFiyatiFob, gumrukDovizKodu:r.doviz, toplamTutarFobUsd:r.toplamUsd, toplamTutarFobTl:r.toplamTl, kurManuel:r.kurManuel, kurManuelDeger:r.kurManuelDeger, usdManuel: !!r.usdManuel, kullanilmisMakine:r.kullanilmisKod, kullanilmisMakineAciklama:r.kullanilmisAciklama, ckdSkdMi:r.ckdSkd, aracMi:r.aracMi, makineTechizatTipi:r.makineTechizatTipi, kdvMuafiyeti:r.kdvMuafiyeti, gumrukVergisiMuafiyeti:r.gumrukVergisiMuafiyeti, finansalKiralamaMi:r.finansalKiralamaMi, finansalKiralamaAdet:r.finansalKiralamaAdet, finansalKiralamaSirket:r.finansalKiralamaSirket, gerceklesenAdet:r.gerceklesenAdet, gerceklesenTutar:r.gerceklesenTutar, iadeDevirSatisVarMi:r.iadeDevirSatisVarMi, iadeDevirSatisAdet:r.iadeDevirSatisAdet, iadeDevirSatisTutar:r.iadeDevirSatisTutar, silinmeTarihi:r.silinmeTarihi, etuysSecili: !!r.etuysSecili, talep: cleanDateFields(r.talep), karar: cleanDateFields(r.karar) }))
        };
        if (sonlandir) {
          await yeniTesvikService.finalizeMakineRevizyon(belgeId, { aciklama: 'Finalize', ...payload });
          aktifRevizeIdRef.current = null;
          setIsReviseMode(false);
          setIsReviseStarted(false);
        } else {
          await yeniTesvikService.saveMakineListeleri(belgeId, payload);
        }
        setHasUnsavedChanges(false);
        setLastSaved(new Date());
        openToast('success', sonlandir ? 'Revize tamamlandı' : 'Makine listesi kaydedildi');
      } catch (error) {
        openToast('error', `Makine listesi kaydedilemedi: ${error?.response?.data?.message || error.message}`);
      } finally {
        revizeFinalizingRef.current = false;
        setRevizeMesgul(false);
      }
    };
    kaydet();
  }, [bitirilecekBelgeId, seciliBelgeId, yerliRows, ithalRows, cleanDateFields, openToast]);

  // Toplu tarih/durum diyaloğunun "Uygula" düğmesi
  const topluUygula = async () => {
    const tarih = topluTarih ? new Date(topluTarih) : undefined;
    setTopluOpen(false);
    if (topluIslem === 'talep') await handleBulkTalep(tarih);
    else await handleBulkKarar(topluIslem, topluIslem === 'kismi_onay' ? topluAdet : undefined, tarih);
  };

  // Hücre stilleri artık hafif bileşenlerde (components/Tesvik/HafifHucreler)

  const YerliGrid = () => {
    const cols = [
      // Sıra no 40px'e sıkıştırılmış bir input'tu, rakam okunmuyordu (müşteri şikayeti).
      // Revize modunda düzenlenebilir input; dışında düz, okunur metin.
      { field: 'siraNo', headerName: 'Sıra', description: 'Sıra No', width: 62,
        renderCell: (p) => (
          // Sıra no okunur kalsın (müşteri şikayeti); revizede düzenlenir, alandan çıkınca kaydedilir
          <GirdiHucresi deger={p.row.siraNo || ''} duzenlenebilir={isReviseMode} tip="number" hizala="center" vurgula yaziBoyutu="0.78rem"
            onKaydet={(v) => updateRowSiraNo('yerli', p.row.id, v)} />
        ) },
      { field: 'makineId', headerName: 'M.ID', description: 'Makine ID', width: 80, 
        renderCell: (p) => (
          <div title={p.row.makineId ? `Makine ID: ${p.row.makineId}` : 'Bakanlık Makine ID girilmemiş'} style={{ width: '100%', position: 'relative' }}>
            <GirdiHucresi deger={p.row.makineId || ''} duzenlenebilir={isReviseMode} placeholder="ID gir" hizala="center" vurgula={!!p.row.makineId}
              onKaydet={(v) => updateYerli(p.row.id, { makineId: v })} />
            {!p.row.makineId && isReviseStarted && (
              <span style={{ position: 'absolute', right: 3, top: '50%', transform: 'translateY(-50%)', width: 6, height: 6, borderRadius: '50%', background: '#f59e0b' }} />
            )}
          </div>
        ) },
      { field: 'gtipKodu', headerName: 'GTIP', width: 140, renderCell: (p) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <GtipKodInput
              value={p.row.gtipKodu}
              rowId={p.row.id}
              disabled={!isReviseStarted}
              onCommit={(rowId, kod, aciklama) => {
                if (!isReviseMode) return;
                const patch = { gtipKodu: kod };
                if (aciklama) {
                  patch.gtipAciklama = aciklama;
                  if (!p.row.adi) patch.adi = aciklama;
                }
                updateYerli(rowId, patch);
              }}
            />
          </div>
          <HafifDugme baslik="Favori GTIP" onClick={(e)=> openFavMenu(e, 'gtip', p.row.id)}><StarBorderIcon sx={{ fontSize: 12 }}/></HafifDugme>
        </div>
      ) },
      { field: 'gtipAciklama', headerName: 'GTIP Açıklama', width: 150, editable: true, renderCell: (p) => <MetinHucresi deger={p.value} /> },
      { field: 'adi', headerName: 'Adı', flex: 1, minWidth: 180, editable: isReviseMode, renderCell: (p) => <MetinHucresi deger={p.value} /> },
      { field: 'kdvIstisnasi', headerName: 'KDV', description: 'KDV İstisnası', width: 65, renderCell: (p) => (
        <SecimHucresi deger={p.row.kdvIstisnasi} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateYerli(p.row.id, { kdvIstisnasi: v })} />
      ) },
      { field: 'miktar', headerName: 'Adet', description: 'Miktar', width: 55, editable: isReviseMode, type: 'number', align:'right', headerAlign:'right',
        renderEditCell: (p) => <MakineSayisalHucre {...p} liste="yerli" onTaslak={hucreTaslagiDegisti} /> },
      { field: 'birim', headerName: 'Birim', width: 160, renderCell: (p) => (
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%', minWidth: 0 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <BirimHucresi tip="unit" kod={p.row.birim} aciklama={p.row.birimAciklamasi} duzenlenebilir={isReviseMode}
                onSec={(kod, aciklama) => updateYerli(p.row.id, { birim: kod, birimAciklamasi: aciklama })} />
            </div>
            <HafifDugme baslik="Favori birim" onClick={(e)=> openFavMenu(e, 'unit', p.row.id)}><StarBorderIcon sx={{ fontSize: 12 }}/></HafifDugme>
          </div>
        ) },
      { field: 'birimFiyatiTl', headerName: 'B.Fiyat', description: 'Birim Fiyatı (TL)', width: 80, editable: isReviseMode, type: 'number', align:'right', headerAlign:'right',
        renderEditCell: (p) => <MakineSayisalHucre {...p} liste="yerli" onTaslak={hucreTaslagiDegisti} /> },
      { field: 'makineTechizatTipi', headerName: 'Tip', description: 'Makine / Teçhizat Tipi', width: 85, renderCell: (p) => (
        <SecimHucresi deger={p.row.makineTechizatTipi} secenekler={IZGARA_SECENEK_4} duzenlenebilir={isReviseMode} onDegis={(v) => updateYerli(p.row.id, { makineTechizatTipi: v })} />
      ) },
      { field: 'finansalKiralamaMi', headerName: 'FK', description: 'Finansal Kiralama mı?', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.finansalKiralamaMi} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateYerli(p.row.id, { finansalKiralamaMi: v })} />
      ) },
      { field: 'finansalKiralamaAdet', headerName: 'FK#', description: 'Finansal Kiralama Adedi', width: 50, editable: isReviseMode, type: 'number' },
      { field: 'finansalKiralamaSirket', headerName: 'FK Şrk', description: 'Finansal Kiralama Şirketi', width: 80, editable: isReviseMode },
      { field: 'gerceklesenAdet', headerName: 'G.Adet', description: 'Gerçekleşen Adet', width: 55, editable: isReviseMode, type: 'number' },
      { field: 'gerceklesenTutar', headerName: 'G.Tutar', description: 'Gerçekleşen Tutar', width: 70, editable: isReviseMode, type: 'number' },
      { field: 'iadeDevirSatisVarMi', headerName: 'DVR', description: 'İade / Devir / Satış Var mı?', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.iadeDevirSatisVarMi} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateYerli(p.row.id, { iadeDevirSatisVarMi: v })} />
      ) },
      { field: 'iadeDevirSatisAdet', headerName: 'DVR#', description: 'İade / Devir / Satış Adedi', width: 55, editable: isReviseMode, type: 'number' },
      { field: 'iadeDevirSatisTutar', headerName: 'DVR₺', description: 'İade / Devir / Satış Tutarı', width: 70, editable: isReviseMode, type: 'number' },
      { field: 'toplamTl', headerName: 'Toplam', description: 'Toplam Tutar (TL)', width: 90, editable: isReviseMode, align:'right', headerAlign:'right',
        renderEditCell: (p) => <MakineSayisalHucre {...p} liste="yerli" onTaslak={hucreTaslagiDegisti} />,
        renderCell: (p) => (gorunenYerliMap.get(p.id)?.toplamTl ?? p.value)?.toLocaleString('tr-TR') },
      { field: 'dosya', headerName: '📎', description: 'Ekli Dosyalar', width: 70, sortable: false, renderCell: (p)=> (
        <div onDragOver={(e)=>{e.preventDefault();}} onDrop={async(e)=>{ if(!isReviseMode) return; e.preventDefault(); const files = Array.from(e.dataTransfer.files||[]); if(files.length===0) return; const form = new FormData(); files.forEach(f=> form.append('files', f)); form.append('path', `makine-yonetimi/${selectedTesvik?._id || 'global'}/${tab}/${p.row.id}`); setHucreYukleme(p.row.id); try { await uploadPost('/files/upload', form, { onProgress: ({ pct }) => { if (typeof pct === 'number') setHucreYuklemePct(pct); } }); updateYerli(p.row.id, { dosyalar: [...(p.row.dosyalar||[]), ...files.map(f=>({ name:f.name })) ] }); openToast('success', `${files.length} dosya yüklendi`); } catch (hata) { openToast('error', hata?.kullaniciMesaji || hata?.response?.data?.message || 'Dosya yüklenemedi'); } finally { setHucreYukleme(null); setHucreYuklemePct(0); } }}>
          <HafifMetinDugme disabled={hucreYukleme === p.row.id} onClick={()=> isReviseMode ? openUpload(p.row.id) : openFilesDialog(`makine-yonetimi/${selectedTesvik?._id || 'global'}/${tab}/${p.row.id}`)}>{hucreYukleme === p.row.id ? `%${hucreYuklemePct}` : (Array.isArray(p.row.dosyalar) && p.row.dosyalar.length>0 ? p.row.dosyalar.length : '+')}</HafifMetinDugme>
          {hucreYukleme === p.row.id && (<LinearProgress variant={hucreYuklemePct > 0 && hucreYuklemePct < 100 ? 'determinate' : 'indeterminate'} value={hucreYuklemePct} sx={{ height: 3, mt: 0.25 }} />)}
        </div>
      )},
      { field: 'etuysSecili', headerName: '✓', description: 'ETUYS listesine dahil', width: 35, sortable:false, renderCell:(p)=> (
        <input type="checkbox" checked={!!p.row.etuysSecili} disabled={!isReviseMode} onChange={(e)=> updateYerli(p.row.id, { etuysSecili: e.target.checked })} style={{ width: 14, height: 14 }} />
      ) },
      { field: 'copy', headerName: '', width: 30, sortable: false, renderCell: (p)=> (
        <HafifDugme baslik="Satırı çoğalt" disabled={!isReviseMode} onClick={()=> isReviseMode && setYerliRows(rows => duplicateRow(rows, p.row.id))}><CopyIcon sx={{ fontSize: 12 }}/></HafifDugme>
      ) },
      { field: 'talep', headerName: 'Talep', description: 'Talep Durumu', width: 85, sortable: false, renderCell: (p)=>(
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {p.row.talep?.durum && (
            <Rozet metin={p.row.talep.istenenAdet||0} baslik={`Talep: ${p.row.talep.istenenAdet||0} adet - ${p.row.talep?.talepTarihi ? new Date(p.row.talep.talepTarihi).toLocaleDateString('tr-TR') : ''}`} />
          )}
          <HafifDugme baslik="Gönder" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('yerli', p.row);
              if (!rid) return;
              const talep = { durum:'bakanliga_gonderildi', istenenAdet: Number(p.row.miktar)||0, talepTarihi: p.row?.talep?.talepTarihi || new Date() };
              await yeniTesvikService.setMakineTalep(selectedTesvik._id, { liste:'yerli', rowId: rid, talep });
              updateYerli(p.row.id, { rowId: rid, talep });
              setActivityLog(log=> [{ type:'talep', list:'yerli', row:p.row, payload:talep, date:new Date() }, ...log].slice(0,200));
            }}><SendIcon sx={{ fontSize: 12 }}/></HafifDugme>
        </div>
      ) },
      { field: 'karar', headerName: 'Karar', description: 'Karar Durumu', width: 90, sortable: false, renderCell: (p)=>{
        // Karar durumu: 1=Onay (Yeşil), 2=Kısmi (Sarı), 3=Red (Kırmızı)
        const kararKodu = p.row.karar?.kararDurumu === 'onay' ? 1 : p.row.karar?.kararDurumu === 'kismi_onay' ? 2 : p.row.karar?.kararDurumu === 'red' ? 3 : null;
        const kararRenk = kararKodu === 1 ? { bg: '#dcfce7', color: '#15803d', border: '#22c55e' } : kararKodu === 2 ? { bg: '#fef9c3', color: '#a16207', border: '#eab308' } : kararKodu === 3 ? { bg: '#fee2e2', color: '#dc2626', border: '#ef4444' } : null;
        const kararAdi = kararKodu === 1 ? 'ONAY' : kararKodu === 2 ? 'KISMİ' : kararKodu === 3 ? 'RED' : '';
        return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {kararKodu && (
            <Rozet metin={kararKodu} baslik={`${kararAdi} - Onaylanan: ${p.row.karar.onaylananAdet||0} adet`} zemin={kararRenk.bg} yazi={kararRenk.color} cerceve={kararRenk.border} />
          )}
          <HafifDugme baslik="Onayla (1)" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('yerli', p.row);
              if (!rid) return;
              const karar = { kararDurumu:'onay', onaylananAdet:Number(p.row.miktar)||0, kararTarihi: new Date() };
              await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'yerli', rowId: rid, karar });
              updateYerli(p.row.id, { rowId: rid, karar });
            }}><CheckIcon sx={{ fontSize: 12, color: '#10b981' }}/></HafifDugme>
          <HafifDugme baslik="Kısmi (2)" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('yerli', p.row);
              if (!rid) return;
              const karar = { kararDurumu:'kismi_onay', onaylananAdet: Math.floor((Number(p.row.miktar)||0)/2), kararTarihi: new Date() };
              await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'yerli', rowId: rid, karar });
              updateYerli(p.row.id, { rowId: rid, karar });
            }}><PercentIcon sx={{ fontSize: 12, color: '#f59e0b' }}/></HafifDugme>
          <HafifDugme baslik="Red (3)" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('yerli', p.row);
              if (!rid) return;
              const karar = { kararDurumu:'red', onaylananAdet:0, kararTarihi: new Date() };
              await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'yerli', rowId: rid, karar });
              updateYerli(p.row.id, { rowId: rid, karar });
            }}><ClearIcon sx={{ fontSize: 12, color: '#ef4444' }}/></HafifDugme>
        </div>
      )} },
      { field: 'talepTarihi', headerName: 'T.Tarih', description: 'Talep Tarihi', width: 112, sortable: false, renderCell: (p)=> (
        <IzgaraTarihHucresi
          deger={p.row.talep?.talepTarihi}
          disabled={!selectedTesvik}
          onKaydet={async (yeni) => {
                const rid = await ensureRowId('yerli', p.row);
                if (!rid) return;
                // Madde 9: "talep göndermeden tarihi girebilelim". Tarih girmek zaten
                // talebin yapıldığını kaydetmek demek; durum boşsa onu da yazıyoruz ki
                // satır "tarihi var ama durumu yok" gibi tutarsız görünmesin.
                const talep = { ...(p.row.talep||{}), talepTarihi: yeni ? new Date(yeni) : null };
                if (yeni && !talep.durum) {
                  talep.durum = 'bakanliga_gonderildi';
                  if (!talep.istenenAdet) talep.istenenAdet = Number(p.row.miktar) || 0;
                }
                await yeniTesvikService.setMakineTalep(selectedTesvik._id, { liste:'yerli', rowId: rid, talep });
                updateYerli(p.row.id, { rowId: rid, talep });          }}
        />
      ) },
      { field: 'kararTarihi', headerName: 'Sonuç Tarihi', description: 'Sonuç Tarihi', width: 112, sortable: false, renderCell: (p)=> (
        <IzgaraTarihHucresi
          deger={p.row.karar?.kararTarihi}
          disabled={!selectedTesvik}
          onKaydet={async (yeni) => {
                const rid = await ensureRowId('yerli', p.row);
                if (!rid) return;
                // Madde 9: "karar tarihi girince onaylandıya alsın direkt."
                // Yalnız karar HENÜZ VERİLMEMİŞSE onaya çekiyoruz; kısmi onay/red daha önce
                // elle seçilmişse tarih düzeltmek o kararı ezmemeli.
                const karar = { ...(p.row.karar||{}), kararTarihi: yeni ? new Date(yeni) : null };
                if (yeni && (!karar.kararDurumu || karar.kararDurumu === 'beklemede')) {
                  karar.kararDurumu = 'onay';
                  if (!karar.onaylananAdet) karar.onaylananAdet = Number(p.row.miktar) || 0;
                }
                await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'yerli', rowId: rid, karar });
                updateYerli(p.row.id, { rowId: rid, karar });          }}
        />
      ) },
      { field: 'silinmeTarihi', headerName: 'S.Tarih', description: 'Silinme Tarihi', width: 90, sortable: false, renderCell: (p) => (
        // Hücre içinde bileşen TANIMLANMAZ (her çizimde söküp kuruluyordu) — ortak tarih hücresi
        <IzgaraTarihHucresi
          deger={p.row.silinmeTarihi}
          disabled={!isReviseMode}
          onKaydet={(yeni) => { if (!isReviseMode) return; updateYerli(p.row.id, { silinmeTarihi: yeni ? new Date(yeni) : null }); }}
        />
      ) },
      { field: 'actions', headerName: '', width: 32, renderCell: (p)=>(
        <HafifDugme baslik="Satırı sil" renk="#ef4444" onClick={()=>delRow(p.row.id)}><DeleteIcon sx={{ fontSize: 14 }}/></HafifDugme>
      ) }
    ];
    return (
      <Box ref={yerliGridRef} sx={{ height: '100%', width: '100%' }}>
      <UstKaydirmaCubugu>
        <DataGrid 
        apiRef={gridApiRef}
        onCellModesModelChange={hucreModlariDegisti}
        rows={filteredYerliRows} 
        columns={cols} 
        getRowId={(row) => row.id}
        initialState={{ pagination: { paginationModel: { pageSize: sayfaBoyutu } } }}
        pageSizeOptions={[10, 25, 50, 100, 200, 500]}
        onPaginationModelChange={sayfaBoyutuKaydet}
        disableRowSelectionOnClick 
        onRowDoubleClick={(p) => surecAc(p.row, 'local')}
        rowHeight={28} 
        columnHeaderHeight={28}
        checkboxSelection
        rowSelectionModel={selectionModel}
        onRowSelectionModelChange={(m)=> setSelectionModel(m)}
        processRowUpdate={processYerliRowUpdate}
        onCellContextMenu={(params, event)=>{ event.preventDefault(); setContextAnchor(event.currentTarget); setContextRow({ ...params.row, id: params.id }); }}
        density="compact"
        columnVisibilityModel={columnVisibilityModel}
        onColumnVisibilityModelChange={(m)=> setColumnVisibilityModel(m)}
        getCellClassName={(params)=>{
          if (params.field === 'miktar' && numberOrZero(params.value) <= 0) return 'error-cell';
          if (params.field === 'birim' && !params.row.birim) return 'error-cell';
          return '';
        }}
        sx={{
          height: '100%',
          width: '100%',
          border: 'none',
          fontSize: '0.7rem',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          '& .error-cell': { 
            backgroundColor: '#fef2f2',
            borderLeft: '3px solid #ef4444'
          },
          '& .MuiDataGrid-columnHeaders': { 
            backgroundColor: '#f8f9fa',
            borderBottom: '1px solid #e8eaed',
            minHeight: '28px !important',
            maxHeight: '28px !important'
          },
          '& .MuiDataGrid-columnHeader': { 
            py: 0,
            '&:hover': { backgroundColor: '#e2e8f0' }
          },
          '& .MuiDataGrid-columnHeaderTitle': { fontWeight: 600, fontSize: '0.68rem', color: '#5f6368' },
          '& .MuiDataGrid-cell': { 
            py: 0.5, 
            borderBottom: '1px solid #f1f5f9',
            fontSize: '0.72rem',
            color: '#1e293b',
            '&:focus': {
              outline: '2px solid #3b82f6',
              outlineOffset: -2
            }
          },
          '& .MuiDataGrid-row': { 
            minHeight: '28px !important',
            maxHeight: '28px !important',
            '&:hover': { backgroundColor: '#f8f9fa' },
            '&.Mui-selected': { backgroundColor: '#e8f0fe !important' }
          },
          '& .MuiDataGrid-footerContainer': {
            minHeight: 32,
            borderTop: '1px solid #e8eaed',
            '& .MuiTablePagination-root': { fontSize: '0.7rem' },
            '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows': { 
              fontSize: '0.7rem',
              color: '#64748b'
            }
          },
          '& .MuiCheckbox-root': { p: 0.25 },
          '& .MuiDataGrid-cellCheckbox': { minWidth: 32, maxWidth: 32 },
          '& .MuiDataGrid-virtualScroller': {
            '&::-webkit-scrollbar': { width: 8, height: 8 },
            '&::-webkit-scrollbar-track': { background: '#f1f5f9' },
            '&::-webkit-scrollbar-thumb': { background: '#cbd5e1', '&:hover': { background: '#94a3b8' } }
          }
        }}
        />
      </UstKaydirmaCubugu>
      </Box>
    );
  };

  const IthalGrid = () => {
    const cols = [
      // Birim Açıklaması kolonu kaldırıldı (müşteri istemiyor)
      // Sıra no 40px'e sıkıştırılmış bir input'tu, rakam okunmuyordu (müşteri şikayeti).
      // Revize modunda düzenlenebilir input; dışında düz, okunur metin.
      { field: 'siraNo', headerName: 'Sıra', description: 'Sıra No', width: 62,
        renderCell: (p) => (
          // Sıra no okunur kalsın (müşteri şikayeti); revizede düzenlenir, alandan çıkınca kaydedilir
          <GirdiHucresi deger={p.row.siraNo || ''} duzenlenebilir={isReviseMode} tip="number" hizala="center" vurgula yaziBoyutu="0.78rem"
            onKaydet={(v) => updateRowSiraNo('ithal', p.row.id, v)} />
        ) },
      { field: 'makineId', headerName: 'M.ID', description: 'Makine ID', width: 80, 
        renderCell: (p) => (
          <div title={p.row.makineId ? `Makine ID: ${p.row.makineId}` : 'Bakanlık Makine ID girilmemiş'} style={{ width: '100%', position: 'relative' }}>
            <GirdiHucresi deger={p.row.makineId || ''} duzenlenebilir={isReviseMode} placeholder="ID gir" hizala="center" vurgula={!!p.row.makineId}
              onKaydet={(v) => updateIthal(p.row.id, { makineId: v })} />
            {!p.row.makineId && isReviseStarted && (
              <span style={{ position: 'absolute', right: 3, top: '50%', transform: 'translateY(-50%)', width: 6, height: 6, borderRadius: '50%', background: '#f59e0b' }} />
            )}
          </div>
        ) },
      { field: 'gtipKodu', headerName: 'GTIP', width: 140, renderCell: (p) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <GtipKodInput
              value={p.row.gtipKodu}
              rowId={p.row.id}
              disabled={!isReviseStarted}
              onCommit={(rowId, kod, aciklama) => {
                if (!isReviseMode) return;
                const patch = { gtipKodu: kod };
                if (aciklama) {
                  patch.gtipAciklama = aciklama;
                  if (!p.row.adi) patch.adi = aciklama;
                }
                updateIthal(rowId, patch);
              }}
            />
          </div>
          <HafifDugme baslik="Favori GTIP" onClick={(e)=> openFavMenu(e, 'gtip', p.row.id)}><StarBorderIcon sx={{ fontSize: 12 }}/></HafifDugme>
        </div>
      ) },
      { field: 'gtipAciklama', headerName: 'GTIP Açıklama', width: 150, editable: true, renderCell: (p) => <MetinHucresi deger={p.value} /> },
      { field: 'adi', headerName: 'Adı', flex: 1, minWidth: 160, editable: isReviseMode, renderCell: (p) => <MetinHucresi deger={p.value} /> },
      { field: 'miktar', headerName: 'Adet', description: 'Miktar', width: 55, editable: isReviseMode, type: 'number', align:'right', headerAlign:'right',
        renderEditCell: (p) => <MakineSayisalHucre {...p} liste="ithal" onTaslak={hucreTaslagiDegisti} /> },
      { field: 'birim', headerName: 'Birim', width: 140, renderCell: (p) => (
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%', minWidth: 0 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <BirimHucresi tip="unit" kod={p.row.birim} aciklama={p.row.birimAciklamasi} duzenlenebilir={isReviseMode}
                onSec={(kod, aciklama) => updateIthal(p.row.id, { birim: kod, birimAciklamasi: aciklama })} />
            </div>
            <HafifDugme baslik="Favori birim" onClick={(e)=> openFavMenu(e, 'unit', p.row.id)}><StarBorderIcon sx={{ fontSize: 12 }}/></HafifDugme>
          </div>
        ) },
      { field: 'birimFiyatiFob', headerName: 'FOB', description: 'Birim Fiyatı (FOB)', width: 75, editable: isReviseMode, type: 'number', align:'right', headerAlign:'right',
        renderEditCell: (p) => <MakineSayisalHucre {...p} liste="ithal" onTaslak={hucreTaslagiDegisti} /> },
      { field: 'doviz', headerName: 'Döviz', description: 'Döviz Cinsi / Kur', width: 140, renderCell: (p)=>(
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%', minWidth: 0 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <BirimHucresi tip="currency" kod={p.row.doviz} duzenlenebilir={isReviseMode} onSec={(kod)=> updateIthal(p.row.id,{ doviz: kod })} />
          </div>
          {p.row.doviz && p.row.doviz !== 'TRY' && p.row.kurManuel && p.row.kurManuelDeger > 0 && (
            <Rozet metin={`${p.row.kurManuelDeger}`} baslik={`Manuel Kur: ${p.row.kurManuelDeger}`} zemin="#d1fae5" yazi="#065f46" cerceve="#d1fae5" />
          )}
          {p.row.doviz && p.row.doviz !== 'TRY' && (
            <HafifDugme baslik={p.row.kurManuel ? 'Manuel Kur Düzenle' : 'Manuel Kur Gir'} onClick={() => { if (!isReviseMode) return; setManuelKurEditingRow(p.row); setManuelKurDialogOpen(true); }}>
              <CurrencyExchangeIcon sx={{ fontSize: 12, color: p.row.kurManuel ? '#10b981' : '#1a73e8' }} />
            </HafifDugme>
          )}
        </div>
      ) },
      // Revize modunda yazılabilir; elle girilince usdManuel açılır ve formül bir daha üzerine yazmaz.
      // Hücre, elle girildiğinde ipucuyla işaretlenir (eski belge ekranıyla aynı).
      { field: 'toplamUsd', headerName: '$', description: 'Toplam Tutar (FOB $) — döviz USD değilse pariteyle çevrilir; elle de girilebilir', width: 75,
        align:'right', headerAlign:'right', editable: isReviseMode, type:'string',
        renderEditCell: (p) => <MakineSayisalHucre {...p} liste="ithal" onTaslak={hucreTaslagiDegisti} />,
        // Döviz USD değilse $ pariteyle çevrilmiş tutardır (utils/ithalTutar); hesap state'te tutulur
        valueGetter: (p)=> numberOrZero(p.row.toplamUsd),
        renderCell: (p)=> {
          const metin = numberOrZero(gorunenIthalMap.get(p.id)?.toplamUsd ?? p.value).toLocaleString('tr-TR');
          if (!p.row.usdManuel) return metin;
          return (
            <span title="Elle girildi ya da E-TUYS dosyasından geldi — kur/parite hesabı bu satırda uygulanmıyor" style={{ fontWeight: 700, color: '#7c3aed' }}>{metin}</span>
          );
        }
      },
      { field: 'toplamTl', headerName: 'Toplam', description: 'Toplam Tutar (TL)', width: 90, editable: isReviseMode, type:'string', align:'right', headerAlign:'right',
        renderEditCell: (p) => <MakineSayisalHucre {...p} liste="ithal" onTaslak={hucreTaslagiDegisti} />,
        renderCell: (p) => {
          const formattedValue = numberOrZero(gorunenIthalMap.get(p.id)?.toplamTl ?? p.value).toLocaleString('tr-TR');
          return p.row.kurManuel ? (
            <span title={`Kur: ${p.row.kurManuelDeger}`} style={{ color: '#10b981' }}>{formattedValue}</span>
          ) : formattedValue;
        }
      },
      // Müşteri: "kullanılmış makinelere de seçiciye gerek yok, 3 seçenek arasında
      // seçim yapıyoruz sadece." Arama modali yerine düz liste. Değerler bakanlık
      // kodları (usedmachinecodes): 1=Komple, 2=HAYIR, 3=Münferit — açıklama da
      // birlikte yazılır ki dışa aktarımda etiket çözülebilsin.
      { field: 'kullanilmis', headerName: 'Kull.', description: 'Kullanılmış Makine Durumu', width: 100, renderCell: (p) => (
        <SecimHucresi deger={p.row.kullanilmisKod} secenekler={IZGARA_SECENEK_3} duzenlenebilir={isReviseMode} onDegis={(kod) => updateIthal(p.row.id, { kullanilmisKod: kod, kullanilmisAciklama: KULLANILMIS_KODLARI[kod] || '' })} />
      ) },
      { field: 'ckdSkd', headerName: 'CKD', description: 'CKD / SKD mi?', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.ckdSkd} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateIthal(p.row.id, { ckdSkd: v })} />
      ) },
      { field: 'aracMi', headerName: 'Araç', description: 'Araç mı?', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.aracMi} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateIthal(p.row.id, { aracMi: v })} />
      ) },
      { field: 'makineTechizatTipi', headerName: 'Tip', description: 'Makine / Teçhizat Tipi', width: 85, renderCell: (p) => (
        <SecimHucresi deger={p.row.makineTechizatTipi} secenekler={IZGARA_SECENEK_2} duzenlenebilir={isReviseMode} onDegis={(v) => updateIthal(p.row.id, { makineTechizatTipi: v })} />
      ) },
      { field: 'kdvMuafiyeti', headerName: 'KDV', description: 'KDV Muafiyeti', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.kdvMuafiyeti} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateIthal(p.row.id, { kdvMuafiyeti: v })} />
      ) },
      { field: 'gumrukVergisiMuafiyeti', headerName: 'G.V.', description: 'Gümrük Vergisi Muafiyeti', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.gumrukVergisiMuafiyeti} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateIthal(p.row.id, { gumrukVergisiMuafiyeti: v })} />
      ) },
      { field: 'finansalKiralamaMi', headerName: 'FK', description: 'Finansal Kiralama mı?', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.finansalKiralamaMi} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateIthal(p.row.id, { finansalKiralamaMi: v })} />
      ) },
      { field: 'finansalKiralamaAdet', headerName: 'FK#', description: 'Finansal Kiralama Adedi', width: 50, editable: isReviseMode, type: 'number' },
      { field: 'finansalKiralamaSirket', headerName: 'FK Şrk', description: 'Finansal Kiralama Şirketi', width: 80, editable: isReviseMode },
      { field: 'gerceklesenAdet', headerName: 'G.Adet', description: 'Gerçekleşen Adet', width: 55, editable: isReviseMode, type: 'number' },
      { field: 'gerceklesenTutar', headerName: 'G.Tutar', description: 'Gerçekleşen Tutar', width: 70, editable: isReviseMode, type: 'number' },
      { field: 'iadeDevirSatisVarMi', headerName: 'DVR', description: 'İade / Devir / Satış Var mı?', width: 55, renderCell: (p) => (
        <SecimHucresi deger={p.row.iadeDevirSatisVarMi} secenekler={IZGARA_SECENEK_1} duzenlenebilir={isReviseMode} onDegis={(v) => updateIthal(p.row.id, { iadeDevirSatisVarMi: v })} />
      ) },
      { field: 'iadeDevirSatisAdet', headerName: 'DVR#', description: 'İade / Devir / Satış Adedi', width: 55, editable: isReviseMode, type: 'number' },
      { field: 'iadeDevirSatisTutar', headerName: 'DVR₺', description: 'İade / Devir / Satış Tutarı', width: 70, editable: isReviseMode, type: 'number' },
      { field: 'dosya', headerName: '📎', description: 'Ekli Dosyalar', width: 70, sortable: false, renderCell: (p)=> (
        <div onDragOver={(e)=>{e.preventDefault();}} onDrop={async(e)=>{ if(!isReviseMode) return; e.preventDefault(); const files = Array.from(e.dataTransfer.files||[]); if(files.length===0) return; const form = new FormData(); files.forEach(f=> form.append('files', f)); form.append('path', `makine-yonetimi/${selectedTesvik?._id || 'global'}/${tab}/${p.row.id}`); setHucreYukleme(p.row.id); try { await uploadPost('/files/upload', form, { onProgress: ({ pct }) => { if (typeof pct === 'number') setHucreYuklemePct(pct); } }); updateIthal(p.row.id, { dosyalar: [...(p.row.dosyalar||[]), ...files.map(f=>({ name:f.name })) ] }); openToast('success', `${files.length} dosya yüklendi`); } catch (hata) { openToast('error', hata?.kullaniciMesaji || hata?.response?.data?.message || 'Dosya yüklenemedi'); } finally { setHucreYukleme(null); setHucreYuklemePct(0); } }}>
          <HafifMetinDugme disabled={hucreYukleme === p.row.id} onClick={()=> isReviseMode ? openUpload(p.row.id) : openFilesDialog(`makine-yonetimi/${selectedTesvik?._id || 'global'}/${tab}/${p.row.id}`)}>{hucreYukleme === p.row.id ? `%${hucreYuklemePct}` : (Array.isArray(p.row.dosyalar) && p.row.dosyalar.length>0 ? p.row.dosyalar.length : '+')}</HafifMetinDugme>
          {hucreYukleme === p.row.id && (<LinearProgress variant={hucreYuklemePct > 0 && hucreYuklemePct < 100 ? 'determinate' : 'indeterminate'} value={hucreYuklemePct} sx={{ height: 3, mt: 0.25 }} />)}
        </div>
      )},
      { field: 'etuysSecili', headerName: '✓', description: 'ETUYS listesine dahil', width: 35, sortable:false, renderCell:(p)=> (
        <input type="checkbox" checked={!!p.row.etuysSecili} disabled={!isReviseMode} onChange={(e)=> updateIthal(p.row.id, { etuysSecili: e.target.checked })} style={{ width: 14, height: 14 }} />
      ) },
      { field: 'copy', headerName: '', width: 28, sortable: false, renderCell: (p)=> (
        <HafifDugme baslik="Satırı çoğalt" disabled={!isReviseMode} onClick={()=> isReviseMode && setIthalRows(rows => duplicateRow(rows, p.row.id))}><CopyIcon sx={{ fontSize: 12 }}/></HafifDugme>
      ) },
      { field: 'talep', headerName: 'Talep', description: 'Talep Durumu', width: 85, sortable: false, renderCell: (p)=>(
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {p.row.talep?.durum && (
            <Rozet metin={p.row.talep.istenenAdet||0} baslik={`Talep: ${p.row.talep.istenenAdet||0} adet - ${p.row.talep?.talepTarihi ? new Date(p.row.talep.talepTarihi).toLocaleDateString('tr-TR') : ''}`} />
          )}
          <HafifDugme baslik="Gönder" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('ithal', p.row);
              if (!rid) return;
              const talep = { durum:'bakanliga_gonderildi', istenenAdet: Number(p.row.miktar)||0, talepTarihi: new Date() };
              await yeniTesvikService.setMakineTalep(selectedTesvik._id, { liste:'ithal', rowId: rid, talep });
              updateIthal(p.row.id, { rowId: rid, talep });
            }}><SendIcon sx={{ fontSize: 12 }}/></HafifDugme>
        </div>
      ) },
      { field: 'karar', headerName: 'Karar', description: 'Karar Durumu', width: 90, sortable: false, renderCell: (p)=>{
        // Karar durumu: 1=Onay (Yeşil), 2=Kısmi (Sarı), 3=Red (Kırmızı)
        const kararKodu = p.row.karar?.kararDurumu === 'onay' ? 1 : p.row.karar?.kararDurumu === 'kismi_onay' ? 2 : p.row.karar?.kararDurumu === 'red' ? 3 : null;
        const kararRenk = kararKodu === 1 ? { bg: '#dcfce7', color: '#15803d', border: '#22c55e' } : kararKodu === 2 ? { bg: '#fef9c3', color: '#a16207', border: '#eab308' } : kararKodu === 3 ? { bg: '#fee2e2', color: '#dc2626', border: '#ef4444' } : null;
        const kararAdi = kararKodu === 1 ? 'ONAY' : kararKodu === 2 ? 'KISMİ' : kararKodu === 3 ? 'RED' : '';
        return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {kararKodu && (
            <Rozet metin={kararKodu} baslik={`${kararAdi} - Onaylanan: ${p.row.karar.onaylananAdet||0} adet`} zemin={kararRenk.bg} yazi={kararRenk.color} cerceve={kararRenk.border} />
          )}
          <HafifDugme baslik="Onayla (1)" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('ithal', p.row);
              if (!rid) return;
              const karar = { kararDurumu:'onay', onaylananAdet:Number(p.row.miktar)||0, kararTarihi: new Date() };
              await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'ithal', rowId: rid, karar });
              updateIthal(p.row.id, { rowId: rid, karar });
            }}><CheckIcon sx={{ fontSize: 12, color: '#10b981' }}/></HafifDugme>
          <HafifDugme baslik="Kısmi (2)" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('ithal', p.row);
              if (!rid) return;
              const karar = { kararDurumu:'kismi_onay', onaylananAdet: Math.floor((Number(p.row.miktar)||0)/2), kararTarihi: new Date() };
              await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'ithal', rowId: rid, karar });
              updateIthal(p.row.id, { rowId: rid, karar });
            }}><PercentIcon sx={{ fontSize: 12, color: '#f59e0b' }}/></HafifDugme>
          <HafifDugme baslik="Red (3)" disabled={!selectedTesvik || !isReviseMode} onClick={async()=>{
              const rid = await ensureRowId('ithal', p.row);
              if (!rid) return;
              const karar = { kararDurumu:'red', onaylananAdet:0, kararTarihi: new Date() };
              await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'ithal', rowId: rid, karar });
              updateIthal(p.row.id, { rowId: rid, karar });
            }}><ClearIcon sx={{ fontSize: 12, color: '#ef4444' }}/></HafifDugme>
        </div>
      )} },
      { field: 'talepTarihi', headerName: 'T.Tarih', description: 'Talep Tarihi', width: 112, sortable: false, renderCell: (p)=> (
        <IzgaraTarihHucresi
          deger={p.row.talep?.talepTarihi}
          disabled={!selectedTesvik}
          onKaydet={async (yeni) => {
                const rid = await ensureRowId('ithal', p.row);
                if (!rid) return;
                // Madde 9: "talep göndermeden tarihi girebilelim". Tarih girmek zaten
                // talebin yapıldığını kaydetmek demek; durum boşsa onu da yazıyoruz ki
                // satır "tarihi var ama durumu yok" gibi tutarsız görünmesin.
                const talep = { ...(p.row.talep||{}), talepTarihi: yeni ? new Date(yeni) : null };
                if (yeni && !talep.durum) {
                  talep.durum = 'bakanliga_gonderildi';
                  if (!talep.istenenAdet) talep.istenenAdet = Number(p.row.miktar) || 0;
                }
                await yeniTesvikService.setMakineTalep(selectedTesvik._id, { liste:'ithal', rowId: rid, talep });
                updateIthal(p.row.id, { rowId: rid, talep });          }}
        />
      ) },
      { field: 'kararTarihi', headerName: 'Sonuç Tarihi', description: 'Sonuç Tarihi', width: 112, sortable: false, renderCell: (p)=> (
        <IzgaraTarihHucresi
          deger={p.row.karar?.kararTarihi}
          disabled={!selectedTesvik}
          onKaydet={async (yeni) => {
                const rid = await ensureRowId('ithal', p.row);
                if (!rid) return;
                // Madde 9: "karar tarihi girince onaylandıya alsın direkt."
                // Yalnız karar HENÜZ VERİLMEMİŞSE onaya çekiyoruz; kısmi onay/red daha önce
                // elle seçilmişse tarih düzeltmek o kararı ezmemeli.
                const karar = { ...(p.row.karar||{}), kararTarihi: yeni ? new Date(yeni) : null };
                if (yeni && (!karar.kararDurumu || karar.kararDurumu === 'beklemede')) {
                  karar.kararDurumu = 'onay';
                  if (!karar.onaylananAdet) karar.onaylananAdet = Number(p.row.miktar) || 0;
                }
                await yeniTesvikService.setMakineKarar(selectedTesvik._id, { liste:'ithal', rowId: rid, karar });
                updateIthal(p.row.id, { rowId: rid, karar });          }}
        />
      ) },
      { field: 'silinmeTarihi', headerName: 'S.Tarih', description: 'Silinme Tarihi', width: 90, sortable: false, renderCell: (p) => (
        // Hücre içinde bileşen TANIMLANMAZ (her çizimde söküp kuruluyordu) — ortak tarih hücresi
        <IzgaraTarihHucresi
          deger={p.row.silinmeTarihi}
          disabled={!isReviseMode}
          onKaydet={(yeni) => { if (!isReviseMode) return; updateIthal(p.row.id, { silinmeTarihi: yeni ? new Date(yeni) : null }); }}
        />
      ) },
      { field: 'actions', headerName: '', width: 32, renderCell: (p)=>(
        <HafifDugme baslik="Satırı sil" renk="#ef4444" onClick={()=>delRow(p.row.id)}><DeleteIcon sx={{ fontSize: 14 }}/></HafifDugme>
      ) }
    ];
    return (
      <Box ref={ithalGridRef} sx={{ height: '100%', width: '100%' }}>
      <UstKaydirmaCubugu>
        <DataGrid 
        apiRef={gridApiRef}
        onCellModesModelChange={hucreModlariDegisti}
        rows={filteredIthalRows} 
        columns={cols} 
        getRowId={(row) => row.id}
        initialState={{ pagination: { paginationModel: { pageSize: sayfaBoyutu } } }}
        pageSizeOptions={[10, 25, 50, 100, 200, 500]}
        onPaginationModelChange={sayfaBoyutuKaydet}
        disableRowSelectionOnClick 
        onRowDoubleClick={(p) => surecAc(p.row, 'import')}
        rowHeight={28} 
        columnHeaderHeight={28}
        checkboxSelection
        rowSelectionModel={selectionModel}
        onRowSelectionModelChange={(m)=> setSelectionModel(m)}
        processRowUpdate={processIthalRowUpdate}

        onCellContextMenu={(params, event)=>{ event.preventDefault(); setContextAnchor(event.currentTarget); setContextRow({ ...params.row, id: params.id }); }}
        density="compact"
        columnVisibilityModel={columnVisibilityModel}
        onColumnVisibilityModelChange={(m)=> setColumnVisibilityModel(m)}
        getCellClassName={(params)=>{
          if (params.field === 'miktar' && numberOrZero(params.value) <= 0) return 'error-cell';
          if (params.field === 'birim' && !params.row.birim) return 'error-cell';
          if (params.field === 'doviz' && !params.row.doviz) return 'error-cell';
          return '';
        }}
        sx={{
          height: '100%',
          width: '100%',
          border: 'none',
          fontSize: '0.7rem',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          '& .error-cell': { 
            backgroundColor: '#fef2f2',
            borderLeft: '3px solid #ef4444'
          },
          // Müşteri: "Yeni ve eski belgelerin makine listesi görünümü ve renkleri
          // aynı olsun - eski belge gibi yani". İthal listesi burada sarı başlıkla
          // ayrışıyordu; eski belge ekranında ikisi de aynı gri başlığı kullanıyor.
          '& .MuiDataGrid-columnHeaders': {
            backgroundColor: '#f8f9fa',
            borderBottom: '1px solid #e8eaed',
            minHeight: '28px !important',
            maxHeight: '28px !important'
          },
          '& .MuiDataGrid-columnHeader': { 
            py: 0,
            '&:hover': { backgroundColor: '#e2e8f0' }
          },
          '& .MuiDataGrid-columnHeaderTitle': { fontWeight: 600, fontSize: '0.68rem', color: '#5f6368' },
          '& .MuiDataGrid-cell': { 
            py: 0.5, 
            borderBottom: '1px solid #f1f5f9',
            fontSize: '0.72rem',
            color: '#1e293b',
            '&:focus': {
              outline: '2px solid #3b82f6',
              outlineOffset: -2
            }
          },
          '& .MuiDataGrid-row': { 
            minHeight: '28px !important',
            maxHeight: '28px !important',
            '&:hover': { backgroundColor: '#f8f9fa' },
            '&.Mui-selected': { backgroundColor: '#e8f0fe !important' }
          },
          '& .MuiDataGrid-footerContainer': {
            minHeight: 32,
            borderTop: '1px solid #e8eaed',
            '& .MuiTablePagination-root': { fontSize: '0.7rem' },
            '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows': { 
              fontSize: '0.7rem',
              color: '#64748b'
            }
          },
          '& .MuiCheckbox-root': { p: 0.25 },
          '& .MuiDataGrid-cellCheckbox': { minWidth: 32, maxWidth: 32 },
          '& .MuiDataGrid-virtualScroller': {
            '&::-webkit-scrollbar': { width: 8, height: 8 },
            '&::-webkit-scrollbar-track': { background: '#f1f5f9' },
            '&::-webkit-scrollbar-thumb': { background: '#cbd5e1', '&:hover': { background: '#94a3b8' } }
          }
        }}
        />
      </UstKaydirmaCubugu>
      </Box>
    );
  };

  // Hızlı grid'in hook'ları her çizimde aynı sırada çalışır. Parent içinde yeni
  // component tipi oluşturulmaz; canlı toplam değişirken odaktaki girdi korunur.
  const useQuickExcelGrid = () => {
    const rows = quickTab === 'yerli' ? yerliRows : ithalRows;
    const setRows = quickTab === 'yerli' ? setYerliRows : setIthalRows;
    const emptyRowFn = quickTab === 'yerli' ? emptyYerli : emptyIthal;
    const calcFn = quickTab === 'yerli' ? calcYerli : calcIthal;
    const updater = quickTab === 'yerli' ? updateYerli : updateIthal;
    
    // GTIP commit - GtipCell kendi arama state'ini yönetiyor, parent sadece commit alıyor
    const handleGtipCommit = useCallback((rowId, kod, aciklama) => {
      if (aciklama) {
        updater(rowId, { gtipKodu: kod, gtipAciklama: aciklama });
      } else {
        updater(rowId, { gtipKodu: kod });
      }
    }, [updater]);

    // Birim/Döviz seçenekleri (parent'tan geliyor - remount'ta sıfırlanmıyor)
    const birimOptions = useMemo(() => ['', ...birimListesi.map(b => b.kod)], [birimListesi]);
    const birimLabels = useMemo(() => {
      const labels = { '': '-' };
      birimListesi.forEach(b => { labels[b.kod] = b.aciklama || b.kod; });
      return labels;
    }, [birimListesi]);

    // Kullanılmış makine seçenekleri
    // Bakanlık kodları (usedmachinecodes): 1=Komple, 2=HAYIR, 3=Münferit.
    // Eskiden 'H'/'KM'/'KK' uyduruk kodları yazılıyordu; hiçbir tabloda karşılığı yok.
    const kullanilmisOptions = ['', '2', '1', '3'];
    const kullanilmisLabels = { '': '-', '2': 'Hayır', '1': 'K.Komple', '3': 'K.Münferit' };

    // Talep/Karar seçenekleri
    const talepDurumOptions = ['', 'taslak', 'bakanliga_gonderildi', 'revize_istendi'];
    const talepDurumLabels = { '': '-', 'taslak': 'Taslak', 'bakanliga_gonderildi': 'Gönderildi', 'revize_istendi': 'Revize' };
    const kararDurumOptions = ['', 'onay', 'kismi_onay', 'red'];
    const kararDurumLabels = { '': '-', 'onay': 'Onay', 'kismi_onay': 'K.Onay', 'red': 'Red' };

    // Sütun tanımları - Yerli (TÜM SÜTUNLAR)
    const yerliCols = [
      { key: 'siraNo', label: 'Sıra', w: 40, type: 'number' },
      { key: 'makineId', label: 'M.ID', w: 45 },
      { key: 'gtipKodu', label: 'GTIP', w: 70, type: 'gtip' },
      { key: 'gtipAciklama', label: 'GTIP Açk.', w: 90 },
      { key: 'adi', label: 'Adı', w: 130, flex: true },
      { key: 'kdvIstisnasi', label: 'KDV', w: 30, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'miktar', label: 'Adet', w: 35, type: 'number' },
      { key: 'birim', label: 'Birim', w: 50, options: birimOptions, optionLabels: birimLabels,
        // Standart mod birim + birimAciklamasi'nı BİRLİKTE yazar. Hızlı mod yalnız kodu
        // yazdığı için açıklama boş kalıyor, grid'de ham kod ("142") görünüyordu.
        onUpdate: (rowId, kod) => updater(rowId, { birim: kod, birimAciklamasi: kod ? (birimLabels[kod] || '') : '' }) },
      { key: 'birimFiyatiTl', label: 'B.Fiy', w: 55, type: 'number' },
      { key: 'makineTechizatTipi', label: 'Tip', w: 30, options: TIP_OPTIONS, optionLabels: TIP_LABELS },
      { key: 'finansalKiralamaMi', label: 'FK', w: 26, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'finansalKiralamaAdet', label: 'FK#', w: 30, type: 'number' },
      { key: 'finansalKiralamaSirket', label: 'FKŞrk', w: 50 },
      { key: 'gerceklesenAdet', label: 'G.Ad', w: 32, type: 'number' },
      { key: 'gerceklesenTutar', label: 'G.Tut', w: 45, type: 'number' },
      { key: 'iadeDevirSatisVarMi', label: 'DVR', w: 26, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'iadeDevirSatisAdet', label: 'DV#', w: 28, type: 'number' },
      { key: 'iadeDevirSatisTutar', label: 'DV₺', w: 45, type: 'number' },
      { key: 'toplamTl', label: 'Toplam', w: 65, type: 'number', computed: true },
      { key: 'dosyaSayisi', label: '📎', w: 26, type: 'display', render: (row) => (row.dosyalar?.length || 0) },
      { key: 'etuysSecili', label: '✓', w: 22, type: 'checkbox' },
      { key: 'talepDurum', label: 'Talep', w: 55, options: talepDurumOptions, optionLabels: talepDurumLabels, getValue: (row) => row.talep?.durum || '', onUpdate: (rowId, val) => updater(rowId, { talep: { ...(rows.find(r=>r.id===rowId)?.talep || {}), durum: val } }) },
      { key: 'talepTarihi', label: 'T.Tar', w: 65, type: 'date', getValue: (row) => row.talep?.talepTarihi, onUpdate: (rowId, val) => updater(rowId, { talep: { ...(rows.find(r=>r.id===rowId)?.talep || {}), talepTarihi: val } }) },
      { key: 'kararDurum', label: 'Karar', w: 50, options: kararDurumOptions, optionLabels: kararDurumLabels, getValue: (row) => row.karar?.kararDurumu || '', onUpdate: (rowId, val) => updater(rowId, { karar: { ...(rows.find(r=>r.id===rowId)?.karar || {}), kararDurumu: val } }) },
      { key: 'kararTarihi', label: 'Sonuç Tar.', w: 90, type: 'date', getValue: (row) => row.karar?.kararTarihi, onUpdate: (rowId, val) => updater(rowId, { karar: { ...(rows.find(r=>r.id===rowId)?.karar || {}), kararTarihi: val } }) },
      { key: 'silinmeTarihi', label: 'S.Tar', w: 65, type: 'date' },
    ];
    
    // Sütun tanımları - İthal (TÜM SÜTUNLAR)
    const ithalCols = [
      { key: 'siraNo', label: 'Sıra', w: 40, type: 'number' },
      { key: 'makineId', label: 'M.ID', w: 45 },
      { key: 'gtipKodu', label: 'GTIP', w: 70, type: 'gtip' },
      { key: 'gtipAciklama', label: 'GTIP Açk.', w: 90 },
      { key: 'adi', label: 'Adı', w: 110, flex: true },
      { key: 'miktar', label: 'Adet', w: 32, type: 'number' },
      { key: 'birim', label: 'Birim', w: 50, options: birimOptions, optionLabels: birimLabels,
        // Standart mod birim + birimAciklamasi'nı BİRLİKTE yazar. Hızlı mod yalnız kodu
        // yazdığı için açıklama boş kalıyor, grid'de ham kod ("142") görünüyordu.
        onUpdate: (rowId, kod) => updater(rowId, { birim: kod, birimAciklamasi: kod ? (birimLabels[kod] || '') : '' }) },
      { key: 'birimFiyatiFob', label: 'FOB', w: 50, type: 'number' },
      { key: 'doviz', label: 'Dvz', w: 50, options: useMemo(() => ['', ...dovizListesi.map(d => d.kod)], [dovizListesi]), optionLabels: useMemo(() => { const l = { '': '-' }; dovizListesi.forEach(d => { l[d.kod] = d.aciklama || d.kod; }); return l; }, [dovizListesi]) },
      { key: 'toplamUsd', label: '$', w: 55, type: 'number', computed: true },
      { key: 'toplamTl', label: '₺', w: 60, type: 'number' },
      { key: 'kullanilmisKod', label: 'Kullanılmış', w: 65, options: kullanilmisOptions, optionLabels: kullanilmisLabels },
      { key: 'ckdSkd', label: 'CKD', w: 26, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'aracMi', label: 'Arç', w: 26, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'makineTechizatTipi', label: 'Tip', w: 26, options: TIP_OPTIONS, optionLabels: TIP_LABELS },
      { key: 'kdvMuafiyeti', label: 'KDV', w: 26, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'gumrukVergisiMuafiyeti', label: 'GV', w: 26, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'finansalKiralamaMi', label: 'FK', w: 24, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'finansalKiralamaAdet', label: 'F#', w: 26, type: 'number' },
      { key: 'finansalKiralamaSirket', label: 'FŞrk', w: 45 },
      { key: 'gerceklesenAdet', label: 'G#', w: 26, type: 'number' },
      { key: 'gerceklesenTutar', label: 'G₺', w: 40, type: 'number' },
      { key: 'iadeDevirSatisVarMi', label: 'DV', w: 24, options: EH_OPTIONS, optionLabels: EH_LABELS },
      { key: 'iadeDevirSatisAdet', label: 'D#', w: 26, type: 'number' },
      { key: 'iadeDevirSatisTutar', label: 'D₺', w: 40, type: 'number' },
      { key: 'dosyaSayisi', label: '📎', w: 24, type: 'display', render: (row) => (row.dosyalar?.length || 0) },
      { key: 'etuysSecili', label: '✓', w: 20, type: 'checkbox' },
      { key: 'talepDurum', label: 'Talep', w: 55, options: talepDurumOptions, optionLabels: talepDurumLabels, getValue: (row) => row.talep?.durum || '', onUpdate: (rowId, val) => updater(rowId, { talep: { ...(rows.find(r=>r.id===rowId)?.talep || {}), durum: val } }) },
      { key: 'talepTarihi', label: 'T.Tar', w: 60, type: 'date', getValue: (row) => row.talep?.talepTarihi, onUpdate: (rowId, val) => updater(rowId, { talep: { ...(rows.find(r=>r.id===rowId)?.talep || {}), talepTarihi: val } }) },
      { key: 'kararDurum', label: 'Karar', w: 50, options: kararDurumOptions, optionLabels: kararDurumLabels, getValue: (row) => row.karar?.kararDurumu || '', onUpdate: (rowId, val) => updater(rowId, { karar: { ...(rows.find(r=>r.id===rowId)?.karar || {}), kararDurumu: val } }) },
      { key: 'kararTarihi', label: 'Sonuç Tar.', w: 90, type: 'date', getValue: (row) => row.karar?.kararTarihi, onUpdate: (rowId, val) => updater(rowId, { karar: { ...(rows.find(r=>r.id===rowId)?.karar || {}), kararTarihi: val } }) },
      { key: 'silinmeTarihi', label: 'S.Tar', w: 60, type: 'date' },
    ];
    
    const cols = quickTab === 'yerli' ? yerliCols : ithalCols;
    const gridRef = useRef(null);
    
    // 🔧 FIX: Scroll pozisyonunu koru - quickScrollRef PARENT'ta tutuluyor (remount'ta sıfırlanmaz)
    useEffect(() => {
      const el = gridRef.current;
      if (el && (quickScrollRef.current.top > 0 || quickScrollRef.current.left > 0)) {
        requestAnimationFrame(() => {
          el.scrollTop = quickScrollRef.current.top;
          el.scrollLeft = quickScrollRef.current.left;
        });
      }
    });
    
    const handleScroll = useCallback((e) => {
      quickScrollRef.current = { top: e.target.scrollTop, left: e.target.scrollLeft };
    }, []);
    
    // Satır ekleme
    const addRows = (count) => {
      if (!isReviseStarted) { openToast('warning', 'Önce Revize başlatın'); return; }
      const newRows = Array.from({ length: count }, (_, i) => {
        const row = emptyRowFn();
        row.siraNo = rows.length + i + 1;
        return row;
      });
      setRows(prev => [...prev, ...newRows]);
    };
    
    // Hücre güncelleme
    const updateCell = useCallback((rowId, field, value) => {
      if (!isReviseStarted) return;
      const col = cols.find(c => c.key === field);
      let finalValue = value;
      if (col?.type === 'number') {
        finalValue = parseTrCurrency(value);
      }
      // E/H -> EVET/HAYIR, A/Y -> Ana Makine/Yardımcı Makine
      if (col?.options) {
        if (value === 'E') finalValue = 'EVET';
        else if (value === 'H') finalValue = 'HAYIR';
        else if (value === 'A') finalValue = 'Ana Makine';
        else if (value === 'Y') finalValue = 'Yardımcı Makine';
      }
      const satir = rows.find((r) => r.id === rowId);
      if (col?.type === 'number' && satir) {
        const yeni = { ...satir, [field]: finalValue };
        if (quickTab === 'yerli') processYerliRowUpdate(yeni, satir);
        else processIthalRowUpdate(yeni, satir);
      } else updater(rowId, { [field]: finalValue });
    }, [cols, updater, isReviseStarted]);
    
    // Aynı satırın yapıştırılan hücreleri tek işlemde kaydedilir.
    const handlePaste = useCallback((e) => {
      if (!isReviseStarted) return;
      const text = e.clipboardData?.getData('text/plain');
      if (!text) return;
      const lines = text.split(/\r?\n/).filter((line) => line.trim());
      if (!lines.length) return;
      e.preventDefault();
      const { rowIdx, colIdx } = lastFocusedCellRef.current;
      const yeniSatirlar = [];
      const guncellemeler = lines.map((line, indeks) => {
        const onceki = rows[rowIdx + indeks] || emptyRowFn();
        const yeni = yapistirilanMakineSatiri(onceki, line.split('\t'), cols, colIdx, parseTrCurrency);
        if (rowIdx + indeks >= rows.length) {
          yeni.siraNo = yeni.siraNo || rows.length + yeniSatirlar.length + 1;
          yeniSatirlar.push(quickTab === 'yerli' ? calcFn(yeni) : onceki);
        }
        return { onceki, yeni };
      });
      if (yeniSatirlar.length) setRows((onceki) => [...onceki, ...yeniSatirlar]);
      guncellemeler.forEach(({ onceki, yeni }) => {
        if (quickTab === 'yerli') processYerliRowUpdate(yeni, onceki);
        else processIthalRowUpdate(yeni, onceki);
      });
      hucreTaslagiDegisti({ liste: quickTab, id: rows[rowIdx]?.id, field: cols[colIdx]?.key, temizle: true });
      openToast('success', `${lines.length} satır yapıştırıldı`);
    }, [rows, cols, isReviseStarted, emptyRowFn, calcFn, setRows, quickTab]);
    
    // Klavye navigasyonu
    const handleKeyDown = useCallback((e, rowIdx, colIdx) => {
      const totalRows = rows.length;
      const totalCols = cols.length;
      
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        let nextRow = rowIdx;
        let nextCol = colIdx + 1;
        if (nextCol >= totalCols) {
          nextCol = 0;
          nextRow = rowIdx + 1;
        }
        if (nextRow < totalRows) {
          const nextInput = gridRef.current?.querySelector(`[data-row="${nextRow}"][data-col="${nextCol}"]`);
          nextInput?.focus();
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (rowIdx + 1 < totalRows) {
          const nextInput = gridRef.current?.querySelector(`[data-row="${rowIdx + 1}"][data-col="${colIdx}"]`);
          nextInput?.focus();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (rowIdx > 0) {
          const nextInput = gridRef.current?.querySelector(`[data-row="${rowIdx - 1}"][data-col="${colIdx}"]`);
          nextInput?.focus();
        }
      } else if (e.key === 'ArrowRight' && e.target.selectionStart === e.target.value.length) {
        if (colIdx + 1 < totalCols) {
          const nextInput = gridRef.current?.querySelector(`[data-row="${rowIdx}"][data-col="${colIdx + 1}"]`);
          nextInput?.focus();
        }
      } else if (e.key === 'ArrowLeft' && e.target.selectionStart === 0) {
        if (colIdx > 0) {
          const nextInput = gridRef.current?.querySelector(`[data-row="${rowIdx}"][data-col="${colIdx - 1}"]`);
          nextInput?.focus();
        }
      }
    }, [rows.length, cols.length]);
    
    // Satır silme
    const deleteRow = (rowId) => {
      if (!isReviseStarted) return;
      setRows(prev => prev.filter(r => r.id !== rowId));
    };
    
    const cellStyle = {
      border: '1px solid #d1d5db',
      padding: '1px 3px',
      fontSize: '10px',
      fontFamily: 'Consolas, Monaco, monospace',
      outline: 'none',
      background: '#fff',
      width: '100%',
      boxSizing: 'border-box'
    };
    
    if (viewMode !== 'quick') return null;

    return (
      <Box sx={{ 
        position: 'fixed', 
        top: 0, 
        left: 0, 
        right: 0, 
        bottom: 0, 
        bgcolor: '#f8fafc', 
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}>
        {/* Mini Header */}
        <Box sx={{ 
          display: 'flex', 
          alignItems: 'center', 
          gap: 1, 
          px: 1, 
          py: 0.5, 
          bgcolor: quickTab === 'yerli' ? '#d1fae5' : '#fef3c7',
          borderBottom: '1px solid #e5e7eb',
          flexShrink: 0
        }}>
          <FlashOnIcon sx={{ fontSize: 14, color: quickTab === 'yerli' ? '#059669' : '#d97706' }} />
          <Typography sx={{ fontSize: '11px', fontWeight: 700, color: quickTab === 'yerli' ? '#065f46' : '#92400e' }}>
            HIZLI MOD
          </Typography>
          
          {/* Yerli/İthal Toggle */}
          <Button 
            size="small" 
            variant={quickTab === 'yerli' ? 'contained' : 'outlined'}
            onClick={() => setQuickTab('yerli')}
            sx={{ fontSize: '10px', py: 0.25, px: 1, minWidth: 50, bgcolor: quickTab === 'yerli' ? '#10b981' : 'transparent' }}
          >
            Yerli ({yerliRows.length})
          </Button>
          <Button 
            size="small" 
            variant={quickTab === 'ithal' ? 'contained' : 'outlined'}
            onClick={() => setQuickTab('ithal')}
            sx={{ fontSize: '10px', py: 0.25, px: 1, minWidth: 50, bgcolor: quickTab === 'ithal' ? '#f59e0b' : 'transparent' }}
          >
            İthal ({ithalRows.length})
          </Button>
          
          <Divider orientation="vertical" flexItem />
          
          {/* Satır Ekle */}
          <Button size="small" onClick={() => addRows(1)} disabled={!isReviseStarted} sx={{ fontSize: '10px', py: 0.25, px: 0.5, minWidth: 28 }}>+1</Button>
          <Button size="small" onClick={() => addRows(10)} disabled={!isReviseStarted} sx={{ fontSize: '10px', py: 0.25, px: 0.5, minWidth: 32 }}>+10</Button>
          <Button size="small" onClick={() => addRows(50)} disabled={!isReviseStarted} sx={{ fontSize: '10px', py: 0.25, px: 0.5, minWidth: 32 }}>+50</Button>
          
          <Box sx={{ flex: 1 }} />
          
          <Typography sx={{ fontSize: '10px', color: '#64748b' }}>
            {rows.length} satır | Toplam: {quickTab === 'yerli' ? yerliToplamTl.toLocaleString('tr-TR') + ' ₺' : ithalToplamUsd.toLocaleString('tr-TR') + ' $'}
          </Typography>
          
          {/* Kapat */}
          <Button 
            size="small" 
            variant="outlined"
            onClick={() => setViewMode('standard')}
            sx={{ fontSize: '10px', py: 0.25, px: 1, color: '#ef4444', borderColor: '#ef4444' }}
          >
            ✕ Kapat
          </Button>
        </Box>
        
        {/* Grid Container */}
        <Box 
          ref={gridRef}
          onPaste={handlePaste}
          onScroll={handleScroll}
          sx={{ 
            flex: 1, 
            overflow: 'auto',
            '&::-webkit-scrollbar': { width: 8, height: 8 },
            '&::-webkit-scrollbar-thumb': { bgcolor: '#94a3b8' }
          }}
        >
          <table style={{ borderCollapse: 'collapse', width: 'max-content', fontSize: '10px', fontFamily: 'Consolas, Monaco, monospace' }}>
            {/* Header */}
            <thead>
              <tr style={{ position: 'sticky', top: 0, background: quickTab === 'yerli' ? '#d1fae5' : '#fef3c7', zIndex: 10 }}>
                <th style={{ border: '1px solid #9ca3af', padding: '2px 4px', fontSize: '9px', fontWeight: 700, minWidth: 20, background: 'inherit' }}>X</th>
                {cols.map(col => (
                  <th 
                    key={col.key} 
                    style={{ 
                      border: '1px solid #9ca3af', 
                      padding: '2px 4px', 
                      fontSize: '9px', 
                      fontWeight: 700, 
                      minWidth: col.w, 
                      maxWidth: col.flex ? 300 : col.w,
                      background: 'inherit',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            {/* Body */}
            <tbody>
              {rows.map((row, rowIdx) => (
                <tr key={row.id} style={{ background: rowIdx % 2 === 0 ? '#fff' : '#f9fafb' }}>
                  <td style={{ border: '1px solid #e5e7eb', padding: '1px', textAlign: 'center' }}>
                    <button 
                      onClick={() => deleteRow(row.id)} 
                      disabled={!isReviseStarted}
                      style={{ fontSize: '9px', cursor: 'pointer', border: 'none', background: 'none', color: '#ef4444', padding: 0 }}
                    >
                      ×
                    </button>
                  </td>
                  {cols.map((col, colIdx) => {
                    // Değer al (özel getValue fonksiyonu varsa kullan)
                    const gorunenSatir = quickTab === 'yerli' ? gorunenYerliMap.get(row.id) : gorunenIthalMap.get(row.id);
                    const rawVal = col.getValue ? col.getValue(row) : (['toplamTl', 'toplamUsd'].includes(col.key) ? gorunenSatir?.[col.key] : row[col.key]);
                    const val = rawVal;
                    const displayVal = col.type === 'number' && val != null ? val : (val ?? '');
                    // E/H kısaltma
                    let shortVal = displayVal;
                    if (displayVal === 'EVET') shortVal = 'E';
                    else if (displayVal === 'HAYIR') shortVal = 'H';
                    else if (displayVal === 'Ana Makine') shortVal = 'A';
                    else if (displayVal === 'Yardımcı Makine') shortVal = 'Y';
                    
                    // 🔧 FIX: Hücre focus takibi - paste'in doğru hücreye gitmesi için
                    const trackFocus = () => { lastFocusedCellRef.current = { rowIdx, colIdx }; };
                    
                    // Tarih formatlama - date input için YYYY-MM-DD
                    if (col.type === 'date') {
                      if (rawVal) {
                        try {
                          const d = new Date(rawVal);
                          shortVal = !isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '';
                        } catch { shortVal = ''; }
                      } else {
                        shortVal = '';
                      }
                    }
                    
                    return (
                      <td key={col.key} onFocusCapture={trackFocus} onClick={trackFocus} style={{ border: '1px solid #e5e7eb', padding: 0, minWidth: col.w, maxWidth: col.flex ? 300 : col.w }}>
                        {col.computed ? (
                          <span style={{ 
                            display: 'block', 
                            padding: '1px 3px', 
                            fontSize: '10px', 
                            fontFamily: 'Consolas, Monaco, monospace',
                            textAlign: 'right',
                            color: '#059669',
                            fontWeight: 600
                          }}>
                            {typeof displayVal === 'number' ? displayVal.toLocaleString('tr-TR') : displayVal}
                          </span>
                        ) : col.type === 'display' ? (
                          <span style={{ 
                            display: 'block', 
                            padding: '1px 3px', 
                            fontSize: '10px', 
                            fontFamily: 'Consolas, Monaco, monospace',
                            textAlign: 'center',
                            color: '#6b7280'
                          }}>
                            {col.render ? col.render(row) : displayVal}
                          </span>
                        ) : col.type === 'checkbox' ? (
                          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
                            <input
                              type="checkbox"
                              checked={!!row[col.key]}
                              onChange={(e) => updater(row.id, { [col.key]: e.target.checked })}
                              disabled={!isReviseStarted}
                              style={{ width: 12, height: 12, cursor: isReviseStarted ? 'pointer' : 'default' }}
                            />
                          </div>
                        ) : col.type === 'date' ? (
                          <input
                            type="date"
                            data-row={rowIdx}
                            data-col={colIdx}
                            value={shortVal}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (col.onUpdate) col.onUpdate(row.id, v || null);
                              else updater(row.id, { [col.key]: v || null });
                            }}
                            onKeyDown={(e) => handleKeyDown(e, rowIdx, colIdx)}
                            disabled={!isReviseStarted}
                            style={{ ...cellStyle, fontSize: '9px', border: 'none', width: '100%', padding: '1px 2px', fontFamily: 'Consolas, Monaco, monospace' }}
                          />
                        ) : col.type === 'gtip' ? (
                          <GtipCell
                            value={shortVal}
                            rowId={row.id}
                            onCommit={handleGtipCommit}
                            style={cellStyle}
                            disabled={!isReviseStarted}
                          />
                        ) : col.options ? (
                          <select
                            data-row={rowIdx}
                            data-col={colIdx}
                            /* shortVal DEĞİL: option değerleri artık tam metin ('EVET'),
                               kısaltma yalnızca etikette. shortVal ile eşleşme kopardı. */
                            value={displayVal ?? ''}
                            onChange={(e) => { const v = e.target.value; if (col.onUpdate) { col.onUpdate(row.id, v); } else { updateCell(row.id, col.key, v); } }}
                            onKeyDown={(e) => handleKeyDown(e, rowIdx, colIdx)}
                            disabled={!isReviseStarted}
                            style={{ ...cellStyle, textAlign: 'center', fontSize: '9px' }}
                          >
                            {col.options.map(opt => <option key={opt} value={opt}>{col.optionLabels ? col.optionLabels[opt] : (opt || '-')}</option>)}
                          </select>
                        ) : (
                          <EditableCell
                            value={shortVal}
                            aria-label={`${row.siraNo}. ${col.label}`}
                            onDraft={col.type === 'number' ? (value) => hucreTaslagiDegisti({
                              liste: quickTab, id: row.id, field: col.key, value: parseTrCurrency(value), temizle: value === null
                            }) : undefined}
                            onCommit={(val) => {
                              if (col.onUpdate) col.onUpdate(row.id, val);
                              else updateCell(row.id, col.key, val);
                            }}
                            disabled={!isReviseStarted}
                            style={{ ...cellStyle, textAlign: col.type === 'number' ? 'right' : 'left' }}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {/* Boş satır eklemek için */}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={cols.length + 1} style={{ textAlign: 'center', padding: 20, color: '#94a3b8' }}>
                    Veri yok. {isReviseStarted ? 'Yukarıdaki butonlarla satır ekleyin.' : 'Önce Revize başlatın.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Box>
        
        {/* Footer Info */}
        <Box sx={{ px: 1, py: 0.5, bgcolor: '#f1f5f9', borderTop: '1px solid #e5e7eb', fontSize: '9px', color: '#64748b', display: 'flex', gap: 2 }}>
          <span>Tab/Enter: Sonraki hücre</span>
          <span>Ok tuşları: Navigasyon</span>
          <span>Ctrl+V: Excel'den yapıştır</span>
          <span>E=Evet, H=Hayır, A=Ana, Y=Yardımcı</span>
        </Box>
      </Box>
    );
  };

  // 🎨 PREMIUM ENTERPRISE THEME - Modern & Professional
  const theme = {
    // Primary colors
    primary: '#0f172a',
    primaryLight: '#1e293b',
    accent: '#3b82f6',
    accentLight: '#60a5fa',
    accentGlow: 'rgba(59, 130, 246, 0.15)',
    
    // Backgrounds
    bg: '#f8fafc',
    bgSolid: '#f8fafc',
    card: '#ffffff',
    cardHover: '#fafbff',
    
    // Borders & Shadows
    border: '#e2e8f0',
    borderLight: '#f1f5f9',
    shadow: 'none',   // ETUYS: gölge yok
    shadowHover: 'none',   // ETUYS: gölge yok
    shadowInner: 'none',   // ETUYS: gölge yok
    
    // Text
    text: { 
      primary: '#0f172a', 
      secondary: '#475569', 
      muted: '#94a3b8',
      light: '#cbd5e1'
    },
    
    // Status colors
    success: '#10b981',
    successLight: '#d1fae5',
    successDark: '#059669',
    warning: '#f59e0b',
    warningLight: '#fef3c7',
    warningDark: '#d97706',
    error: '#ef4444',
    errorLight: '#fee2e2',
    errorDark: '#dc2626',
    info: '#06b6d4',
    infoLight: '#cffafe',
    
    // Gradients
    gradientPrimary: '#0f172a',
    gradientAccent: '#3b82f6',
    gradientSuccess: '#10b981',
    gradientWarning: '#f59e0b',
    gradientError: '#ef4444',
    gradientSubtle: '#ffffff',
    
    // Special
    yerli: { bg: '#10b981', light: '#d1fae5', text: '#065f46' },
    ithal: { bg: '#f59e0b', light: '#fef3c7', text: '#92400e' }
  };

  const quickGrid = useQuickExcelGrid();

  return (
    <Box inert={revizeMesgul ? '' : undefined} aria-busy={revizeMesgul} sx={{
      background: theme.bg, 
      height: '100vh',
      maxHeight: '100vh',
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      p: { xs: 0.5, sm: 1, md: 1.5 }
    }}>
      {/* 🏢 CLEAN MINIMAL HEADER */}
      <Box sx={{ 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'space-between',
        mb: 1,
        pb: 1,
        flexShrink: 0,
        borderBottom: `1px solid ${theme.border}`
      }}>
        {/* Left - Navigation & Title */}
        <Stack direction="row" alignItems="center" spacing={1.5}>
          <Stack direction="row" spacing={0.5}>
            <IconButton 
              size="small" 
              onClick={() => navigate('/')} 
              sx={{ 
                color: theme.text.muted, 
                '&:hover': { color: theme.accent, bgcolor: theme.accentGlow },
                transition: 'all 0.2s'
              }}
            >
              <HomeIcon sx={{ fontSize: 18 }} />
            </IconButton>
            <IconButton
              size="small"
              onClick={() => navigate(selectedTesvik?._id ? `/yeni-tesvik/${selectedTesvik._id}` : '/yeni-tesvik')}
              title={selectedTesvik?._id ? 'Belgeye Dön' : 'Teşvik Listesine Dön'}
              sx={{
                color: theme.text.muted,
                '&:hover': { color: theme.accent, bgcolor: theme.accentGlow },
                transition: 'all 0.2s'
              }}
            >
              <ArrowBackIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Stack>
          
          <Divider orientation="vertical" flexItem />
          
          <Stack direction="row" alignItems="center" spacing={1.5}>
            <Box sx={{ 
              width: 36, 
              height: 36,  
              background: '#3b82f6',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <BuildIcon sx={{ fontSize: 20, color: '#fff' }} />
            </Box>
            <Box>
              <Typography sx={{ color: theme.text.primary, fontWeight: 700, fontSize: '1rem', lineHeight: 1.2, letterSpacing: '-0.01em' }}>
                Makine Teçhizat Yönetimi
              </Typography>
              <Typography sx={{ color: theme.text.muted, fontSize: '0.7rem', fontWeight: 500 }}>
                Yeni Teşvik Sistemi
              </Typography>
            </Box>
            {isReviseMode && (
              <Chip 
                label="REVİZE MODU" 
                size="small" 
                sx={{ 
                  bgcolor: theme.warningLight,
                  color: theme.warningDark,
                  fontSize: '0.6rem', 
                  height: 22,
                  fontWeight: 700,
                  border: `1px solid ${theme.warning}`,
                  '& .MuiChip-label': { px: 1 }
                }} 
              />
            )}
          </Stack>
        </Stack>
        
        {/* Right - Summary Stats */}
        <Stack direction="row" spacing={1} alignItems="center">
          <Box sx={{ 
            bgcolor: theme.successLight,
            border: `1px solid ${theme.success}30`,
            px: 1.5, 
            py: 0.5, 
          }}>
            <Typography sx={{ color: theme.successDark, fontWeight: 700, fontSize: '0.8rem' }}>
              Yerli: {yerliToplamTl.toLocaleString('tr-TR')} ₺
            </Typography>
          </Box>
          <Box sx={{ 
            bgcolor: theme.warningLight,
            border: `1px solid ${theme.warning}30`,
            px: 1.5, 
            py: 0.5, 
          }}>
            <Typography sx={{ color: theme.warningDark, fontWeight: 700, fontSize: '0.8rem' }}>
              İthal: {ithalToplamUsd.toLocaleString('tr-TR')} $
            </Typography>
          </Box>
        </Stack>
      </Box>

      {/* 📋 BELGE SEÇİMİ - Premium Card */}
      <Paper 
        elevation={0} 
        sx={{ 
          p: 1, 
          mb: 1, 
          flexShrink: 0,
          border: `1px solid ${theme.border}`,
          bgcolor: theme.card,
          boxShadow: theme.shadow,
          transition: 'all 0.2s ease',
          '&:hover': { }
        }}
      >
        <Stack direction="row" spacing={2} alignItems="center">
          <Box sx={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: 1,
            px: 1.5,
            py: 0.75,
            bgcolor: theme.accentGlow,
            border: `1px solid ${theme.accent}20`
          }}>
            <Typography sx={{ color: theme.text.secondary, fontWeight: 600, fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Belge
            </Typography>
          </Box>
          <Autocomplete
            options={tesvikOptions}
            size="small"
            sx={{ 
              flex: 1, 
              maxWidth: 450,
              '& .MuiOutlinedInput-root': {
                bgcolor: '#fff',
                transition: 'all 0.2s',
                '&:hover': { },
                '&.Mui-focused': { }
              }
            }}
            getOptionLabel={(o)=> o?.belgeYonetimi?.belgeNo || o?.tesvikId || o?.gmId || o?.yatirimciUnvan || ''}
            isOptionEqualToValue={(o, v)=> (o?._id || o?.id) === (v?._id || v?.id)}
            filterOptions={(x)=>x}
            openOnFocus
            onInputChange={(e, val)=> searchTesvikDebounced(val)}
            value={selectedTesvik}
            onChange={(e, val)=> {
              // Eski sistem belgesi seçilirse ilgili makine yönetimine geç (müşteri: hem eski hem yeni görünsün)
              if (val?.sistem === 'Eski') { navigate('/tesvik/makine-yonetimi', { state: { autoSelectBelgeId: val._id } }); return; }
              setSelectedTesvik(val); loadTesvikMakineListeleri(val?._id);
            }}
            renderInput={(params)=> <TextField {...params} placeholder="Teşvik ara..." size="small" sx={{ '& .MuiInputBase-root': { fontSize: '0.75rem', py: 0 } }} />}
            loading={loadingTesvik}
            renderOption={(props, option)=> (
              <li {...props} key={option._id} style={{ fontSize: '0.75rem', padding: '6px 12px', borderBottom: '1px solid #f1f5f9' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Chip label={option.belgeYonetimi?.belgeNo || option.tesvikId || option.gmId} size="small" sx={{ fontSize: '0.65rem', height: 20, bgcolor: theme.accentGlow, color: theme.accent, fontWeight: 600 }} />
                  <span style={{ color: '#64748b' }}>{option.yatirimciUnvan || ''}</span>
                </Box>
              </li>
            )}
          />
          <Divider orientation="vertical" flexItem sx={{ borderColor: theme.border }} />
          <Stack direction="row" spacing={0.5}>
            <Tooltip title="Excel İndir" arrow>
              <span>
                <IconButton 
                  size="small" 
                  disabled={!selectedTesvik} 
                  onClick={()=> yeniTesvikService.exportMakineExcel(selectedTesvik._id).then((res)=>{
                    const blob = new Blob([res.data], { type: res.headers['content-type'] });
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a'); a.href = url; a.download = `tesvik_${selectedTesvik?.tesvikId}_makine.xlsx`; a.click();
                  })}
                  sx={{ 
                    color: theme.success,
                    '&:hover': { bgcolor: theme.successLight }
                  }}
                >
                  <ExportIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Listeyi Temizle" arrow>
              <span>
                <IconButton 
                  size="small" 
                  disabled={!selectedTesvik} 
                  onClick={()=> setYerliRows([]) || setIthalRows([])}
                  sx={{ 
                    color: theme.error,
                    '&:hover': { bgcolor: theme.errorLight }
                  }}
                >
                  <DeleteIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        </Stack>
      </Paper>

      {/* 🪪 Belge Kimlik Şeridi — müşteri: hangi belgede olduğumuz net görünsün
          (belge no + firma + il/ilçe + yatırım konusu + US97) */}
      {selectedTesvik && (
        <Paper elevation={0} sx={{ px: 1.5, py: 0.75, mb: 1, border: `1px solid ${theme.border}`, bgcolor: '#f8fafc', display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Chip size="small" label={selectedTesvik.belgeYonetimi?.belgeNo || selectedTesvik.tesvikId || selectedTesvik.gmId} sx={{ fontWeight: 700, bgcolor: theme.accentGlow, color: theme.accent }} />
          <Typography variant="body2" sx={{ fontWeight: 600, color: '#1e293b' }} noWrap>
            {selectedTesvik.yatirimciUnvan || ''}
          </Typography>
          {(selectedTesvik.yatirimBilgileri?.yerinIl || selectedTesvik.yatirimBilgileri?.yerinIlce) && (
            <Chip size="small" variant="outlined" label={[selectedTesvik.yatirimBilgileri?.yerinIl, selectedTesvik.yatirimBilgileri?.yerinIlce].filter(Boolean).join(' / ')} sx={{ height: 20, fontSize: '0.68rem' }} />
          )}
          {selectedTesvik.yatirimBilgileri?.yatirimKonusu && (
            <Typography variant="caption" sx={{ color: '#64748b' }} noWrap>
              Konu: {String(selectedTesvik.yatirimBilgileri.yatirimKonusu).slice(0, 60)}
            </Typography>
          )}
          {Array.isArray(selectedTesvik.urunler) && selectedTesvik.urunler.some(u => u?.u97Kodu) && (
            <Typography variant="caption" sx={{ color: '#64748b' }} noWrap>
              US97: {selectedTesvik.urunler.map(u => u?.u97Kodu).filter(Boolean).slice(0, 3).join(', ')}
            </Typography>
          )}
        </Paper>
      )}

      {/* 🔧 ANA ÇALIŞMA ALANI - Premium Workspace */}
      <Paper 
        elevation={0} 
        sx={{ 
          border: `1px solid ${theme.border}`,
          bgcolor: theme.card,
          position: fullScreen ? 'fixed' : 'relative', 
          inset: fullScreen ? 0 : 'auto', 
          zIndex: fullScreen ? 1300 : 'auto', 
          flex: fullScreen ? 'none' : 1,
          height: fullScreen ? '100vh' : 'auto',
          minHeight: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: theme.shadow,
          transition: 'box-shadow 0.3s ease'
        }}
      >
        {/* Toolbar - Premium */}
        <Box sx={{ 
          display: 'flex', 
          alignItems: 'center', 
          px: 1.5, 
          py: 0.75, 
          background: theme.gradientSubtle,
          borderBottom: `1px solid ${theme.border}`,
          gap: 1
        }}>
          {/* Premium Tabs */}
          <Box sx={{ 
            display: 'flex', 
            gap: 0.5,
            p: 0.5,
            bgcolor: '#f1f5f9',
          }}>
            <Button 
              size="small" 
              onClick={()=>setTab('yerli')}
              sx={{ 
                minWidth: 'auto', 
                px: 2, 
                py: 0.5,
                fontSize: '0.7rem',
                fontWeight: 600,
                color: tab === 'yerli' ? '#fff' : theme.text.secondary,
                background: tab === 'yerli' ? theme.gradientSuccess : 'transparent',
                boxShadow: tab === 'yerli' ? '0 2px 8px rgba(16, 185, 129, 0.3)' : 'none',
                transition: 'all 0.2s ease',
                '&:hover': { 
                  background: tab === 'yerli' ? theme.gradientSuccess : 'rgba(16, 185, 129, 0.1)',
                  transform: 'translateY(-1px)'
                }
              }}
            >
              Yerli ({yerliRows.length})
            </Button>
            <Button 
              size="small"
              onClick={()=>setTab('ithal')}
              sx={{ 
                minWidth: 'auto', 
                px: 2, 
                py: 0.5,
                fontSize: '0.7rem',
                fontWeight: 600,
                color: tab === 'ithal' ? '#fff' : theme.text.secondary,
                background: tab === 'ithal' ? theme.gradientWarning : 'transparent',
                boxShadow: tab === 'ithal' ? '0 2px 8px rgba(245, 158, 11, 0.3)' : 'none',
                transition: 'all 0.2s ease',
                '&:hover': { 
                  background: tab === 'ithal' ? theme.gradientWarning : 'rgba(245, 158, 11, 0.1)',
                  transform: 'translateY(-1px)'
                }
              }}
            >
              İthal ({ithalRows.length})
            </Button>
          </Box>

          <Divider orientation="vertical" flexItem sx={{ borderColor: theme.border, mx: 0.5 }} />

          {/* 🚀 ENTERPRISE: Mod Değiştirme Toggle */}
          <Tooltip title={viewMode === 'standard' ? 'Hızlı Yönetim Moduna Geç (1000+ satır için optimize)' : 'Standart Moda Geç (detaylı görünüm)'} arrow>
            <ToggleButtonGroup
              value={viewMode}
              exclusive
              onChange={(e, newMode) => newMode && setViewMode(newMode)}
              size="small"
              sx={{
                '& .MuiToggleButton-root': {
                  py: 0.25,
                  px: 1,
                  fontSize: '0.65rem',
                  fontWeight: 600,
                  textTransform: 'none',
                  border: `1px solid ${theme.border}`,
                  '&.Mui-selected': {
                    bgcolor: theme.accentGlow,
                    color: theme.accent,
                    borderColor: theme.accent,
                    '&:hover': { bgcolor: theme.accentGlow }
                  }
                }
              }}
            >
              <ToggleButton value="standard">
                <ViewListIcon sx={{ fontSize: 14, mr: 0.5 }} />
                Standart
              </ToggleButton>
              <ToggleButton value="quick">
                <FlashOnIcon sx={{ fontSize: 14, mr: 0.5 }} />
                Hızlı
              </ToggleButton>
            </ToggleButtonGroup>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ borderColor: theme.border, mx: 0.5 }} />

          {/* Search - Enhanced */}
          <TextField 
            size="small" 
            placeholder="Ara..." 
            value={filterText} 
            onChange={(e)=> setFilterText(e.target.value)} 
            sx={{ 
              width: 160,
              '& .MuiInputBase-root': { 
                fontSize: '0.7rem', 
                height: 28, 
                bgcolor: '#fff',
                transition: 'all 0.2s',
                '&:hover': { },
                '&.Mui-focused': { }
              },
              '& .MuiOutlinedInput-notchedOutline': { borderColor: theme.border }
            }} 
          />

          {/* 🚀 ENTERPRISE: Auto-save Status Indicator */}
          {isReviseStarted && (
            <Box sx={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: 0.5,
              px: 1,
              py: 0.25,
              bgcolor: syncStatus === 'syncing' ? 'rgba(59, 130, 246, 0.1)' : 
                       syncStatus === 'synced' ? 'rgba(16, 185, 129, 0.1)' : 
                       syncStatus === 'error' ? 'rgba(239, 68, 68, 0.1)' : 
                       hasUnsavedChanges ? 'rgba(245, 158, 11, 0.1)' : 'transparent',
              transition: 'all 0.3s ease'
            }}>
              <Box sx={{ 
                width: 6, 
                height: 6, 
                borderRadius: '50%',
                bgcolor: syncStatus === 'syncing' ? '#3b82f6' : 
                         syncStatus === 'synced' ? '#10b981' : 
                         syncStatus === 'error' ? '#ef4444' : 
                         hasUnsavedChanges ? '#f59e0b' : '#94a3b8',
                animation: syncStatus === 'syncing' ? 'pulse 1s infinite' : 'none',
                '@keyframes pulse': {
                  '0%, 100%': { opacity: 1 },
                  '50%': { opacity: 0.4 }
                }
              }} />
              <Typography variant="caption" sx={{ 
                fontSize: '0.6rem', 
                color: syncStatus === 'syncing' ? '#3b82f6' : 
                       syncStatus === 'synced' ? '#10b981' : 
                       syncStatus === 'error' ? '#ef4444' : 
                       hasUnsavedChanges ? '#f59e0b' : '#94a3b8',
                fontWeight: 500
              }}>
                {syncStatus === 'syncing' ? 'Kaydediliyor...' : 
                 syncStatus === 'synced' ? 'Kaydedildi' : 
                 syncStatus === 'error' ? 'Hata!' : 
                 hasUnsavedChanges ? 'Değişiklik var' : 
                 lastSaved ? `Son: ${lastSaved.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : ''}
              </Typography>
            </Box>
          )}

          {/* 🚀 ENTERPRISE: Batch Actions (seçim varsa) */}
          {selectionModel.length > 0 && isReviseStarted && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Chip 
                label={`${selectionModel.length} seçili`} 
                size="small" 
                sx={{ 
                  fontSize: '0.6rem', 
                  height: 20, 
                  bgcolor: theme.accentGlow, 
                  color: theme.accent,
                  fontWeight: 600
                }} 
              />
              <Tooltip title="Toplu Düzenle" arrow>
                <IconButton 
                  size="small" 
                  onClick={() => setBatchEditOpen(true)}
                  sx={{ color: theme.accent, '&:hover': { bgcolor: theme.accentGlow } }}
                >
                  <BuildIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Tooltip>
              <Tooltip title="Seçilenleri Sil" arrow>
                <IconButton 
                  size="small" 
                  onClick={() => {
                    if (window.confirm(`${selectionModel.length} satırı silmek istediğinize emin misiniz?`)) {
                      selectionModel.forEach(id => delRow(id));
                      setSelectionModel([]);
                    }
                  }}
                  sx={{ color: theme.error, '&:hover': { bgcolor: theme.errorLight } }}
                >
                  <DeleteIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Tooltip>
            </Box>
          )}

          <Box sx={{ flex: 1 }} />

          {/* 🚀 ENTERPRISE: Manual Save Button */}
          {isReviseStarted && (
            <Tooltip title={hasUnsavedChanges ? "Şimdi Kaydet (Ctrl+S)" : "Tüm değişiklikler kaydedildi"} arrow>
              <span>
                <IconButton 
                  size="small" 
                  onClick={autoSaveToDb}
                  disabled={!(hasUnsavedChanges || hucreTaslagi) || isSaving || revizeMesgul}
                  sx={{ 
                    color: hasUnsavedChanges ? theme.accent : '#94a3b8',
                    '&:hover': { color: theme.accent, bgcolor: theme.accentGlow },
                    transition: 'all 0.2s'
                  }}
                >
                  {isSaving ? (
                    <Box sx={{ 
                      width: 16, 
                      height: 16, 
                      border: '2px solid', 
                      borderColor: `${theme.accent} transparent transparent transparent`,
                      borderRadius: '50%',
                      animation: 'spin 1s linear infinite',
                      '@keyframes spin': { '100%': { transform: 'rotate(360deg)' } }
                    }} />
                  ) : (
                    <CheckIcon sx={{ fontSize: 16 }} />
                  )}
                </IconButton>
              </span>
            </Tooltip>
          )}

          {/* 🚀 ENTERPRISE: Quick Stats Button */}
          <Tooltip title="Hızlı İstatistikler (Ctrl+I)" arrow>
            <IconButton 
              size="small" 
              onClick={() => setQuickStatsOpen(true)}
              sx={{ color: theme.text.secondary, '&:hover': { color: theme.accent } }}
            >
              <TableViewIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ borderColor: theme.border, mx: 0.5 }} />

          {/* Revize Actions - Premium */}
          <Stack direction="row" spacing={0.5} alignItems="center">
            {!isReviseStarted ? (
              <Button 
                size="small" 
                variant="outlined"
                disabled={!selectedTesvik} 
                onClick={async()=>{
                  if (!selectedTesvik?._id) return;
                  const ok = window.confirm('Revize başlat?');
                  if (!ok) return;
                  try {
                    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
                    const baslangic = await yeniTesvikService.startMakineRevizyon(selectedTesvik._id, { aciklama: 'Yeni revize' });
                    aktifRevizeIdRef.current = baslangic.data.revizeId;
                    setIsReviseMode(true); setIsReviseStarted(true);
                    const list = await yeniTesvikService.listMakineRevizyonlari(selectedTesvik._id, { ozet: true }); setRevList(list.reverse());
                    openToast('success', 'Revize başladı');
                  } catch (e) { openToast('error', 'Hata'); }
                }}
                sx={{ 
                  fontSize: '0.68rem',
                  py: 0.5,
                  px: 1.5,
                  fontWeight: 600,
                  color: theme.accent,
                  borderColor: theme.accent,
                  '&:hover': { 
                    bgcolor: theme.accentGlow,
                    borderColor: theme.accent
                  }
                }}
              >
                Revize
              </Button>
            ) : (
              <>
                <Button 
                  size="small" 
                  disabled={!selectedTesvik || revizeMesgul || revizeFinalizingRef.current}
                  onClick={revizeBitir}
                  sx={{ 
                    fontSize: '0.68rem',
                    py: 0.5,
                    px: 1.5,
                    fontWeight: 600,
                    color: '#fff',
                    background: theme.gradientSuccess,
                    '&:hover': { 
                      background: theme.gradientSuccess,
                      transform: 'translateY(-1px)',
                    }
                  }}
                >
                  Bitir
                </Button>
                <Button 
                  size="small" 
                  onClick={revizeIptal}
                  disabled={revizeMesgul}
                  sx={{ 
                    fontSize: '0.68rem',
                    py: 0.5,
                    px: 1.5,
                    fontWeight: 600,
                    color: theme.warning,
                    border: `1px solid ${theme.warning}`,
                    '&:hover': { 
                      bgcolor: theme.warningLight
                    }
                  }}
                >
                  İptal
                </Button>
              </>
            )}
          </Stack>

          <Divider orientation="vertical" flexItem sx={{ borderColor: theme.border, mx: 0.5 }} />

          {/* Action Icons - Premium Toolbar */}
          <Stack 
            direction="row" 
            spacing={0.25}
            sx={{ 
              bgcolor: '#f8fafc',
              p: 0.5,
              '& .MuiIconButton-root': { 
                p: 0.75,
                transition: 'all 0.2s ease',
                '&:hover': { 
                  bgcolor: theme.accentGlow,
                  transform: 'scale(1.05)'
                }
              }
            }}
          >
            <Tooltip title="Satır Ekle" arrow><span>
              <IconButton size="small" onClick={addRow} disabled={!isReviseStarted} sx={{ color: theme.success }}>
                <AddIcon sx={{ fontSize: 17 }}/>
              </IconButton>
            </span></Tooltip>
            {/* müşteri: birden fazla makine seçip toplu silme (checkbox ile seç → tek tık) */}
            {selectionModel.length > 0 && (
              <Tooltip title={isReviseStarted ? `Seçilen ${selectionModel.length} satırı sil` : 'Silmek için önce Revize Başlat'} arrow>
                <span>
                <Button size="small" color="error" variant="outlined" startIcon={<DeleteIcon sx={{ fontSize: 15 }} />}
                  disabled={!isReviseStarted}
                  onClick={() => { selectionModel.forEach(id => delRow(id)); setSelectionModel([]); openToast('success', `${selectionModel.length} satır silindi`); }}
                  sx={{ textTransform: 'none', py: 0, px: 1, minWidth: 0, fontSize: '0.72rem' }}>
                  Sil ({selectionModel.length})
                </Button>
                </span>
              </Tooltip>
            )}
            <Tooltip title="Kur Hesapla" arrow><span>
              <IconButton size="small" onClick={recalcIthalTotals} disabled={tab!=='ithal'} sx={{ color: theme.info }}>
                <RecalcIcon sx={{ fontSize: 17 }}/>
              </IconButton>
            </span></Tooltip>
            <Tooltip title="İçe Aktar" arrow>
              <label>
                <input type="file" accept=".xlsx, .xls, .csv" hidden onChange={(e)=>{const f=e.target.files?.[0]; if(f) importExcel(f); e.target.value='';}} />
                <IconButton component="span" size="small" sx={{ color: theme.accent }}>
                  <ImportIcon sx={{ fontSize: 17 }}/>
                </IconButton>
              </label>
            </Tooltip>
            <Tooltip title="Dışa Aktar" arrow>
              <IconButton size="small" onClick={exportExcel} sx={{ color: theme.success }}>
                <ExportIcon sx={{ fontSize: 17 }}/>
              </IconButton>
            </Tooltip>
            <Tooltip title="Boş Excel şablonu indir (doldurup İçe Aktar ile yükleyin)" arrow>
              <IconButton size="small" onClick={sablonIndir} sx={{ color: theme.text.secondary }}>
                <TableViewIcon sx={{ fontSize: 17 }}/>
              </IconButton>
            </Tooltip>
            <Divider orientation="vertical" flexItem sx={{ mx: 0.5, borderColor: theme.border }} />
            <Tooltip title="Sütunlar" arrow>
              <IconButton size="small" onClick={(e)=> setColumnsAnchor(e.currentTarget)} sx={{ color: theme.text.secondary }}>
                <ViewColumnIcon sx={{ fontSize: 17 }}/>
              </IconButton>
            </Tooltip>
            <Tooltip title="Tam Ekran" arrow>
              <IconButton size="small" onClick={()=> setFullScreen(v=>!v)} sx={{ color: theme.text.secondary }}>
                {fullScreen ? <FullscreenExitIcon sx={{ fontSize: 17 }}/> : <FullscreenIcon sx={{ fontSize: 17 }}/>}
              </IconButton>
            </Tooltip>
            <Tooltip title="Eski Revize" arrow><span>
              <IconButton size="small" disabled={!selectedTesvik} onClick={()=> setRevertOpen(true)} sx={{ color: theme.warning }}>
                <RestoreIcon sx={{ fontSize: 17 }}/>
              </IconButton>
            </span></Tooltip>
            <Tooltip title="Revizyon Geçmişi (kim, ne zaman, eklenen/silinen makineler)" arrow><span>
              <IconButton size="small" disabled={!selectedTesvik} onClick={async ()=> {
                try { const list = await yeniTesvikService.listMakineRevizyonlari(selectedTesvik._id); setRevGecmisList(Array.isArray(list) ? list : []); } catch { setRevGecmisList([]); }
                setRevGecmisOpen(true);
              }} sx={{ color: theme.info }}>
                <HistoryIcon sx={{ fontSize: 17 }}/>
              </IconButton>
            </span></Tooltip>
            {/* Müşteri: "Birde toplu işlemleri daha görünen bir yere koyabilir miyiz".
                Eskiden yalnız bir ⋮ ikonuydu; hangi işlemleri barındırdığı görünmüyordu.
                Artık etiketli; satır seçilince renklenip kaç satıra uygulanacağını yazıyor. */}
            <Tooltip title="Seçili satırlara toplu talep / onay / tarih uygula" arrow>
              <span>
                <Button
                  size="small"
                  variant={selectionModel.length > 0 ? 'contained' : 'outlined'}
                  startIcon={<EventIcon sx={{ fontSize: 16 }} />}
                  onClick={(e)=> setBulkMenuAnchor(e.currentTarget)}
                  disabled={!selectedTesvik}
                  sx={{
                    ml: 0.5, fontSize: '0.68rem', py: 0.25, px: 1, fontWeight: 700,
                    whiteSpace: 'nowrap', minWidth: 0
                  }}
                >
                  {selectionModel.length > 0 ? `Toplu İşlem (${selectionModel.length})` : 'Toplu İşlem'}
                </Button>
              </span>
            </Tooltip>
          </Stack>
        </Box>

        {/* DataGrid Area - Premium Container */}
        <Box sx={{ 
          flex: 1, 
          minHeight: 0,
          overflow: 'hidden', 
          p: 1,
          display: 'flex',
          flexDirection: 'column',
          background: '#fafbfc'
        }}>
          <Box sx={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', flexDirection: 'column' }}>
            {/* Grid - Standart mod */}
            {/* 🚀 PERF: YerliGrid/IthalGrid fonksiyon olarak çağrılır ({YerliGrid()}),
                <YerliGrid/> DEĞİL — aksi halde her render'da yeni component tipi sayılıp
                grid komple remount olur (scroll başa döner + kasma). */}
            <Box sx={{ flex: 1, minHeight: 0 }}>
              {tab === 'yerli' ? YerliGrid() : IthalGrid()}
            </Box>
          </Box>
          
          {/* 🚀 Hızlı Mod - Tam Ekran Excel Grid */}
          {quickGrid}
          
        </Box>
        
        {/* Progress Indicator for Bulk Operations */}
        {bulkProgress.active && (
          <Box sx={{ 
            position: 'absolute', 
            bottom: 0, 
            left: 0, 
            right: 0, 
            bgcolor: 'rgba(255,255,255,0.95)',
            borderTop: `1px solid ${theme.border}`,
            p: 2
          }}>
            <Stack spacing={1}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {bulkProgress.message}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {bulkProgress.current} / {bulkProgress.total}
                </Typography>
              </Stack>
              <LinearProgress 
                variant="determinate" 
                value={(bulkProgress.current / bulkProgress.total) * 100} 
                sx={{ height: 6 }}
              />
            </Stack>
          </Box>
        )}
      </Paper>

      {/* 🗒️ NOTLAR — müşteri: "Taleplerde yaptığımız gibi not kısmı" (tarihli, kim yazdı belli) */}
      {selectedTesvik && (
        <Paper sx={{ p: 2, mb: 2, border: '1px solid #e5e7eb' }}>
          <Stack direction="row" alignItems="center" spacing={1} onClick={() => setNotlarAcik(v => !v)} sx={{ cursor: 'pointer', mb: notlarAcik ? 1.5 : 0 }}>
            <Box sx={{ fontSize: 20 }}>🗒️</Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#374151' }}>NOTLAR</Typography>
            <Chip size="small" label={selectedTesvik.belgeNo || selectedTesvik._id} sx={{ ml: 1 }} />
            {notListesi.length > 0 && (
              <Chip size="small" color="warning" label={`${notListesi.length} not`} sx={{ height: 18, fontSize: '0.62rem' }} />
            )}
            <Box sx={{ flex: 1 }} />
            <IconButton size="small">{notlarAcik ? <FullscreenExitIcon sx={{ fontSize: 16 }} /> : <FullscreenIcon sx={{ fontSize: 16 }} />}</IconButton>
          </Stack>
          <Collapse in={notlarAcik} unmountOnExit>
            {/* Yeni not ekleme (revize modu gerekmez — not her zaman yazılabilir) */}
            <Stack direction="row" spacing={1} alignItems="flex-start">
              <TextField
                fullWidth
                multiline
                minRows={2}
                size="small"
                placeholder="Bu belgenin makine listesi için not yazın..."
                value={yeniNot}
                onChange={(e) => setYeniNot(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) notEkle(); }}
                sx={{ '& .MuiOutlinedInput-root': { backgroundColor: '#fff', fontSize: '0.875rem' } }}
              />
              <Button
                size="small"
                variant="contained"
                disabled={!yeniNot.trim() || notKaydediliyor}
                onClick={notEkle}
                sx={{
                  fontSize: '0.75rem', py: 0.75, px: 2, whiteSpace: 'nowrap',
                  background: '#10b981',
                  '&:hover': { background: '#059669' }
                }}
              >
                Not Ekle
              </Button>
            </Stack>

            {/* Not geçmişi — en yeni üstte */}
            <Box sx={{ mt: 2 }}>
              {notListesi.length === 0 && (
                <Typography variant="caption" sx={{ color: '#94a3b8' }}>Henüz not eklenmemiş.</Typography>
              )}
              <Stack spacing={1}>
                {notListesi.map((n) => (
                  <Box key={n._id} sx={{ p: 1.25, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                      <Typography variant="caption" sx={{ fontWeight: 700, color: '#334155' }}>
                        {n.yazanAdi || 'Bilinmiyor'}
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#94a3b8' }}>
                        {n.tarih ? new Date(n.tarih).toLocaleString('tr-TR') : ''}
                      </Typography>
                      <Box sx={{ flex: 1 }} />
                      <Tooltip title="Notu sil">
                        <IconButton size="small" color="error" onClick={() => notSil(n._id)} sx={{ p: 0.25 }}>
                          <DeleteIcon sx={{ fontSize: 15 }} />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: '#1e293b' }}>{n.metin}</Typography>
                  </Box>
                ))}
              </Stack>
            </Box>
          </Collapse>
        </Paper>
      )}

      {/* Bulk Menu - Premium */}
      <Menu 
        open={!!bulkMenuAnchor} 
        onClose={()=> setBulkMenuAnchor(null)} 
        anchorEl={bulkMenuAnchor} 
        PaperProps={{ 
          sx: { 
            boxShadow: theme.shadowHover,
            border: `1px solid ${theme.border}`,
            minWidth: 180
          } 
        }}
      >
        <MenuItem 
          onClick={()=> { setBulkMenuAnchor(null); handleBulkTalep(); }} 
          sx={{ fontSize: '0.75rem', py: 1, px: 2, '&:hover': { bgcolor: theme.accentGlow } }}
        >
          <SendIcon sx={{ fontSize: 16, mr: 1.5, color: theme.accent }} />
          Seçilenlere Talep
        </MenuItem>
        <Divider sx={{ my: 0.5 }} />
        <MenuItem 
          onClick={()=> { setBulkMenuAnchor(null); handleBulkKarar('onay'); }} 
          sx={{ fontSize: '0.75rem', py: 1, px: 2, '&:hover': { bgcolor: theme.successLight } }}
        >
          <CheckIcon sx={{ fontSize: 16, mr: 1.5, color: theme.success }} />
          Onayla
        </MenuItem>
        <MenuItem 
          onClick={()=> { setBulkMenuAnchor(null); handleBulkKarar('kismi_onay'); }} 
          sx={{ fontSize: '0.75rem', py: 1, px: 2, '&:hover': { bgcolor: theme.warningLight } }}
        >
          <PercentIcon sx={{ fontSize: 16, mr: 1.5, color: theme.warning }} />
          Kısmi Onay
        </MenuItem>
        <MenuItem 
          onClick={()=> { setBulkMenuAnchor(null); handleBulkKarar('red'); }} 
          sx={{ fontSize: '0.75rem', py: 1, px: 2, color: theme.error, '&:hover': { bgcolor: theme.errorLight } }}
        >
          <ClearIcon sx={{ fontSize: 16, mr: 1.5 }} />
          Reddet
        </MenuItem>
        <Divider sx={{ my: 0.5 }} />
        <MenuItem
          onClick={()=> { setBulkMenuAnchor(null); setTopluOpen(true); }}
          sx={{ fontSize: '0.75rem', py: 1, px: 2, fontWeight: 600 }}
        >
          <EventIcon sx={{ fontSize: 16, mr: 1.5, color: theme.accent }} />
          Toplu Tarih Gir…
        </MenuItem>
        {/* Müşteri: "Birde ithal makinelere toplu manuel kur giremiyoruz."
            Kur satır satır giriliyordu; 50 kalemlik listede kullanılamazdı. */}
        {tab === 'ithal' && (
          <MenuItem
            disabled={!isReviseStarted}
            onClick={()=> { setBulkMenuAnchor(null); setTopluKurOpen(true); }}
            sx={{ fontSize: '0.75rem', py: 1, px: 2, fontWeight: 600 }}
          >
            <CurrencyExchangeIcon sx={{ fontSize: 16, mr: 1.5, color: theme.accent }} />
            Toplu Manuel Kur Gir…
          </MenuItem>
        )}
      </Menu>

      {/* 💱 Toplu Manuel Kur — seçili ithal satırlarına aynı kuru uygular */}
      <Dialog open={topluKurOpen} onClose={()=> setTopluKurOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Toplu Manuel Kur</DialogTitle>
        <DialogContent>
          <Typography variant="caption" sx={{ color: '#64748b', display: 'block', mb: 2 }}>
            Seçili <b>{selectionModel.length}</b> ithal satırına uygulanacak. TL tutarları
            bu kurdan yeniden hesaplanır; FOB $ değerleri değişmez.
          </Typography>
          <TextField
            type="number" size="small" label="Kur (1 döviz = ? TL)" fullWidth autoFocus
            value={topluKur} onChange={(e)=> setTopluKur(e.target.value)}
            inputProps={{ step: '0.0001', min: '0' }}
            helperText="Makinenin alım tarihindeki kuru bilmiyorsanız kendi belirlediğiniz kuru girin"
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={()=> setTopluKurOpen(false)} color="inherit">İptal</Button>
          <Button
            variant="contained"
            disabled={selectionModel.length === 0 || !(Number(topluKur) > 0)}
            onClick={()=> {
              const kur = Number(topluKur);
              const secili = new Set(selectionModel.map(String));
              setIthalRows((satirlar) => satirlar.map((r) => {
                if (!secili.has(String(r.id))) return r;
                // Kur 1 döviz = ? TL: dövizli toplama uygulanır; $ tutarı değişmez (EUR tutarı dolar yazılmaz)
                return calcIthal({ ...r, kurManuel: true, kurManuelDeger: kur, tlManuel: false }, ['kurManuel', 'kurManuelDeger']);
              }));
              setTopluKurOpen(false);
              openToast('success', `${selectionModel.length} satıra ${kur} kuru uygulandı — kaydetmeyi unutmayın`);
            }}
          >
            Uygula ({selectionModel.length})
          </Button>
        </DialogActions>
      </Dialog>

      {/* 📅 Toplu Tarih / Durum — madde 10 */}
      <Dialog open={topluOpen} onClose={()=> setTopluOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>
          Toplu Tarih / Durum
        </DialogTitle>
        <DialogContent>
          <Typography variant="caption" sx={{ color: '#64748b', display: 'block', mb: 2 }}>
            Seçili <b>{selectionModel.length}</b> satıra uygulanacak. Tarih boş bırakılırsa bugünün
            tarihi yazılır.
          </Typography>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <TextField
              select size="small" label="İşlem" fullWidth
              value={topluIslem} onChange={(e)=> setTopluIslem(e.target.value)}
            >
              <MenuItem value="talep">Talep (bakanlığa gönderildi)</MenuItem>
              <MenuItem value="onay">Onay</MenuItem>
              <MenuItem value="kismi_onay">Kısmi Onay</MenuItem>
              <MenuItem value="red">Red</MenuItem>
            </TextField>
            <TextField
              type="date" size="small" label="Tarih" fullWidth
              InputLabelProps={{ shrink: true }}
              onPaste={createDatePasteHandler(setTopluTarih)}
              value={topluTarih} onChange={(e)=> setTopluTarih(e.target.value)}
            />
            {topluIslem === 'kismi_onay' && (
              <TextField
                type="number" size="small" label="Onaylanan Adet" fullWidth
                value={topluAdet} onChange={(e)=> setTopluAdet(Number(e.target.value) || 0)}
                helperText="Seçili tüm satırlara aynı adet yazılır"
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={()=> setTopluOpen(false)} color="inherit">İptal</Button>
          <Button variant="contained" onClick={topluUygula} disabled={selectionModel.length === 0}>
            Uygula ({selectionModel.length})
          </Button>
        </DialogActions>
      </Dialog>

      {/* Sütun görünürlük menüsü */}
      <Menu open={!!columnsAnchor} anchorEl={columnsAnchor} onClose={()=> setColumnsAnchor(null)}>
        {['gtipAciklama'].map((key)=> (
          <MenuItem key={key} onClick={()=> setColumnVisibilityModel(m=> ({ ...m, [key]: !m[key] }))}>
            <input type="checkbox" checked={!columnVisibilityModel[key]===false ? !columnVisibilityModel[key] : !columnVisibilityModel[key]} readOnly style={{ marginRight: 8 }} /> {key}
          </MenuItem>
        ))}
      </Menu>

      <FileUpload open={uploadOpen} onClose={closeUpload} onUploadComplete={handleUploadComplete} currentPath={`makine-yonetimi/${selectedTesvik?._id || 'global'}/${tab}/${uploadRowId||''}`} />

      {/* Sağ tık menüsü */}
      <Menu open={!!contextAnchor} anchorEl={contextAnchor} onClose={()=>{setContextAnchor(null); setContextRow(null);}}>
        <MenuItem onClick={()=>{ setContextAnchor(null); if (contextRow) setRowClipboard(contextRow); }}>Kopyala</MenuItem>
        <MenuItem onClick={()=>{ setContextAnchor(null); if (!contextRow || !rowClipboard) return; if (tab==='yerli') setYerliRows(rows=>{ const idx = rows.findIndex(r=> r.id===contextRow.id); const insert = { ...rowClipboard, id: Math.random().toString(36).slice(2) }; return [...rows.slice(0, idx+1), insert, ...rows.slice(idx+1)]; }); else setIthalRows(rows=>{ const idx = rows.findIndex(r=> r.id===contextRow.id); const insert = { ...rowClipboard, id: Math.random().toString(36).slice(2) }; return [...rows.slice(0, idx+1), insert, ...rows.slice(idx+1)]; }); }}>Yapıştır (Altına)</MenuItem>
        <MenuItem onClick={()=>{ setContextAnchor(null); if (contextRow) delRow(contextRow.id); }}>Sil</MenuItem>
      </Menu>

      {/* Kısmi Onay Dialog */}
      <Dialog open={partialOpen} onClose={()=> setPartialOpen(false)}>
        <DialogTitle>Kısmi Onay</DialogTitle>
        <DialogContent>
          <TextField autoFocus label="Onaylanacak Adet" type="number" value={partialQty} onChange={(e)=> setPartialQty(parseInt(e.target.value||'0',10))} sx={{ mt: 1 }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={()=> setPartialOpen(false)}>İptal</Button>
          <Button variant="contained" onClick={async()=>{ setPartialOpen(false); await handleBulkKarar('kismi_onay', partialQty); }}>Uygula</Button>
        </DialogActions>
      </Dialog>

      {/* 🛎️ Toast */}
      <Snackbar open={toast.open} autoHideDuration={3500} onClose={closeToast} anchorOrigin={{ vertical:'bottom', horizontal:'right' }}>
        <Alert onClose={closeToast} severity={toast.severity} sx={{ width: '100%' }}>
          {toast.message}
        </Alert>
      </Snackbar>

      {/* 🆕 Revize Metası Dialog */}
      <Dialog open={metaOpen} onClose={()=> setMetaOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Revize Metası (ETUYS)</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField label="Talep No" size="small" value={metaForm.talepNo} onChange={(e)=> setMetaForm(v=>({ ...v, talepNo:e.target.value }))} />
            <Stack direction="row" spacing={1}>
              <TextField label="Belge No" size="small" value={metaForm.belgeNo} onChange={(e)=> setMetaForm(v=>({ ...v, belgeNo:e.target.value }))} sx={{ flex:1 }} />
              <TextField label="Belge Id" size="small" value={metaForm.belgeId} onChange={(e)=> setMetaForm(v=>({ ...v, belgeId:e.target.value }))} sx={{ flex:1 }} />
            </Stack>
            <TextField label="Başvuru Tarihi" type="date" size="small" InputLabelProps={{ shrink:true }} value={metaForm.basvuruTarihi} onChange={(e)=> setMetaForm(v=>({ ...v, basvuruTarihi:e.target.value }))} />
            <Select size="small" value={metaForm.odemeTalebi||''} onChange={(e)=> setMetaForm(v=>({ ...v, odemeTalebi:e.target.value }))} displayEmpty>
              <MenuItem value=""><em>Ödeme Talebi</em></MenuItem>
              <MenuItem value="firma">Firma</MenuItem>
              <MenuItem value="danisman">Danışman</MenuItem>
            </Select>
            <TextField label="Ret Sebebi" size="small" value={metaForm.retSebebi} onChange={(e)=> setMetaForm(v=>({ ...v, retSebebi:e.target.value }))} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={()=> setMetaOpen(false)}>Kapat</Button>
          <Button variant="contained" onClick={saveMeta}>Kaydet</Button>
        </DialogActions>
      </Dialog>

      {/* 🗂️ Dosyalar Görüntüle */}
      <Dialog open={filesOpen} onClose={()=> setFilesOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Dosyalar — {filesPath}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1}>
            {filesList.map((f, idx)=> (
              <Stack key={idx} direction="row" spacing={1} alignItems="center">
                <Chip size="small" label={(f.size||0).toLocaleString('tr-TR') + ' B'} />
                <Box sx={{ flex:1 }}>{f.name}</Box>
                <Button size="small" onClick={()=> window.open(`/uploads/files/${filesPath}/${f.name}`,'_blank')}>Önizle</Button>
                <Button size="small" onClick={()=>{ const a=document.createElement('a'); a.href=`/uploads/files/${filesPath}/${f.name}`; a.download=f.name; a.click(); }}>İndir</Button>
              </Stack>
            ))}
            {filesList.length===0 && <Box sx={{ color:'text.secondary' }}>Kayıt yok</Box>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={()=> setFilesOpen(false)}>Kapat</Button>
        </DialogActions>
      </Dialog>

      {/* Favoriler menüsü */}
      <Menu open={!!favAnchor} anchorEl={favAnchor} onClose={closeFavMenu}>
        {(() => {
          const key = getFavKey(favType||'gtip');
          const list = loadFav(key);
          return (
            <Box>
              {list.length === 0 && <MenuItem disabled>Favori yok</MenuItem>}
              {list.map((it, idx) => (
                <MenuItem key={`${it.kod}-${idx}`} onClick={()=>{
                  if (!favRowId) return;
                  if (favType==='gtip') {
                    tab==='yerli' ? updateYerli(favRowId, { gtipKodu: it.kod, gtipAciklama: it.aciklama }) : updateIthal(favRowId, { gtipKodu: it.kod, gtipAciklama: it.aciklama });
                  } else if (favType==='unit') {
                    tab==='yerli' ? updateYerli(favRowId, { birim: it.kod }) : updateIthal(favRowId, { birim: it.kod });
                  } else if (favType==='currency') {
                    updateIthal(favRowId, { doviz: it.kod });
                  }
                  closeFavMenu();
                }}>
                  <StarIcon fontSize="small" sx={{ mr: 1 }} /> {it.kod} — {it.aciklama}
                </MenuItem>
              ))}
              <MenuItem onClick={()=>{ // aktif satırın değerini favoriye ekle
                if (!favRowId) return;
                const list = tab==='yerli' ? yerliRows : ithalRows;
                const row = list.find(r => r.id === favRowId);
                if (!row) return;
                if (favType==='gtip' && row.gtipKodu) addFavorite('gtip', { kod: row.gtipKodu, aciklama: row.gtipAciklama });
                if (favType==='unit' && row.birim) addFavorite('unit', { kod: row.birim, aciklama: '' });
                if (favType==='currency' && row.doviz) addFavorite('currency', { kod: row.doviz, aciklama: '' });
                closeFavMenu();
              }}>
                <StarBorderIcon fontSize="small" sx={{ mr: 1 }} /> Aktif değeri favorilere ekle
              </MenuItem>
            </Box>
          );
        })()}
      </Menu>

      {/* Şablon menüsü */}
      <Menu open={!!tplAnchor} anchorEl={tplAnchor} onClose={()=> setTplAnchor(null)}>
        <MenuItem disabled>Şablondan ekle</MenuItem>
        {(tab==='yerli' ? templatesYerli : templatesIthal).slice(0,10).map((tpl, idx) => (
          <MenuItem key={idx} onClick={()=> { insertTemplate(tpl); setTplAnchor(null); }}>
            <BookmarksIcon fontSize="small" sx={{ mr: 1 }} /> {(tpl.adi||tpl.gtipKodu||'Şablon')}
          </MenuItem>
        ))}
        <MenuItem onClick={()=> { setTplAnchor(null); saveTemplate(); }}>Aktif satırı şablona kaydet</MenuItem>
      </Menu>

      {/* Dosya önizleme dialog */}
      <Dialog open={previewOpen} onClose={()=> setPreviewOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>Önizleme</DialogTitle>
        <DialogContent dividers>
          {previewUrl && (/\.png$|\.jpg$|\.jpeg$|\.gif$/i.test(previewUrl) ? (
            <img src={previewUrl} alt="preview" style={{ maxWidth: '100%' }} />
          ) : (
            <iframe src={previewUrl} title="preview" style={{ width: '100%', height: 480, border: 0 }} />
          ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={()=> setPreviewOpen(false)}>Kapat</Button>
        </DialogActions>
      </Dialog>

      {/* 🆕 Eski Revizeye Dön Dialog */}
      <Dialog open={revertOpen} onClose={()=> setRevertOpen(false)}>
        <DialogTitle>Eski Revizeye Dön</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb:1 }}>Bir revize kaydı seç:</Typography>
          <Select size="small" fullWidth value={selectedRevizeId} onChange={(e)=> setSelectedRevizeId(e.target.value)} displayEmpty>
            <MenuItem value=""><em>Seçiniz</em></MenuItem>
            {revList.map(r => (
              <MenuItem key={r.revizeId} value={r.revizeId}>{new Date(r.revizeTarihi).toLocaleString('tr-TR')} — {r.revizeTuru?.toUpperCase()}</MenuItem>
            ))}
          </Select>
          <Typography variant="caption" color="text.secondary">Not: Geri dönüş yeni bir "revert" revizesi olarak kaydedilir.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={()=> setRevertOpen(false)}>İptal</Button>
          <Button variant="contained" disabled={!selectedRevizeId} onClick={async()=>{
            if (!selectedTesvik?._id || !selectedRevizeId) return;
            const res = await yeniTesvikService.revertMakineRevizyon(selectedTesvik._id, selectedRevizeId, 'Kullanıcı geri dönüşü');
            if (res?.makineListeleri) {
              const yerliRows = (res.makineListeleri.yerli||[]).map(r=>({ id:r.rowId||Math.random().toString(36).slice(2), ...r, gtipAciklama:r.gtipAciklamasi, adi:r.adiVeOzelligi, toplamTl:r.toplamTutariTl }));
              const ithalRows = (res.makineListeleri.ithal||[]).map(r=>({ id:r.rowId||Math.random().toString(36).slice(2), ...r, gtipAciklama:r.gtipAciklamasi, adi:r.adiVeOzelligi, doviz:r.gumrukDovizKodu, toplamUsd:r.toplamTutarFobUsd, toplamTl:r.toplamTutarFobTl, kurManuel:r.kurManuel||false, kurManuelDeger:r.kurManuelDeger||0 }));
              setYerliRows(yerliRows);
              setIthalRows(ithalRows);
              // 🐛 fix: revert sonrası localStorage güncellenmiyordu → sayfa yenilenince eski (revert edilmemiş) veri geri geliyordu
              saveLS(`mk_${selectedTesvik._id}_yerli`, yerliRows);
              saveLS(`mk_${selectedTesvik._id}_ithal`, ithalRows);
            }
            setRevertOpen(false);
            const list = await yeniTesvikService.listMakineRevizyonlari(selectedTesvik._id, { ozet: true }); setRevList(list.reverse());
            setIsReviseMode(true);
          }}>Geri Dön</Button>
        </DialogActions>
      </Dialog>

      {/* 📜 Revizyon Geçmişi Dialog — müşteri: kim hangi makineyi ekledi/sildi, hangi tarihte */}
      <Dialog open={revGecmisOpen} onClose={()=> setRevGecmisOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>
          <Stack direction="row" alignItems="center" spacing={1}>
            <HistoryIcon sx={{ color: theme.info }} />
            <Typography variant="h6">Revizyon Geçmişi</Typography>
          </Stack>
        </DialogTitle>
        <DialogContent dividers>
          {revGecmisList.length === 0 && <Typography variant="body2" color="text.secondary">Henüz revizyon kaydı yok.</Typography>}
          <Stack spacing={1.5}>
            {revGecmisList.map((r, i) => {
              const prev = revGecmisList[i - 1];
              const adMap = (list) => new Map((list || []).map(x => [String(x.adiVeOzelligi || '').toLowerCase().trim(), x]));
              const changes = [];
              if (prev) {
                for (const [listeAd, curArr, prevArr] of [['YERLİ', r.yerli, prev.yerli], ['İTHAL', r.ithal, prev.ithal]]) {
                  const cur = adMap(curArr); const prv = adMap(prevArr);
                  [...cur.keys()].filter(k => k && !prv.has(k)).forEach(k => changes.push({ liste: listeAd, tip: 'EKLENDİ', ad: cur.get(k).adiVeOzelligi }));
                  [...prv.keys()].filter(k => k && !cur.has(k)).forEach(k => changes.push({ liste: listeAd, tip: 'SİLİNDİ', ad: prv.get(k).adiVeOzelligi }));
                }
              }
              return (
                <Paper key={r.revizeId || i} variant="outlined" sx={{ p: 1.5 }}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                    <Chip size="small" label={(r.revizeTuru || 'revize').toUpperCase()} color={r.revizeTuru === 'revert' ? 'warning' : r.revizeTuru === 'final' ? 'success' : 'default'} sx={{ fontWeight: 700 }} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.revizeTarihi ? new Date(r.revizeTarihi).toLocaleString('tr-TR') : '-'}</Typography>
                    <Typography variant="caption" color="text.secondary">{r.yapanKullanici?.adSoyad || '-'}</Typography>
                    {r.aciklama && <Typography variant="caption" color="text.secondary">• {r.aciklama}</Typography>}
                  </Stack>
                  <Box sx={{ mt: 0.75 }}>
                    {!prev && (
                      <Typography variant="caption" color="text.secondary">
                        Başlangıç anı: {(r.yerli || []).length} yerli, {(r.ithal || []).length} ithal makine
                      </Typography>
                    )}
                    {prev && changes.length === 0 && (
                      <Typography variant="caption" color="text.secondary">Makine ekleme/silme yok (alan güncellemeleri yapılmış olabilir)</Typography>
                    )}
                    {changes.map((c, ci) => (
                      <Stack key={ci} direction="row" spacing={0.75} alignItems="center" sx={{ mt: 0.4 }}>
                        <Chip size="small" label={c.tip} color={c.tip === 'EKLENDİ' ? 'success' : 'error'} sx={{ height: 18, fontSize: '0.62rem', fontWeight: 700 }} />
                        <Chip size="small" variant="outlined" label={c.liste} sx={{ height: 18, fontSize: '0.62rem' }} />
                        <Typography variant="caption" noWrap>{c.ad}</Typography>
                      </Stack>
                    ))}
                  </Box>
                </Paper>
              );
            })}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={()=> setRevGecmisOpen(false)}>Kapat</Button>
        </DialogActions>
      </Dialog>

      {/* 🚀 ENTERPRISE: Batch Edit Dialog */}
      <Dialog open={batchEditOpen} onClose={() => setBatchEditOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ pb: 1 }}>
          <Stack direction="row" alignItems="center" spacing={1}>
            <BuildIcon sx={{ color: theme.accent }} />
            <Typography variant="h6" sx={{ fontWeight: 600 }}>Toplu Düzenleme</Typography>
            <Chip label={`${selectionModel.length} satır`} size="small" sx={{ ml: 'auto', bgcolor: theme.accentGlow, color: theme.accent }} />
          </Stack>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Seçili satırların belirli bir alanını toplu olarak güncelleyin.
            </Typography>
            <Select
              size="small"
              fullWidth
              value={batchEditField}
              onChange={(e) => setBatchEditField(e.target.value)}
              displayEmpty
            >
              <MenuItem value=""><em>Alan seçin...</em></MenuItem>
              {tab === 'yerli' ? (
                <>
                  <MenuItem value="makineId">Makine ID</MenuItem>
                  <MenuItem value="birim">Birim</MenuItem>
                  <MenuItem value="kdvIstisnasi">KDV İstisnası</MenuItem>
                  <MenuItem value="makineTechizatTipi">Makine Teçhizat Tipi</MenuItem>
                  <MenuItem value="finansalKiralamaMi">Finansal Kiralama</MenuItem>
                </>
              ) : (
                <>
                  <MenuItem value="makineId">Makine ID</MenuItem>
                  <MenuItem value="birim">Birim</MenuItem>
                  <MenuItem value="doviz">Döviz</MenuItem>
                  <MenuItem value="kullanilmisKod">Kullanılmış Makine</MenuItem>
                  <MenuItem value="makineTechizatTipi">Makine Teçhizat Tipi</MenuItem>
                  <MenuItem value="kdvMuafiyeti">KDV Muafiyeti</MenuItem>
                  <MenuItem value="gumrukVergisiMuafiyeti">Gümrük Vergisi Muafiyeti</MenuItem>
                </>
              )}
            </Select>
            {batchEditField && (
              <TextField
                size="small"
                fullWidth
                label="Yeni Değer"
                value={batchEditValue}
                onChange={(e) => setBatchEditValue(e.target.value)}
                placeholder={batchEditField === 'kdvIstisnasi' || batchEditField === 'kdvMuafiyeti' || batchEditField === 'gumrukVergisiMuafiyeti' ? 'EVET veya HAYIR' : 'Değer girin...'}
                helperText={batchEditField === 'makineId' ? 'Bakanlık portalından gelen makine kimliği' : ''}
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setBatchEditOpen(false)} sx={{ color: theme.text.secondary }}>İptal</Button>
          <Button 
            variant="contained" 
            disabled={!batchEditField || !batchEditValue}
            onClick={applyBatchEdit}
            sx={{ 
              background: theme.gradientSuccess,
              '&:hover': { background: theme.gradientSuccess, opacity: 0.9 }
            }}
          >
            Uygula ({selectionModel.length} satır)
          </Button>
        </DialogActions>
      </Dialog>

      {/* 🚀 ENTERPRISE: Quick Stats Dialog */}
      <Dialog open={quickStatsOpen} onClose={() => setQuickStatsOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ pb: 1 }}>
          <Stack direction="row" alignItems="center" spacing={1}>
            <TableViewIcon sx={{ color: theme.accent }} />
            <Typography variant="h6" sx={{ fontWeight: 600 }}>Hızlı İstatistikler</Typography>
          </Stack>
        </DialogTitle>
        <DialogContent dividers>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 2, mt: 1 }}>
            {/* Yerli Özet */}
            <Paper sx={{ p: 2, bgcolor: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.2)' }}>
              <Typography variant="subtitle2" sx={{ color: '#10b981', fontWeight: 600, mb: 1 }}>YERLİ MAKİNE</Typography>
              <Stack spacing={0.5}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam Kalem:</Typography>
                  <Typography variant="body2" fontWeight={600}>{yerliRows.length}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam Miktar:</Typography>
                  <Typography variant="body2" fontWeight={600}>{yerliRows.reduce((s, r) => s + numberOrZero(r.miktar), 0).toLocaleString('tr-TR')}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam Tutar:</Typography>
                  <Typography variant="body2" fontWeight={600} color="#10b981">{yerliToplamTl.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ₺</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Makine ID Eksik:</Typography>
                  <Typography variant="body2" fontWeight={600} color={yerliRows.filter(r => !r.makineId).length > 0 ? '#f59e0b' : '#10b981'}>
                    {yerliRows.filter(r => !r.makineId).length}
                  </Typography>
                </Box>
              </Stack>
            </Paper>

            {/* İthal Özet */}
            <Paper sx={{ p: 2, bgcolor: 'rgba(245, 158, 11, 0.05)', border: '1px solid rgba(245, 158, 11, 0.2)' }}>
              <Typography variant="subtitle2" sx={{ color: '#f59e0b', fontWeight: 600, mb: 1 }}>İTHAL MAKİNE</Typography>
              <Stack spacing={0.5}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam Kalem:</Typography>
                  <Typography variant="body2" fontWeight={600}>{ithalRows.length}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam Miktar:</Typography>
                  <Typography variant="body2" fontWeight={600}>{ithalRows.reduce((s, r) => s + numberOrZero(r.miktar), 0).toLocaleString('tr-TR')}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam FOB $:</Typography>
                  <Typography variant="body2" fontWeight={600} color="#f59e0b">${ithalToplamUsd.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam FOB TL:</Typography>
                  <Typography variant="body2" fontWeight={600}>{ithalToplamTl.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ₺</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Makine ID Eksik:</Typography>
                  <Typography variant="body2" fontWeight={600} color={ithalRows.filter(r => !r.makineId).length > 0 ? '#f59e0b' : '#10b981'}>
                    {ithalRows.filter(r => !r.makineId).length}
                  </Typography>
                </Box>
              </Stack>
            </Paper>

            {/* Genel Özet */}
            <Paper sx={{ p: 2, bgcolor: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
              <Typography variant="subtitle2" sx={{ color: '#3b82f6', fontWeight: 600, mb: 1 }}>GENEL ÖZET</Typography>
              <Stack spacing={0.5}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam Kalem:</Typography>
                  <Typography variant="body2" fontWeight={600}>{yerliRows.length + ithalRows.length}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Toplam Yatırım:</Typography>
                  <Typography variant="body2" fontWeight={600} color="#3b82f6">{(yerliToplamTl + ithalToplamTl).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ₺</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Revizyon Sayısı:</Typography>
                  <Typography variant="body2" fontWeight={600}>{revList.length}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Aktif Revize:</Typography>
                  <Typography variant="body2" fontWeight={600} color={isReviseStarted ? '#10b981' : '#94a3b8'}>
                    {isReviseStarted ? 'Evet' : 'Hayır'}
                  </Typography>
                </Box>
              </Stack>
            </Paper>

            {/* Veri Kalitesi */}
            <Paper sx={{ p: 2, bgcolor: 'rgba(139, 92, 246, 0.05)', border: '1px solid rgba(139, 92, 246, 0.2)' }}>
              <Typography variant="subtitle2" sx={{ color: '#8b5cf6', fontWeight: 600, mb: 1 }}>VERİ KALİTESİ</Typography>
              <Stack spacing={0.5}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">GTIP Eksik:</Typography>
                  <Typography variant="body2" fontWeight={600} color={[...yerliRows, ...ithalRows].filter(r => !r.gtipKodu).length > 0 ? '#ef4444' : '#10b981'}>
                    {[...yerliRows, ...ithalRows].filter(r => !r.gtipKodu).length}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Birim Eksik:</Typography>
                  <Typography variant="body2" fontWeight={600} color={[...yerliRows, ...ithalRows].filter(r => !r.birim).length > 0 ? '#ef4444' : '#10b981'}>
                    {[...yerliRows, ...ithalRows].filter(r => !r.birim).length}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Sıfır Miktarlı:</Typography>
                  <Typography variant="body2" fontWeight={600} color={[...yerliRows, ...ithalRows].filter(r => !numberOrZero(r.miktar)).length > 0 ? '#f59e0b' : '#10b981'}>
                    {[...yerliRows, ...ithalRows].filter(r => !numberOrZero(r.miktar)).length}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Tamamlılık:</Typography>
                  <Typography variant="body2" fontWeight={600} color="#8b5cf6">
                    {(() => {
                      const total = yerliRows.length + ithalRows.length;
                      if (total === 0) return '-%';
                      const complete = [...yerliRows, ...ithalRows].filter(r => r.gtipKodu && r.adi && r.birim && numberOrZero(r.miktar) > 0).length;
                      return `%${Math.round((complete / total) * 100)}`;
                    })()}
                  </Typography>
                </Box>
              </Stack>
            </Paper>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setQuickStatsOpen(false)} variant="contained" sx={{ background: theme.gradient }}>Kapat</Button>
        </DialogActions>
      </Dialog>

      {/* 🗑️ Silinen Satırlar Dialog */}
      <Dialog open={deletedOpen} onClose={()=> setDeletedOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>Silinen Satırlar (revize sürecinde)</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1}>
            {deletedRows.map((it, idx)=> (
              <Stack key={idx} direction="row" spacing={1} alignItems="center">
                <Chip size="small" label={it.type.toUpperCase()} />
                <Chip size="small" label={`#${it.row.siraNo||0}`} />
                <Box sx={{ flex:1 }}>{`${it.row.gtipKodu||''} — ${it.row.adi||it.row.adiVeOzelligi||''}`}</Box>
                <Box sx={{ color:'text.secondary' }}>{new Date(it.date).toLocaleString('tr-TR')}</Box>
              </Stack>
            ))}
            {deletedRows.length===0 && <Box sx={{ color:'text.secondary' }}>Kayıt yok</Box>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={()=> setDeletedOpen(false)}>Kapat</Button>
        </DialogActions>
      </Dialog>

      {/* Manuel Kur Dialog */}
      <Dialog open={manuelKurDialogOpen} onClose={() => setManuelKurDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ bgcolor: 'primary.light', color: 'primary.main' }}>
          <Stack direction="row" alignItems="center" spacing={1}>
            <CurrencyExchangeIcon />
            <Typography variant="h6">Manuel Döviz Kuru Girişi</Typography>
          </Stack>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={3} sx={{ mt: 2 }}>
            <Alert severity="info" sx={{ '& .MuiAlert-message': { width: '100%' } }}>
              <Stack spacing={1}>
                <Typography variant="subtitle2">
                  {manuelKurEditingRow?.doviz} için manuel kur belirleyebilirsiniz
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Otomatik kur yerine girdiğiniz değer kullanılacaktır
                </Typography>
              </Stack>
            </Alert>
            
            <Stack spacing={2}>
              <TextField
                label={`${manuelKurEditingRow?.doviz || 'USD'} / TL Kuru`}
                type="number"
                fullWidth
                size="large"
                value={manuelKurEditingRow?.kurManuelDeger || ''}
                onChange={(e) => {
                  const value = e.target.value;
                  setManuelKurEditingRow(prev => ({ ...prev, kurManuelDeger: value, kurManuel: true }));
                }}
                inputProps={{ step: 0.0001, min: 0 }}
                placeholder="0.0000"
                helperText={`1 ${manuelKurEditingRow?.doviz || 'USD'} = ? TL`}
                InputProps={{
                  startAdornment: <Typography sx={{ mr: 1 }}>₺</Typography>,
                }}
                sx={{ 
                  '& input': { 
                    fontSize: '1.25rem',
                    fontWeight: 'bold' 
                  }
                }}
              />
              
              {manuelKurEditingRow?.kurManuelDeger > 0 && (
                <Paper variant="outlined" sx={{ p: 2, bgcolor: 'grey.50' }}>
                  <Stack spacing={1}>
                    <Typography variant="caption" color="text.secondary">
                      Hesaplanan Değerler:
                    </Typography>
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="body2">
                        Miktar: {manuelKurEditingRow?.miktar || 0} {birimEtiketi(manuelKurEditingRow?.birim, manuelKurEditingRow?.birimAciklamasi) || 'ADET'}
                      </Typography>
                      <Typography variant="body2" fontWeight="bold">
                        x {manuelKurEditingRow?.birimFiyatiFob || 0} {manuelKurEditingRow?.doviz}
                      </Typography>
                    </Stack>
                    <Divider />
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="body2">
                        Toplam FOB:
                      </Typography>
                      <Typography variant="body2" fontWeight="bold" color="primary">
                        {((manuelKurEditingRow?.miktar || 0) * (manuelKurEditingRow?.birimFiyatiFob || 0)).toLocaleString('tr-TR')} {manuelKurEditingRow?.doviz}
                      </Typography>
                    </Stack>
                    <Stack direction="row" justifyContent="space-between">
                      <Typography variant="body2">
                        TL Karşılığı:
                      </Typography>
                      <Typography variant="body1" fontWeight="bold" color="success.main">
                        ₺{((manuelKurEditingRow?.miktar || 0) * (manuelKurEditingRow?.birimFiyatiFob || 0) * (parseFloat(manuelKurEditingRow?.kurManuelDeger) || 0)).toLocaleString('tr-TR')}
                      </Typography>
                    </Stack>
                  </Stack>
                </Paper>
              )}
              
              <FormControlLabel
                control={
                  <Checkbox
                    checked={!!manuelKurEditingRow?.kurManuel}
                    onChange={(e) => {
                      setManuelKurEditingRow(prev => ({ ...prev, kurManuel: e.target.checked }));
                    }}
                  />
                }
                label={
                  <Stack>
                    <Typography variant="body2">Manuel kuru kullan</Typography>
                    <Typography variant="caption" color="text.secondary">
                      İşaretlenmezse otomatik kur kullanılır
                    </Typography>
                  </Stack>
                }
              />
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2, bgcolor: 'grey.50' }}>
          <Button onClick={() => {
            setManuelKurEditingRow(null);
            setManuelKurDialogOpen(false);
          }}>
            İptal
          </Button>
          <Button 
            variant="contained" 
            size="large"
            startIcon={<CheckIcon />}
            onClick={() => {
              if (manuelKurEditingRow) {
                updateIthal(manuelKurEditingRow.id, {
                  kurManuel: manuelKurEditingRow.kurManuel,
                  kurManuelDeger: manuelKurEditingRow.kurManuelDeger,
                  tlManuel: false
                });
              }
              setManuelKurDialogOpen(false);
            }}
            disabled={!manuelKurEditingRow?.kurManuelDeger || parseFloat(manuelKurEditingRow.kurManuelDeger) <= 0}
          >
            Kuru Uygula
          </Button>
        </DialogActions>
      </Dialog>

      {/* 🚀 ENTERPRISE: Keyboard Shortcuts Help Dialog */}
      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ pb: 1, borderBottom: `1px solid ${theme.border}` }}>
          <Stack direction="row" alignItems="center" spacing={1}>
            <Box sx={{ 
              width: 32, 
              height: 32,  
              bgcolor: theme.accentGlow, 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              color: theme.accent,
              fontWeight: 700,
              fontSize: '0.9rem'
            }}>
              ?
            </Box>
            <Typography variant="h6" sx={{ fontWeight: 600 }}>Klavye Kısayolları</Typography>
          </Stack>
        </DialogTitle>
        <DialogContent sx={{ p: 0 }}>
          <Box sx={{ p: 2 }}>
            <Typography variant="subtitle2" sx={{ color: theme.accent, fontWeight: 600, mb: 1 }}>GENEL</Typography>
            <Stack spacing={0.5} sx={{ mb: 2 }}>
              {[
                { keys: '?', desc: 'Yardım menüsünü aç' },
                { keys: 'Ctrl + S', desc: 'Değişiklikleri kaydet' },
                { keys: 'Ctrl + I', desc: 'İstatistikleri göster' },
                { keys: 'Ctrl + 1', desc: 'Yerli sekmesine geç' },
                { keys: 'Ctrl + 2', desc: 'İthal sekmesine geç' },
                { keys: 'Escape', desc: 'Seçimi temizle' },
              ].map((item, idx) => (
                <Box key={idx} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <Box sx={{ 
                    minWidth: 90, 
                    px: 1, 
                    py: 0.25, 
                    bgcolor: '#f1f5f9',  
                    fontFamily: 'monospace', 
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: '#475569',
                    textAlign: 'center'
                  }}>
                    {item.keys}
                  </Box>
                  <Typography variant="body2" color="text.secondary">{item.desc}</Typography>
                </Box>
              ))}
            </Stack>

            <Typography variant="subtitle2" sx={{ color: '#10b981', fontWeight: 600, mb: 1 }}>SATIR İŞLEMLERİ</Typography>
            <Stack spacing={0.5} sx={{ mb: 2 }}>
              {[
                { keys: 'Ctrl + Enter', desc: 'Yeni satır ekle (revize modunda)' },
                { keys: 'Ctrl + A', desc: 'Tüm satırları seç' },
                { keys: 'Ctrl + C', desc: 'Seçili satırı kopyala' },
                { keys: 'Ctrl + V', desc: 'Satırı yapıştır' },
                { keys: 'Delete', desc: 'Seçili satırları sil' },
              ].map((item, idx) => (
                <Box key={idx} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <Box sx={{ 
                    minWidth: 90, 
                    px: 1, 
                    py: 0.25, 
                    bgcolor: 'rgba(16, 185, 129, 0.1)',  
                    fontFamily: 'monospace', 
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: '#10b981',
                    textAlign: 'center'
                  }}>
                    {item.keys}
                  </Box>
                  <Typography variant="body2" color="text.secondary">{item.desc}</Typography>
                </Box>
              ))}
            </Stack>

            <Typography variant="subtitle2" sx={{ color: '#f59e0b', fontWeight: 600, mb: 1 }}>TOPLU İŞLEMLER</Typography>
            <Stack spacing={0.5}>
              {[
                { keys: 'Ctrl + B', desc: 'Toplu düzenleme (seçim varsa)' },
              ].map((item, idx) => (
                <Box key={idx} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <Box sx={{ 
                    minWidth: 90, 
                    px: 1, 
                    py: 0.25, 
                    bgcolor: 'rgba(245, 158, 11, 0.1)',  
                    fontFamily: 'monospace', 
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: '#f59e0b',
                    textAlign: 'center'
                  }}>
                    {item.keys}
                  </Box>
                  <Typography variant="body2" color="text.secondary">{item.desc}</Typography>
                </Box>
              ))}
            </Stack>
          </Box>
          
          <Box sx={{ p: 2, bgcolor: '#f8fafc', borderTop: `1px solid ${theme.border}` }}>
            <Typography variant="caption" color="text.secondary">
              <strong>İpucu:</strong> Revize modunda düzenleme yapabilirsiniz. Değişikliklerinizi kaydetmek için <strong>Ctrl+S</strong> kullanın veya "Bitir" butonuna tıklayın.
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setHelpOpen(false)} variant="contained" sx={{ background: theme.gradient }}>Anladım</Button>
        </DialogActions>
      </Dialog>

      {/* Çift tıklanan makinenin Ekipman Takip satırı; İşlem düğmesi süreç penceresini açar */}
      {surecSatiri && (
        <EkipmanSatiri
          {...surecSatiri}
          onKapat={() => setSurecSatiri(null)}
          onIslem={() => setSurecHedefi(surecSatiri)}
        />
      )}

      {/* Ekipman Takip İşlem penceresi (fatura kalemleri dahil) */}
      <MakineDetailModal
        open={!!surecHedefi}
        target={surecHedefi}
        onClose={() => setSurecHedefi(null)}
        onChanged={() => { if (selectedTesvik?._id) loadMakineData(selectedTesvik._id); }}
      />
    </Box>
  );
};

export default MakineYonetimi;


