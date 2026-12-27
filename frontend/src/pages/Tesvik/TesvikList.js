// 🏆 TEŞVIK LIST - ENTERPRISE EDITION
// Excel benzeri liste görünümü + advanced filtering
// Renk kodlaması + bulk operations

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Box,
  Container,
  Typography,
  Card,
  CardContent,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Paper,
  Chip,
  IconButton,
  TextField,
  MenuItem,
  Grid,
  Pagination,
  Alert,
  Skeleton,
  InputAdornment,
  Tooltip,
  Avatar,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  DialogContentText,
  ToggleButton,
  ToggleButtonGroup
} from '@mui/material';
import {
  Search as SearchIcon,
  Visibility as VisibilityIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  EmojiEvents as EmojiEventsIcon,
  Add as AddIcon,

  TableView as TableViewIcon,
  History as HistoryIcon,
  DoneAll as DoneAllIcon,
  Inventory2 as ArchiveIcon
} from '@mui/icons-material';
import Header from '../../components/Layout/Header';
import Sidebar from '../../components/Layout/Sidebar';
import { useAuth } from '../../contexts/AuthContext';
import axios from '../../utils/axios';
import { BELGE_DURUM_SECENEKLERI } from '../../utils/belgeDurum';
import BelgeDurumSecici from '../../components/Tesvik/BelgeDurumSecici';
import SayfaBoyutuSecici from '../../components/Tesvik/SayfaBoyutuSecici';
import UstKaydirmaCubugu from '../../components/common/UstKaydirmaCubugu';
import useTesvikListeGorunumu from '../../hooks/useTesvikListeGorunumu';

// Aynı belge numarası birden çok kayıtta bulunabilir. Silme hedefi sadece
// seçilen satırın sistemi ve kayıt kimliğiyle belirlenir.
const silmeAdresi = (tesvik) => {
  if (typeof tesvik?._id !== 'string' || !/^[\w-]+$/.test(tesvik._id)) return null;
  if (tesvik.sistem === 'Yeni') return `/yeni-tesvik/${tesvik._id}`;
  if (tesvik.sistem === 'Eski') return `/tesvik/${tesvik._id}`;
  return null;
};

const TesvikList = () => {
  const { user } = useAuth();
  const silmeYetkisi = user?.rol === 'admin' || user?.yetkiler?.belgeSil;
  
  // 📊 State Management
  const [sidebarOpen, setSidebarOpen] = useState(false); // yalnız mobil çekmece
  const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);
  const [loading, setLoading] = useState(true);
  const [islemYukleniyor, setIslemYukleniyor] = useState(false);
  const yukleniyor = loading || islemYukleniyor;
  const [error, setError] = useState(null);
  const {
    filters, sistemFiltre, siralama, sayfa, sayfaBoyutu, anaAlanRef, tabloRef,
    filtreleriGuncelle, siralamayaGec, sistemeGec, sayfayaGec, sayfaBoyutunuDegistir, listedenGit
  } = useTesvikListeGorunumu(loading, true);
  const arsivModu = filters.arsiv === '1';
  const sonListeIstegi = useRef(0);
  const [yenilemeSayaci, setYenilemeSayaci] = useState(0);
  const listeyiYenile = () => setYenilemeSayaci((onceki) => onceki + 1);
  
  // 📋 Data States
  const [tesvikler, setTesvikler] = useState([]);
  const [pagination, setPagination] = useState({
    currentPage: sayfa,
    totalPages: 1,
    totalCount: 0
  });
  
  // 🗑️ Delete Dialog States
  const [deleteDialog, setDeleteDialog] = useState({
    open: false,
    tesvik: null,
    loading: false
  });

  // 📝 Revizyon Dialog States
  const [revizyonDialog, setRevizyonDialog] = useState({
    open: false,
    tesvik: null,
    loading: false,
    form: {
      revizyonSebebi: '',
      yeniDurum: '',
      kullaniciNotu: ''
    }
  });
  
  // 📝 Revizyon İşlemleri
  const handleRevizyonClick = (tesvik) => {
    // Liste modali yerine detay sayfasına git ve revizyon modalini otomatik aç
    listedenGit(`/tesvik/${tesvik._id}?revizyon=1`);
  };

  const handleRevizyonClose = () => {
    setRevizyonDialog({
      open: false,
      tesvik: null,
      loading: false,
      form: {
        revizyonSebebi: '',
        yeniDurum: '',
        kullaniciNotu: ''
      }
    });
  };

  const handleRevizyonSubmit = async () => {
    try {
      setRevizyonDialog(prev => ({ ...prev, loading: true }));
      
      const response = await axios.post(`/tesvik/${revizyonDialog.tesvik._id}/revizyon`, {
        revizyonSebebi: revizyonDialog.form.revizyonSebebi,
        kullaniciNotu: revizyonDialog.form.kullaniciNotu
      });
      
      if (response.data.success) {
        // Başarılı mesajı
        alert('Revizyon başarıyla eklendi! Düzenleme sayfasına yönlendiriliyorsunuz...');
        
        // Dialog'u kapat
        handleRevizyonClose();
        
        // Düzenleme sayfasına yönlendir
        listedenGit(`/tesvik/${revizyonDialog.tesvik._id}/duzenle`);
      }
    } catch (error) {
      console.error('❌ Revizyon ekleme hatası:', error);
      alert('Revizyon eklenirken hata oluştu. Lütfen tekrar deneyin.');
    } finally {
      setRevizyonDialog(prev => ({ ...prev, loading: false }));
    }
  };

  // 📱 Responsive Handling
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      if (mobile) setSidebarOpen(false);
      else setSidebarOpen(true);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // 📊 Teşvik Verilerini Yükle
  const loadTesvikler = useCallback(async () => {
    const istek = ++sonListeIstegi.current;
    let sayfaDegisti = false;
    try {
      setLoading(true);
      setError(null);

      const aramaTerimi = (filters.search || '').trim();
      let response;
      let varsayilanSistem = 'Eski';
      if (aramaTerimi.length >= 2) {
        // 🔎 Firma araması: firmanın hem eski (Teşvik) hem yeni (Yeni Teşvik) belgelerini birlikte getir
        response = await axios.get('/tesvik/birlesik-arama', {
          params: {
            q: aramaTerimi, il: filters.il || undefined, sistem: sistemFiltre || undefined,
            sureDurumu: filters.sureDurumu || undefined, durum: filters.durum || undefined, arsiv: filters.arsiv,
            sayfa, limit: sayfaBoyutu, siraBy: siralama.alan, siraSekli: siralama.yon
          }
        });
        varsayilanSistem = '';
      } else if (sistemFiltre === 'Yeni') {
        // müşteri: "Yeni" filtresi arama yokken de çalışsın (eskiden boş dönüyordu)
        const params = new URLSearchParams({ sayfa, limit: sayfaBoyutu, ...filters, siraBy: siralama.alan, siraSekli: siralama.yon });
        response = await axios.get(`/yeni-tesvik?${params}`);
        varsayilanSistem = 'Yeni';
      } else {
        const params = new URLSearchParams({
          sayfa,
          limit: sayfaBoyutu,
          ...filters, siraBy: siralama.alan, siraSekli: siralama.yon
        });
        response = await axios.get(`/tesvik?${params}`);
      }

      if (istek !== sonListeIstegi.current) return;
      if (response.data.success) {
        const sonSayfa = Math.max(1, response.data.data.pagination.totalPages);
        if (sayfa > sonSayfa) {
          sayfaDegisti = true;
          sayfayaGec(sonSayfa);
          return;
        }
        const gelen = response.data.data.tesvikler || [];
        setTesvikler(varsayilanSistem ? gelen.map(t => ({ ...t, sistem: t.sistem || varsayilanSistem })) : gelen);
        setPagination(response.data.data.pagination);
      } else {
        setError('Teşvikler yüklenemedi');
      }
    } catch (error) {
      if (istek !== sonListeIstegi.current) return;
      console.error('🚨 Teşvik list hatası:', error);
      setError('Veriler yüklenirken hata oluştu');
    } finally {
      if (istek === sonListeIstegi.current && !sayfaDegisti) setLoading(false);
    }
  }, [filters, sistemFiltre, siralama, sayfa, sayfaBoyutu, sayfayaGec]);

  useEffect(() => {
    loadTesvikler();
    return () => { sonListeIstegi.current += 1; };
  }, [loadTesvikler, yenilemeSayaci]);

  // 🗑️ SİLME FONKSİYONLARI
  const handleDeleteClick = (tesvik) => {
    setDeleteDialog({
      open: true,
      tesvik: tesvik,
      loading: false
    });
  };

  const handleDeleteCancel = () => {
    setDeleteDialog({
      open: false,
      tesvik: null,
      loading: false
    });
  };

  const handleDeleteConfirm = async () => {
    const adres = silmeAdresi(deleteDialog.tesvik);
    if (!silmeYetkisi || !adres || deleteDialog.loading) return;

    setDeleteDialog(prev => ({ ...prev, loading: true, error: null }));
    try {
      const { data } = await axios.delete(adres);
      if (!data?.success) {
        setDeleteDialog(prev => ({ ...prev, loading: false, error: data?.message || 'Teşvik silinemedi' }));
        return;
      }
      handleDeleteCancel();
      listeyiYenile();
    } catch (error) {
      setDeleteDialog(prev => ({
        ...prev, loading: false, error: error.response?.data?.message || 'Teşvik silinirken hata oluştu'
      }));
    }
  };

  const handleFilterChange = (field, value) => {
    filtreleriGuncelle({ [field]: value });
  };

  const handlePageChange = (event, newPage) => {
    sayfayaGec(newPage);
  };

  // ✅ Taslak belgeleri toplu 'Onaylandı' yap
  // (müşteri: "'Tümünü onaylandı yap' sadece taslakları onaylandı yapsın" — kapandı/süreçteki belgelere dokunulmaz)
  const handleTumunuOnayla = async () => {
    if (!window.confirm('Sadece "Taslak" durumundaki belgeler "Onaylandı" yapılacak.\nKapanmış, iptal edilmiş ve süreçte olan belgelere dokunulmayacak.\n\nDevam edilsin mi?')) return;
    try {
      setIslemYukleniyor(true);
      const res = await axios.patch('/tesvik/bulk-durum', { tumu: true, yeniDurum: 'onaylandi', aciklama: 'Toplu onay' });
      if (res?.data?.success) {
        sayfayaGec(1);
        listeyiYenile();
        alert(res.data.message || 'Belgeler onaylandı.');
      }
    } catch (error) {
      console.error('Toplu onay hatası:', error);
      alert('Toplu onay başarısız: ' + (error.response?.data?.message || error.message));
    } finally {
      setIslemYukleniyor(false);
    }
  };

  // 🔧 YENİ EKLENDİ - Toplu Excel Export Handler
  const handleBulkExcelExport = async () => {
    try {
      setIslemYukleniyor(true);
      console.log('📊 Toplu Excel export başlatılıyor...');
      
      // "Yeni" filtresi seçiliyken yeni sistem belgelerinin export'u alınır
      // (aksi halde Yeni belgeler Excel'e hiç girmiyordu)
      const exportUrl = sistemFiltre === 'Yeni' ? '/yeni-tesvik/bulk-excel-export' : '/tesvik/bulk-excel-export';
      const response = await axios.get(exportUrl, {
        responseType: 'blob',
        params: {
          durum: filters.durum,
          arsiv: filters.arsiv,
          il: filters.il,
          search: filters.search,
          sistem: sistemFiltre || 'all',
          siraBy: siralama.alan,
          siraSekli: siralama.yon,
          sureDurumu: filters.sureDurumu || undefined
        }
      });

      // Dosya indirme
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `tesvikler_toplu_${sistemFiltre === 'Yeni' ? 'yeni_' : ''}${new Date().toISOString().split('T')[0]}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      
      console.log('✅ Toplu Excel dosyası indirildi');
      
    } catch (error) {
      console.error('🚨 Toplu Excel export hatası:', error);
      setError('Excel çıktı alınırken hata oluştu: ' + (error.response?.data?.message || error.message || 'Bilinmeyen hata'));
    } finally {
      setIslemYukleniyor(false);
    }
  };

  const formatDate = (date) => {
    if (!date) return '-';
    return new Date(date).toLocaleDateString('tr-TR');
  };

  // ⏳ Süre durumu (sunucudaki utils/belgeSureFiltresi ile aynı kural): bitiş tarihi bugünden önceyse
  // süresi dolmuştur; uzatım tarihi bitişten SONRAYSA uzatım hakkı kullanılmıştır.
  const bugunUtc = (() => {
    const t = new Date();
    return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  })();
  const sureBilgisi = (b = {}) => {
    const bitis = b.belgeBitisTarihi ? new Date(b.belgeBitisTarihi).getTime() : null;
    if (bitis === null || Number.isNaN(bitis) || bitis >= bugunUtc) return null;
    const uzatim = b.uzatimTarihi ? new Date(b.uzatimTarihi).getTime() : null;
    return { hakkiVar: !(uzatim !== null && uzatim > bitis) };
  };

  return (
    <>
      <Box sx={{ 
        display: 'grid',
        gridTemplateRows: 'auto 1fr',
        gridTemplateColumns: {
          xs: '1fr',
          lg: '1fr'
        },
        gridTemplateAreas: {
          xs: '"header" "content"',
          lg: '"header" "content"'
        },
        height: '100vh',
        backgroundColor: '#f8fafc'
      }}>
      {/* Header */}
      <Box sx={{ gridArea: 'header', zIndex: 1201 }}>
        <Header onSidebarToggle={() => setSidebarOpen(!sidebarOpen)} />
      </Box>

      {/* Menü masaüstünde Header'ın içinde (üst menü); mobilde çekmece */}

      {isMobile && (
        <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} variant="temporary" />
      )}

      {/* Main Content */}
      <Box component="main" ref={anaAlanRef} sx={{
        gridArea: 'content',
        overflow: 'auto',
        p: 3
      }}>
        <Container maxWidth="xl">
          {/* Header */}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
            <Box>
              <Typography variant="h4" sx={{ 
                fontWeight: 700,
                color: '#1f2937',
                mb: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 2
              }}>
                <EmojiEventsIcon sx={{ fontSize: 32, color: '#dc2626' }} />
                {arsivModu ? 'Teşvik Arşivi' : 'Teşvik Listesi'}
              </Typography>
              <Typography variant="body1" color="text.secondary">
                {arsivModu
                  ? `Toplam ${pagination.totalCount} arşiv kaydı (kapanan, iptal edilen ve pasife alınan belgeler)`
                  : `Toplam ${pagination.totalCount} teşvik kaydı (kapanan, iptal edilen ve pasife alınan belgeler Arşiv'de)`}
              </Typography>
            </Box>
            
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' }}>
              {/* 🗄️ Belge Takip'teki Aktif / Arşiv düğmesiyle aynı görünüm; durum süzgeci sıfırlanır ki
                  ana listede "Kapandı" seçili kalıp arşiv boş görünmesin */}
              <ToggleButtonGroup
                size="small"
                exclusive
                value={filters.arsiv}
                onChange={(e, deger) => deger && filtreleriGuncelle({ arsiv: deger, durum: '' })}
                sx={{ '& .MuiToggleButton-root': { textTransform: 'none', px: 1.5, fontWeight: 600, color: '#475569' },
                  '& .Mui-selected': { color: '#fff !important', background: '#047857 !important' } }}
              >
                <ToggleButton value="0">Aktif Belgeler</ToggleButton>
                <ToggleButton value="1"><ArchiveIcon sx={{ fontSize: 18, mr: 0.5 }} />Arşiv</ToggleButton>
              </ToggleButtonGroup>
              <Button
                variant="outlined"
                startIcon={<DoneAllIcon />}
                onClick={handleTumunuOnayla}
                disabled={yukleniyor}
                sx={{
                  color: '#15803d',
                  borderColor: '#16a34a',
                  fontWeight: 600,
                  '&:hover': { backgroundColor: '#f0fdf4', borderColor: '#15803d' }
                }}
              >
                Taslakları Onaylandı Yap
              </Button>
              <Button
                variant="outlined"
                startIcon={<TableViewIcon />}
                onClick={handleBulkExcelExport}
                disabled={yukleniyor}
                sx={{
                  color: '#16a34a',
                  borderColor: '#16a34a',
                  fontWeight: 600,
                  '&:hover': {
                    backgroundColor: '#f0fdf4',
                    borderColor: '#16a34a'
                  }
                }}
              >
                📊 Excel Export
              </Button>
              
              {/* müşteri: hem Eski hem Yeni sistem belgesi oluşturulabilsin */}
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => listedenGit('/tesvik/yeni')}
              >
                Eski Teşvik Ekle
              </Button>

              <Button
                variant="outlined"
                startIcon={<AddIcon />}
                onClick={() => listedenGit('/yeni-tesvik/yeni')}
              >
                Yeni Teşvik Ekle
              </Button>
            </Box>
          </Box>

          {error && (
            <Alert severity="error" sx={{ mb: 3 }}>
              {error}
            </Alert>
          )}

          {/* Filters */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2, fontWeight: 600 }}>
                Filtreler
              </Typography>
              
              <Grid container spacing={2}>
                <Grid item xs={12} md={4}>
                  <TextField
                    fullWidth
                    label="Arama"
                    value={filters.search}
                    onChange={(e) => handleFilterChange('search', e.target.value)}
                    InputProps={{
                      startAdornment: (
                        <InputAdornment position="start">
                          <SearchIcon />
                        </InputAdornment>
                      ),
                    }}
                    placeholder="Belge No, Belge ID veya ünvan ara..."
                  />
                </Grid>

                {/* müşteri: belgeleri Yeni/Eski olarak filtrele (birleşik arama sonuçları için) */}
                <Grid item xs={12} md={2}>
                  <TextField select fullWidth label="Sistem" value={sistemFiltre}
                    onChange={(e) => sistemeGec(e.target.value)}>
                    <MenuItem value="">Tümü</MenuItem>
                    <MenuItem value="Yeni">Yeni</MenuItem>
                    <MenuItem value="Eski">Eski</MenuItem>
                  </TextField>
                </Grid>
                
                <Grid item xs={12} md={4}>
                  <TextField
                    fullWidth
                    select
                    label="Durum"
                    value={filters.durum}
                    onChange={(e) => handleFilterChange('durum', e.target.value)}
                  >
                    {/* Seçenekler tek kaynaktan gelir: elle yazılan liste eksik kalıyordu
                        (müşteri: "durum filtresinde kapandı seçeneği yok") */}
                    <MenuItem key="empty-all" value="">Tümü</MenuItem>
                    {BELGE_DURUM_SECENEKLERI.map((o) => (
                      <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                    ))}
                  </TextField>
                </Grid>
                
                <Grid item xs={12} md={4}>
                  <TextField
                    fullWidth
                    label="İl"
                    value={filters.il}
                    onChange={(e) => handleFilterChange('il', e.target.value)}
                    placeholder="İl adı girin..."
                  />
                </Grid>

                {/* ⏳ Müşteri (21.09.2026): "Teşvik listesine 'belge bitiş tarihi geçenler' için bir filtreleme
                    yöntemi ... süresi dolan belgeleri listeleyip, kendi içinde 'süre uzatım hakkı var mı, yok
                    mu?' diye filtreleyebilmek. (Süre uzatım tarihi belge bitiş tarihinden sonraysa hakkını
                    zaten kullanmıştır, yani hakkı yoktur.)" */}
                <Grid item xs={12} md={4}>
                  <TextField
                    select
                    fullWidth
                    label="Süre Durumu"
                    value={filters.sureDurumu}
                    onChange={(e) => handleFilterChange('sureDurumu', e.target.value)}
                    helperText={filters.sureDurumu ? 'Bitiş tarihi bugünden önce olan belgeler' : ' '}
                  >
                    <MenuItem value="">Tümü</MenuItem>
                    <MenuItem value="gecen">Belge bitiş tarihi geçenler</MenuItem>
                    <MenuItem value="hakki_var">Geçenler — süre uzatım hakkı VAR</MenuItem>
                    <MenuItem value="hakki_yok">Geçenler — süre uzatım hakkı YOK (kullanılmış)</MenuItem>
                  </TextField>
                </Grid>
                <Grid item xs={12} md={3}>
                  <SayfaBoyutuSecici value={sayfaBoyutu} onChange={sayfaBoyutunuDegistir} />
                </Grid>
              </Grid>
            </CardContent>
          </Card>

          {/* Table */}
          <Card>
            {/* müşteri: yatay kaydırma çubuğunun bir eşi tablonun üstünde de olsun */}
            <UstKaydirmaCubugu>
            <TableContainer component={Paper} ref={tabloRef} role="region" aria-label="Teşvik kayıtları">
              <Table>
                <TableHead>
                  <TableRow>
                    {/* Müşteri: "Teşvik listesinde Belge görüntüleme işlemini en başa
                        alalım." Tablo 10 sütun ve yatay kayıyor; İşlemler en sağdayken
                        görüntüle düğmesine ulaşmak için kaydırmak gerekiyordu. */}
                    <TableCell>İşlemler</TableCell>
                    <TableCell>Belge No</TableCell>
                    <TableCell>Belge ID</TableCell>
                    <TableCell>Yatırımcı Ünvanı</TableCell>
                    <TableCell>Durum</TableCell>
                    <TableCell>İl</TableCell>
                    <TableCell sortDirection={siralama.alan === 'belgeYonetimi.belgeBitisTarihi' ? siralama.yon : false}>
                      <TableSortLabel
                        active={siralama.alan === 'belgeYonetimi.belgeBitisTarihi'}
                        direction={siralama.alan === 'belgeYonetimi.belgeBitisTarihi' ? siralama.yon : 'asc'}
                        onClick={() => siralamayaGec('belgeYonetimi.belgeBitisTarihi')}
                      >
                        Belge Bitiş Tarihi
                      </TableSortLabel>
                    </TableCell>
                    <TableCell sortDirection={siralama.alan === 'belgeYonetimi.uzatimTarihi' ? siralama.yon : false}>
                      <TableSortLabel
                        active={siralama.alan === 'belgeYonetimi.uzatimTarihi'}
                        direction={siralama.alan === 'belgeYonetimi.uzatimTarihi' ? siralama.yon : 'asc'}
                        onClick={() => siralamayaGec('belgeYonetimi.uzatimTarihi')}
                      >
                        Süre Uzatım Tarihi
                      </TableSortLabel>
                    </TableCell>
                    <TableCell>Oluşturan</TableCell>
                    <TableCell>Oluşturma Tarihi</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {yukleniyor ? (
                    Array.from({ length: 10 }).map((_, index) => (
                      <TableRow key={index}>
                        {Array.from({ length: 10 }).map((_, cellIndex) => (
                          <TableCell key={cellIndex}>
                            <Skeleton />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : tesvikler.length > 0 ? (
                    tesvikler.map((tesvik) => (
                      <TableRow 
                        key={`${tesvik.sistem || 'Eski'}:${tesvik._id}`}
                        hover 
                        // müşteri: "işlemin üstüne tıklayınca açılsın" — küçük ekranlarda düğme aramak zor
                        onClick={() => listedenGit(tesvik.sistem === 'Yeni' ? `/yeni-tesvik/${tesvik._id}` : `/tesvik/${tesvik._id}`)}
                        sx={{ cursor: 'pointer', '&:hover': { backgroundColor: '#f8fafc' } }}
                      >
                        <TableCell>
                          {/* düğmeler satır tıklamasını tetiklemesin */}
                          <Box sx={{ display: 'flex', gap: 0.5 }} onClick={(e) => e.stopPropagation()}>
                            <Tooltip title="Görüntüle">
                              <IconButton
                                size="small"
                                onClick={() => listedenGit(tesvik.sistem === 'Yeni' ? `/yeni-tesvik/${tesvik._id}` : `/tesvik/${tesvik._id}`)}
                              >
                                <VisibilityIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>

                            {(user?.yetkiler?.belgeEkle || user?.yetkiler?.belgeDuzenle) && (
                              <Tooltip title={tesvik.sistem === 'Yeni' ? 'Düzenle' : 'Revizyon Ekle / Düzenle'}>
                                <IconButton
                                  size="small"
                                  onClick={() => tesvik.sistem === 'Yeni' ? listedenGit(`/yeni-tesvik/${tesvik._id}/duzenle`) : handleRevizyonClick(tesvik)}
                                  sx={{ color: '#059669' }}
                                >
                                  <EditIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}

                            {silmeYetkisi && silmeAdresi(tesvik) && (
                              <Tooltip title="Sil">
                                <IconButton
                                  aria-label="Sil"
                                  size="small"
                                  onClick={() => handleDeleteClick(tesvik)}
                                  sx={{ color: '#dc2626' }}
                                >
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                          </Box>
                        </TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {tesvik.belgeYonetimi?.belgeNo || '-'}
                            </Typography>
                          </Box>
                        </TableCell>

                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {tesvik.belgeYonetimi?.belgeId || '-'}
                          </Typography>
                        </TableCell>

                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            <Typography variant="body2" noWrap sx={{ maxWidth: 200 }}>
                              {tesvik.yatirimciUnvan}
                            </Typography>
                            {tesvik.sistem && (
                              <Chip
                                label={tesvik.sistem}
                                size="small"
                                sx={{
                                  height: 18,
                                  fontSize: '0.6rem',
                                  fontWeight: 600,
                                  bgcolor: tesvik.sistem === 'Yeni' ? '#dbeafe' : '#f1f5f9',
                                  color: tesvik.sistem === 'Yeni' ? '#1e40af' : '#475569'
                                }}
                              />
                            )}
                          </Box>
                        </TableCell>
                        
                        <TableCell>
                          {/* Belgeye girmeden durum değişir (müşteri, 14.10.2026) */}
                          <BelgeDurumSecici
                            belgeId={tesvik._id}
                            sistem={tesvik.sistem || 'Eski'}
                            durum={tesvik.durumBilgileri?.genelDurum}
                            onDegisti={listeyiYenile}
                            onHata={(mesaj) => window.alert(`Durum güncellenemedi: ${mesaj}`)}
                          />
                        </TableCell>
                        
                        <TableCell>
                          <Typography variant="body2">
                            {tesvik.yatirimBilgileri?.yerinIl || '-'}
                          </Typography>
                        </TableCell>

                        {/* 📅 Belge Bitiş Tarihi (müşteri: listede + Excel'de görünsün).
                            Süresi dolmuşsa kırmızı ve uzatım hakkı durumu yanında. */}
                        <TableCell>
                          {(() => {
                            const sure = sureBilgisi(tesvik.belgeYonetimi);
                            return (
                              <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.25 }}>
                                <Typography variant="body2" sx={sure ? { color: '#dc2626', fontWeight: 600 } : undefined}>
                                  {formatDate(tesvik.belgeYonetimi?.belgeBitisTarihi)}
                                </Typography>
                                {sure && (
                                  <Chip
                                    size="small"
                                    label={sure.hakkiVar ? 'Uzatım hakkı var' : 'Uzatım hakkı yok'}
                                    sx={{
                                      height: 18, fontSize: '0.62rem', fontWeight: 700,
                                      bgcolor: sure.hakkiVar ? '#dcfce7' : '#f1f5f9',
                                      color: sure.hakkiVar ? '#15803d' : '#475569'
                                    }}
                                  />
                                )}
                              </Box>
                            );
                          })()}
                        </TableCell>

                        {/* 📅 Süre Uzatım Tarihi */}
                        <TableCell>
                          <Typography variant="body2">
                            {formatDate(tesvik.belgeYonetimi?.uzatimTarihi)}
                          </Typography>
                        </TableCell>

                        {/* 👤 Oluşturan Kullanıcı */}
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography variant="body2" noWrap sx={{ maxWidth: 120 }}>
                              {tesvik.olusturanKullanici?.adSoyad || 'Bilinmiyor'}
                            </Typography>
                            {tesvik.olusturanKullanici?.rol && (
                              <Chip 
                                label={tesvik.olusturanKullanici.rol} 
                                size="small" 
                                variant="outlined"
                                sx={{ height: 16, fontSize: '0.6rem' }}
                              />
                            )}
                          </Box>
                        </TableCell>
                        
                        <TableCell>
                          <Typography variant="body2">
                            {formatDate(tesvik.createdAt)}
                          </Typography>
                        </TableCell>
                        

                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={10}>
                        <Alert severity="info">
                          Henüz teşvik kaydı bulunmuyor
                        </Alert>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            </UstKaydirmaCubugu>

            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                <Pagination
                  count={pagination.totalPages}
                  page={sayfa}
                  onChange={handlePageChange}
                  color="primary"
                />
              </Box>
            )}
          </Card>
        </Container>
      </Box>
    </Box>

    {/* 🗑️ SİLME ONAY DIALOG'U */}
    <Dialog
      open={deleteDialog.open}
      onClose={deleteDialog.loading ? undefined : handleDeleteCancel}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle sx={{ color: '#dc2626', fontWeight: 600 }}>
        🗑️ Teşvik Sil
      </DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>
          Bu teşviki silmek istediğinizden emin misiniz?
        </DialogContentText>
        {deleteDialog.tesvik && (
          <Box sx={{ p: 2, backgroundColor: '#f8fafc', overflowWrap: 'anywhere' }}>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
              {deleteDialog.tesvik.yatirimciUnvan} · {deleteDialog.tesvik.yatirimBilgileri?.yerinIl || '-'}
            </Typography>
            <Typography variant="body2">
              <strong>Belge No</strong> {deleteDialog.tesvik.belgeYonetimi?.belgeNo || '-'} · <strong>Belge ID</strong> {deleteDialog.tesvik.belgeYonetimi?.belgeId || '-'}
            </Typography>
            <Typography variant="body2">
              <strong>Sistem</strong> {deleteDialog.tesvik.sistem} · <strong>Teşvik ID</strong> {deleteDialog.tesvik.tesvikId || deleteDialog.tesvik._id}
            </Typography>
            <Typography variant="body2">
              <strong>Oluşturan</strong> {deleteDialog.tesvik.olusturanKullanici?.adSoyad || 'Bilinmiyor'}
            </Typography>
            <Typography variant="body2">
              <strong>Oluşturma tarihi</strong> {formatDate(deleteDialog.tesvik.createdAt)}
            </Typography>
          </Box>
        )}
        <Alert severity="warning" sx={{ mt: 2 }}>
          Yalnızca seçtiğiniz kayıt listeden kaldırılacak. Aynı belge numarasına sahip diğer kayıtlar korunacak.
        </Alert>
        {deleteDialog.error && <Alert severity="error" sx={{ mt: 2 }}>{deleteDialog.error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ p: 3 }}>
        <Button 
          onClick={handleDeleteCancel} 
          disabled={deleteDialog.loading}
          variant="outlined"
        >
          İptal
        </Button>
        <Button 
          onClick={handleDeleteConfirm} 
          disabled={deleteDialog.loading || !silmeYetkisi || !silmeAdresi(deleteDialog.tesvik)}
          variant="contained"
          color="error"
          sx={{ fontWeight: 600 }}
        >
          {deleteDialog.loading ? 'Siliniyor...' : 'Sil'}
        </Button>
      </DialogActions>
    </Dialog>

    {/* 📝 Revizyon Ekleme Modal */}
    <Dialog 
      open={revizyonDialog.open} 
      onClose={handleRevizyonClose}
      maxWidth="md"
      fullWidth
    >
      <DialogTitle sx={{ 
        backgroundColor: '#f8fafc', 
        borderBottom: '1px solid #e5e7eb',
        display: 'flex',
        alignItems: 'center',
        gap: 2
      }}>
        <Avatar sx={{ 
          backgroundColor: '#059669',
          width: 40,
          height: 40
        }}>
          <HistoryIcon />
        </Avatar>
        <Box>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            Revizyon Ekle
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {revizyonDialog.tesvik?.tesvikId} - {revizyonDialog.tesvik?.yatirimciUnvan}
          </Typography>
        </Box>
      </DialogTitle>
      
      <DialogContent sx={{ p: 3 }}>
        <Grid container spacing={3}>
          <Grid item xs={12}>
            <Alert severity="info" sx={{ mb: 2 }}>
              <Typography variant="body2">
                Bu revizyon teşvik belgesinin geçmişine kaydedilecektir.
              </Typography>
            </Alert>
          </Grid>
          
          <Grid item xs={12}>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                Revizyon Sebebi *
              </Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                {[
                  'Talep Revize',
                  'Sonuç Revize',
                  'Resen Revize',
                  'Müşavir Revize'
                ].map((sebep) => (
                  <Box 
                    key={sebep}
                    onClick={() => setRevizyonDialog(prev => ({ 
                      ...prev, 
                      form: { ...prev.form, revizyonSebebi: sebep } 
                    }))}
                    sx={{
                      p: 2,
                      border: revizyonDialog.form.revizyonSebebi === sebep ? '2px solid #059669' : '1px solid #e5e7eb',
                      cursor: 'pointer',
                      backgroundColor: revizyonDialog.form.revizyonSebebi === sebep ? '#f0fdf4' : 'white',
                      '&:hover': {
                        backgroundColor: revizyonDialog.form.revizyonSebebi === sebep ? '#f0fdf4' : '#f8fafc'
                      }
                    }}
                  >
                    <Typography variant="body2" sx={{ 
                      fontWeight: revizyonDialog.form.revizyonSebebi === sebep ? 600 : 400,
                      color: revizyonDialog.form.revizyonSebebi === sebep ? '#059669' : 'text.primary'
                    }}>
                      {sebep}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          </Grid>
          
          <Grid item xs={12}>
            <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
              Açıklama / Not
            </Typography>
            <textarea
              placeholder="Bu revizyon hakkında detaylı açıklama yazabilirsiniz..."
              value={revizyonDialog.form.kullaniciNotu}
              onChange={(e) => setRevizyonDialog(prev => ({ 
                ...prev, 
                form: { ...prev.form, kullaniciNotu: e.target.value } 
              }))}
              style={{
                width: '100%',
                minHeight: '100px',
                padding: '12px',
                border: '1px solid #e5e7eb',
                fontSize: '14px',
                fontFamily: 'inherit',
                resize: 'vertical'
              }}
            />
          </Grid>
        </Grid>
      </DialogContent>
      
      <DialogActions sx={{ p: 3, backgroundColor: '#f8fafc', borderTop: '1px solid #e5e7eb' }}>
        <Button 
          onClick={handleRevizyonClose}
          variant="outlined"
          disabled={revizyonDialog.loading}
        >
          İptal
        </Button>
        <Button 
          onClick={handleRevizyonSubmit}
          variant="contained"
          disabled={!revizyonDialog.form.revizyonSebebi || revizyonDialog.loading}
          sx={{
            backgroundColor: '#059669',
            '&:hover': {
              backgroundColor: '#047857'
            }
          }}
        >
          {revizyonDialog.loading ? 'Kaydediliyor...' : 'Revizyon Ekle'}
        </Button>
      </DialogActions>
    </Dialog>
  </>
  );
};

export default TesvikList;
