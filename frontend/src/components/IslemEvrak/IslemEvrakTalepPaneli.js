// 🧩 İŞLEM VE EVRAK YÖNETİMİ - Talep ekranı (sayfa ve pencere ortak)
//
// İki yerde AYNI bileşen çalışır:
//   · /islem-evrak/:id sayfası (pages/IslemEvrak/IslemEvrakDetail)
//   · Belge Takip › Firma Maili sekmesindeki "Evrak Talebi" penceresi (gomulu)
// Müşteri (22.09.2026): "İşlem & Evrak modülündeki yeni belge takibi mail kısmını, doğrudan Belge Takip
// modülündeki mail gönderme kısmına da ekleyebilir miyiz bu 'mailde iste-evrak talebi' kısmı da dahil
// (pop-up gibi olabilir firma maili kısmında o istenenler yeri küçük olduğu için)? İki alanda da birebir
// aynı olsun isteniyor." Kopya ekran yazılmadı: iki yer aynı kodu kullandığı için ayrışamaz.
//
// Müşteri sheet'indeki akış tek ekranda:
//   1) İstenenler listesi — ekle/çıkar/düzenle, örnek dosya iliştir
//   2) Mail — düzenle, örnek dosyaları ekle, gönder
//   3) Gelen evraklar — firmanın linkten yüklediği dosyalar

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { EVRAK_ACCEPT } from '../../utils/yuklemeTurleri';
import { useNavigate } from 'react-router-dom';
import {
  Box, Paper, Typography, Stack, Button, TextField, Chip, IconButton, Tooltip,
  Checkbox, FormControlLabel, MenuItem, Snackbar, Alert, CircularProgress, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, Collapse
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderZipIcon from '@mui/icons-material/FolderZip';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import SendIcon from '@mui/icons-material/Send';
import SaveIcon from '@mui/icons-material/Save';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import RefreshIcon from '@mui/icons-material/Refresh';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import ReplayIcon from '@mui/icons-material/Replay';
import ForwardToInboxIcon from '@mui/icons-material/ForwardToInbox';
import UploadProgress from '../../components/common/UploadProgress';
import ZenginMetinEditoru from '../common/ZenginMetinEditoru';
import { mailGonderimIstegi, mailGonderimUyarilari } from '../../utils/mailGonderim';
import DosyaOnizlemeDialog from '../common/DosyaOnizlemeDialog';
import { htmlMetin } from '../../utils/mailHtml';
import { ornekDosyalari } from '../../utils/islemEvrakOrnekleri';
import svc from '../../services/islemEvrakService';
import usePanoDosyaYapistir from '../../hooks/usePanoDosyaYapistir';
import { tasi } from '../../utils/dizi';
import useSurukleSirala from '../../hooks/useSurukleSirala';
import useSabitFonksiyon from '../../hooks/useSabitFonksiyon';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { anahtarla, listeyiAnahtarla, gonderilecekSatirlar, kayitSonucunuIsle } from '../../utils/evrakListesiKayit';
import { istenenEvrakDurumlari } from '../../utils/istenenEvrakDurumlari';
import { useAuth } from '../../contexts/AuthContext';

// 📎 Toplu örnek yükleme — dosya adını evrak adıyla eşleştirme
// Müşteri: "mail düzenlerken bunları manuel eklememiz gerekiyor, arkadaşlara kafa
// karıştırıcı geldi, daha kolay yükleme yolu bulabilir miyiz?" Tek tek satır satır
// "Örnek" düğmesine basmak yerine hepsi bir kerede bırakılıp otomatik eşleştiriliyor.
const sadelestir = (metin) => (metin || '')
  .replace(/\.[^.]+$/, '')                       // uzantıyı at
  .toLocaleLowerCase('tr')
  .replace(/[ı]/g, 'i').replace(/[ş]/g, 's').replace(/[ç]/g, 'c')
  .replace(/[ğ]/g, 'g').replace(/[ü]/g, 'u').replace(/[ö]/g, 'o')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Ortak kelime oranı: kısa olan tarafa göre normalize edilir ki
// "SGK.pdf" ile "SGK Borcu Yoktur Yazısı" eşleşebilsin
const eslesmePuani = (dosyaAdi, evrakAdi) => {
  const kelimeler = (m) => sadelestir(m).split(' ').filter((k) => k.length > 2);
  const a = kelimeler(dosyaAdi); const b = kelimeler(evrakAdi);
  if (!a.length || !b.length) return 0;
  // Tam eşitlik yerine önek eşleşmesi: Türkçe ekler yüzünden dosya adı ile evrak adı
  // sık sık "taahhutname" / "taahhutnamesi" gibi ayrışıyor.
  const uyuyor = (k) => b.some((x) => x === k || (k.length >= 4 && (x.startsWith(k) || k.startsWith(x))));
  const ortak = a.filter(uyuyor).length;
  return ortak / Math.min(a.length, b.length);
};

// Her dosyayı en iyi eşleşen satıra atar; aynı satıra birden fazla örnek eklenebilir.
const dosyalariEslestir = (dosyalar, evraklar) => {
  return dosyalar.map((file) => {
    let enIyi = -1; let enIyiPuan = 0.34; // eşiğin altındakini kullanıcı seçsin
    evraklar.forEach((e, i) => {
      const p = eslesmePuani(file.name, e.ad);
      if (p > enIyiPuan) { enIyiPuan = p; enIyi = i; }
    });
    return { file, evrakIndex: enIyi };
  });
};

// 📋 Tek evrak satırı.
//
// Müşteri (15.09.2026): "Maili düzenlerken donmalar yaşıyoruz ama- yazdıklarımızın geç görünmesi vs."
// Ölçüldü (yerel geliştirme derlemesi, canlıdaki en büyük talep boyutu = 35 satır): mail metninde ve
// evrak açıklamasında her tuş vuruşu ~120 ms sürüyordu. Sebep: her tuşta 35 satırın tamamı (satır başına
// 2 metin kutusu, 6 ipucu, düğmeler) ile üst menü ve kenar çubuğu yeniden çiziliyordu. Satır memo ile
// sarıldı ve yalnız kendi verisi değişince çiziliyor. Bunun için işleyicilerin kimliği sabit
// (useCallback / useSabitFonksiyon) ve `suruklemeProps` satır başına önbellekli (useSurukleSirala).
const EvrakSatiri = memo(function EvrakSatiri({
  e, i, sonSatir, ornekKilitli, indirmeKilitli, suruklemeProps, onDegistir, onMaildeIste, onTasi, onSil, onOrnekSec, onOrnekAc
}) {
  const ornekler = ornekDosyalari(e);
  return (
    <Box
      {...suruklemeProps}
      sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flexWrap: 'wrap', pb: 1, borderBottom: '1px dashed #e2e8f0' }}
    >
      {/* Müşteri: "Talebi oluşturduktan sonra talebin içinde de önem
          sırasına göre değiştirebilirsek iyi olur." */}
      {/* Satır yalnız bu tutamaktan sürüklenir; metin kutularında seçim/kaydırma serbest (useSurukleSirala) */}
      <Tooltip title="Sürükleyip bırakarak taşıyın">
        <DragIndicatorIcon data-surukle-tutamak sx={{ fontSize: 16, mt: 1.2, color: '#94a3b8', cursor: 'grab' }} />
      </Tooltip>
      <Typography variant="caption" sx={{ mt: 1.2, minWidth: 18, textAlign: 'right', color: '#94a3b8', fontWeight: 700 }}>
        {i + 1}.
      </Typography>
      <Tooltip title={e.yuklenememeNedeni ? `Yüklenememe nedeni: ${e.yuklenememeNedeni}` : (e.geldiMi ? 'Firmadan geldi' : 'Bekleniyor')}>
        {e.geldiMi
          ? <CheckCircleIcon sx={{ color: '#059669', mt: 1 }} />
          : <RadioButtonUncheckedIcon sx={{ color: '#cbd5e1', mt: 1 }} />}
      </Tooltip>
      <TextField
        size="small" placeholder="Evrak adı" value={e.ad || ''} disabled={ornekKilitli}
        onChange={(ev) => onDegistir(i, 'ad', ev.target.value)}
        sx={{ flex: 1, minWidth: 200 }}
      />
      <TextField
        size="small" placeholder="Açıklama (opsiyonel)" value={e.aciklama || ''} disabled={ornekKilitli}
        onChange={(ev) => onDegistir(i, 'aciklama', ev.target.value)}
        sx={{ flex: 1.4, minWidth: 220 }}
      />
      {/* Müşteri (15.09.2026): "mailde iste diyince otomatik kaydedebilir" — işaret arka planda kaydedilir */}
      <Tooltip title="İşaret kaldırılırsa bu evrak mailde listelenmez ve firma portalinde de görünmez. Değişiklik otomatik kaydedilir.">
        <FormControlLabel
          control={<Checkbox size="small" checked={e.zorunlu !== false} disabled={ornekKilitli}
            onChange={(ev) => onMaildeIste(i, ev.target.checked)} />}
          label={<Typography variant="caption">Mailde iste</Typography>}
        />
      </Tooltip>
      {/* Buton kaydedilmemiş satırlarda da görünür: eskiden `e._id &&` ile gizleniyordu,
          "Satır Ekle" ile eklenen satırda hiç çıkmıyordu (müşteri: "sonradan satır
          ekleyince örnek yükleyemiyoruz"). Artık satır önce otomatik kaydedilir. */}
      <Tooltip title="Bu evraka bir veya birden fazla örnek/şablon dosya ekleyin">
        <Button component="label" size="small" variant={ornekler.length ? 'contained' : 'outlined'}
          color={ornekler.length ? 'success' : 'primary'}
          startIcon={<AttachFileIcon />} disabled={ornekKilitli}>
          {ornekler.length ? `Örnek (${ornekler.length}) +` : 'Örnek'}
          <input hidden type="file" accept={EVRAK_ACCEPT} multiple aria-label={`${e.ad || 'Yeni evrak'} örnek ekle`} disabled={ornekKilitli}
            onChange={(ev) => onOrnekSec(i, Array.from(ev.target.files || []), ev)} />
        </Button>
      </Tooltip>
      {ornekler.length > 0 && (
        <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" sx={{ width: '100%', pl: 4.5 }}>
          {ornekler.map((o, indeks) => (
            <Chip key={`${o.filePath || o.fileUrl || o.dosyaAdi}-${indeks}`} size="small" label={o.dosyaAdi}
              deleteIcon={<DeleteOutlineIcon aria-label={`${o.dosyaAdi} örneğini kaldır`} />}
              title={indirmeKilitli ? 'İndirmek için önce değişiklikleri kaydedin.' : 'Örneği aç'}
              onClick={e._id && !indirmeKilitli ? () => onOrnekAc(e, o, indeks) : undefined}
              onDelete={ornekKilitli ? undefined : () => onDegistir(i, 'ornekDosyalar', ornekler.filter((_, j) => j !== indeks))} />
          ))}
        </Stack>
      )}
      <Stack direction="row" spacing={0} alignItems="center">
        <Tooltip title="Yukarı taşı">
          <span>
            <IconButton size="small" disabled={ornekKilitli || i === 0} onClick={() => onTasi(i, -1)} sx={{ p: 0.25 }}>
              <ArrowUpwardIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Aşağı taşı">
          <span>
            <IconButton size="small" disabled={ornekKilitli || sonSatir} onClick={() => onTasi(i, 1)} sx={{ p: 0.25 }}>
              <ArrowDownwardIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
      <Tooltip title="Satırı sil">
        <IconButton size="small" color="error" disabled={ornekKilitli} onClick={() => onSil(i)}><DeleteOutlineIcon fontSize="small" /></IconButton>
      </Tooltip>
      {e.isteyenAdi && (
        <Typography variant="caption" color="text.secondary" sx={{ width: '100%', pl: 4.5 }}>
          İsteyen: {e.isteyenAdi}
          {e.istenmeTarihi ? ` · ${new Date(e.istenmeTarihi).toLocaleDateString('tr-TR')}` : ''}
        </Typography>
      )}
    </Box>
  );
});

/**
 * @param {string}   talepId  İşlem & Evrak talebi
 * @param {boolean}  gomulu   pencere içinde (Belge Takip) — sayfa kenar boşlukları ve geri düğmesi yok
 * @param {Function} onGeri   varsa başlıkta geri düğmesi
 */
const IslemEvrakTalepPaneli = (props) => <IslemEvrakTalepIcerik key={props.talepId} {...props} />;

const IslemEvrakTalepIcerik = ({ talepId, gomulu = false, onGeri, onKaldirildi }) => {
  const id = talepId;
  const navigate = useNavigate();
  const { user } = useAuth();
  const kaldirabilir = ['admin', 'kullanici'].includes(user?.rol);

  const [talep, setTalep] = useState(null);
  // Firmanın "yükleyemiyorum" notu bıraktığı evraklar — gelen evraklar bölümünde listelenir
  const nedenler = (talep?.istenenEvraklar || []).filter((e) => e.yuklenememeNedeni);
  const [talepMetni, setTalepMetni] = useState('');
  const [mailAcik, setMailAcik] = useState(false);
  const mailAcikRef = useRef(false);
  const mailiGoster = (acik) => { mailAcikRef.current = acik; setMailAcik(acik); };
  // 🔁 Devam maili modu — müşteri (09.10.2026): "Firmaya mail gönderdiğimiz maili aynı link üzerinden 2. bir
  // şekilde devam maili gibi devam edebileceğimiz bir sistem ... Firma evrak gönderince eksik veya yanlış
  // yüklese de işlem tamamlanıyor, biz aynı maili tekrar revize edip aynı link üzerinden gönderebilirsek."
  // Açıkken mail metni yalnız bekleyen / eksik-hatalı evrakları ister; örnek dosyalar yeniden eklenmez.
  const [devamModu, setDevamModu] = useState(false);
  const [metinDegisti, setMetinDegisti] = useState(false);
  const [tur, setTur] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const mailIslemi = useRef(null);
  const mailOnizlemeIstegi = useRef(null);
  const [mailOnizleniyor, setMailOnizleniyor] = useState(false);
  const yuklemeIstegi = useRef(null);
  const mailGovdeAnlik = useRef(null);
  const ornekIslemiSuruyorRef = useRef(false);
  const ornekIslemiSuruyor = busy === 'ornek' || busy === 'toplu';
  const [yukleme, setYukleme] = useState(null); // örnek dosya yükleme göstergesi
  const [snack, setSnack] = useState(null);
  const [onizleme, setOnizleme] = useState(null);
  const [silmeAcik, setSilmeAcik] = useState(false);
  const [silmeHatasi, setSilmeHatasi] = useState('');
  const [kaldirildi, setKaldirildi] = useState(false);

  // İstenen evrak listesi (yerel düzenleme — Kaydet ile gönderilir)
  const [evraklar, setEvraklar] = useState([]);
  // Mail alanları
  const [mail, setMail] = useState({ to: '', cc: '', subject: '', body: '', uploadLink: '', smtpConfigured: true });
  // 📎 Bu maile özel ekler — müşteri (13.10.2026): "mail taslağı hazırladığımız kısımdan da evrak ekleme
  // şansımız var mı acaba? Bağlamadan/tek seferlik de olabilir." Saklanmaz; yalnız bu gönderimle gider.
  const [mailEkleri, setMailEkleri] = useState([]);
  const [mailYukleme, setMailYukleme] = useState(null);
  const mailEkBoyutu = mailEkleri.reduce((t, f) => t + (f.size || 0), 0);
  const MAIL_EK_SINIRI = 20 * 1024 * 1024; // Gmail tüm mail için 25 MB kabul ediyor; örnekler + metin payı
  // 📎 Ek seçimi: örnek dosyası olan her evrak VARSAYILAN OLARAK eklenir; burada yalnızca
  // kullanıcının elle KALDIRDIKLARI tutulur. Böylece yeni yüklenen bir örnek dosya ayrıca
  // seçilmeye gerek kalmadan maile girer.
  // Önceki tasarım "seçilenler" listesiydi ve örnek dosya yüklendiğinde bu liste
  // güncellenmediği için boş kalıyordu; backend boş diziyi "hiçbirini ekleme" olarak
  // yorumladığından ek hiç gitmiyordu (müşteri: "Örnek dosya yüklememe rağmen ekte görünmüyor").
  const [kaldirilanEkler, setKaldirilanEkler] = useState([]);
  // 📎 Toplu örnek yükleme dialogu: [{ file, evrakIndex }]
  const [topluDialog, setTopluDialog] = useState({ open: false, eslesmeler: [] });

  // 💾 Evrak listesi kayıt durumu (müşteri: "istenen evrakları kaydet kısmını sağ alt tarafa da
  // ekleyebilir miyiz ... ya da mailde iste diyince otomatik kaydedebilir")
  const [kaydedilmemis, setKaydedilmemis] = useState(false);
  const [otomatikKayit, setOtomatikKayit] = useState(''); // '' | 'kaydediliyor' | 'kaydedildi'
  const evraklarRef = useRef(evraklar);
  useEffect(() => { evraklarRef.current = evraklar; }, [evraklar]);
  const kayitSuruyorRef = useRef(false);
  const kayitTamamlandiRef = useRef(null);
  const tekrarKaydetRef = useRef(false);
  const otomatikZamanlayiciRef = useRef(null);
  const kaydedildiZamanlayiciRef = useRef(null);
  useEffect(() => () => {
    clearTimeout(otomatikZamanlayiciRef.current);
    clearTimeout(kaydedildiZamanlayiciRef.current);
    yuklemeIstegi.current = null;
    mailOnizlemeIstegi.current = null;
    mailIslemi.current = null;
  }, []);
  // 📂 Müşteri (21.09.2026): "'İstenen Evraklar' alanını açılır-kapanır (akordiyon) menü şeklinde
  // tasarlayabilir miyiz? Liste hep açık kalınca, mail gönderdikten sonra sayfada aşağıya inmek epey
  // yorucu oluyor." Mail hiç gönderilmediyse açık (liste hazırlanıyor), gönderildiyse kapalı açılır.
  const [evrakListesiAcik, setEvrakListesiAcik] = useState(true);
  const acilisAyarlandiRef = useRef(false);

  // Mail metni elle düzenlendiyse evrak listesi kaydı metni şablondan yeniden üretip EZMEZ
  const mailElleDegistiRef = useRef(false);
  const [metinBayat, setMetinBayat] = useState(false);

  // Maile gidecek ekler: örnek dosyası olan evraklar eksi kullanıcının kaldırdıkları.
  // `mailGonder` bu değeri kullandığı için erken (talep null iken de) türetilir.
  // Müşteri (21.09.2026): "Sisteme örneği yüklenmiş bir evrağı mailde istemesek bile, o örnek dosya maile
  // ek olarak gitmeye devam ediyor." Yalnız "Mailde iste" işaretli evrakların örnekleri aday; ekrandaki
  // (henüz kaydı süren) işarete bakılır ki işaret kalkar kalkmaz çip de kaybolsun. Sunucu da ayrıca süzüyor.
  const ekAdaylari = evraklar.filter((e) => e._id && e.zorunlu !== false && ornekDosyalari(e).length);
  const gidecekEkIdler = ekAdaylari
    .map((e) => String(e._id))
    .filter((x) => !kaldirilanEkler.includes(x));

  const notify = (message, severity = 'success') => setSnack({ message, severity });
  const errMsg = (e) => e?.response?.data?.message || e?.message || 'İşlem başarısız';
  const talebiKaldir = async () => {
    if (!kaldirabilir || busy || kayitSuruyorRef.current || ornekIslemiSuruyorRef.current) return;
    setBusy('sil'); setSilmeHatasi(''); clearTimeout(otomatikZamanlayiciRef.current);
    try {
      await svc.talepSil(id);
      clearTimeout(otomatikZamanlayiciRef.current);
      setSilmeAcik(false); setOnizleme(null); setKaldirildi(true);
      if (onKaldirildi) await onKaldirildi(id);
      else if (onGeri) onGeri();
      else if (!gomulu) navigate('/islem-evrak');
    } catch (e) { setSilmeHatasi(errMsg(e)); }
    finally { setBusy(''); }
  };
  const onizlemeyiDurdur = () => {
    mailOnizlemeIstegi.current = null;
    setMailOnizleniyor(false);
  };
  const mailIsleminiBaslat = (asama) => {
    if (loading || !talep || busy || mailIslemi.current || kayitSuruyorRef.current || ornekIslemiSuruyorRef.current) return null;
    const islem = Symbol();
    mailIslemi.current = islem;
    onizlemeyiDurdur();
    setBusy(asama);
    return islem;
  };
  const mailIsleminiBitir = (islem) => {
    if (mailIslemi.current !== islem) return;
    mailIslemi.current = null;
    setBusy('');
  };
  const mailDuzenlendi = () => {
    mailElleDegistiRef.current = true;
    if (mailOnizlemeIstegi.current) { onizlemeyiDurdur(); setMetinBayat(true); }
  };
  const mailiKapat = () => {
    if (mailIslemi.current) return;
    onizlemeyiDurdur();
    mailiGoster(false);
  };

  const yukle = useCallback(async () => {
    const istek = Symbol();
    yuklemeIstegi.current = istek;
    mailOnizlemeIstegi.current = null;
    setMailOnizleniyor(false);
    setLoading(true);
    try {
      const t = await svc.talepDetay(id);
      const tt = await svc.turDetay(t.islemTuru).catch(() => null);
      if (yuklemeIstegi.current !== istek) return;
      setTalep(t);
      setEvraklar(listeyiAnahtarla(t.istenenEvraklar));
      // İlk açılışta bir kez karar verilir; "Yenile" kullanıcının açıp kapattığını ezmez
      if (!acilisAyarlandiRef.current) {
        acilisAyarlandiRef.current = true;
        setEvrakListesiAcik(!(t.mailGonderimSayisi > 0));
      }
      setKaydedilmemis(false);
      setTur(tt);
      setTalepMetni(t.talepMetni || '');
      setMetinDegisti(false);
      const m = { to: t.mailAlicilar, cc: t.mailCc, uploadLink: t.uploadLink, smtpConfigured: t.smtpConfigured };
      mailGovdeAnlik.current = null;
      setMail({
        to: (m.to || []).join(', '),
        cc: (m.cc || []).join(', '),
        subject: m.subject || '',
        body: m.body || '',
        uploadLink: m.uploadLink || '',
        smtpConfigured: m.smtpConfigured
      });
      mailElleDegistiRef.current = false;
      setMetinBayat(false);
      // Varsayılan zaten "hepsi ekli" (kaldirilanEkler boş) — ayrıca seçim gerekmez
    } catch (e) {
      if (yuklemeIstegi.current === istek) notify(errMsg(e), 'error');
    } finally {
      if (yuklemeIstegi.current === istek) setLoading(false);
    }
  }, [id]);

  useEffect(() => { yukle(); }, [yukle]);

  // ── İstenen evraklar
  const yerelEvraklariDegistir = useCallback((degistir) => {
    if (ornekIslemiSuruyorRef.current || mailIslemi.current) return;
    const yeni = degistir(evraklarRef.current);
    evraklarRef.current = yeni;
    setEvraklar(yeni);
    setKaydedilmemis(true);
  }, []);
  // İşleyicilerin kimliği sabit: EvrakSatiri memo'su ancak böyle işe yarıyor
  const evrakEkle = useCallback(() => {
    yerelEvraklariDegistir((p) => [...p, anahtarla({ ad: '', aciklama: '', zorunlu: true })]);
    setEvrakListesiAcik(true); // kapalı listeye satır eklenip görünmez kalmasın
  }, [yerelEvraklariDegistir]);
  const evrakSil = useCallback((i) => {
    yerelEvraklariDegistir((p) => p.filter((_, j) => j !== i));
  }, [yerelEvraklariDegistir]);
  const evrakDegistir = useCallback((i, alan, deger) => {
    yerelEvraklariDegistir((p) => p.map((e, j) => (j === i ? { ...e, [alan]: deger } : e)));
  }, [yerelEvraklariDegistir]);

  // Müşteri: "istenen evrakları sıralayabilelim önem sırasına vs göre."
  // Sıra = dizi sırası; mail listesi de aynı sırayla numaralanıyor. Taşımadan sonra
  // "Kaydet" gerekiyor — evraklariKaydet tüm diziyi gönderdiği için sıra korunuyor.
  const evrakTasi = useCallback((i, yon) => {
    yerelEvraklariDegistir((p) => tasi(p, i, yon));
  }, [yerelEvraklariDegistir]);
  // Sürükle-bırak sıralama (oklar ince ayar için duruyor)
  const siralamaDegisti = useCallback((yeni) => {
    yerelEvraklariDegistir(() => yeni);
  }, [yerelEvraklariDegistir]);
  const { satirProps } = useSurukleSirala(evraklar, siralamaDegisti);

  // Evrak listesi değişince mail gövdesindeki {evrakListesi} bayatlar.
  // Kaydedilmiş taslak YOKSA metni şablondan tazeleriz; VARSA kullanıcının yazdığına
  // dokunmayız — bunun yerine ekranda "taslak güncel değil" uyarısı gösterilir.
  const mailMetniniTazele = async (guncelTalep, { zorla = false } = {}) => {
    if (mailIslemi.current) return;
    if (!mailAcikRef.current) { setMetinBayat(true); return; }
    if (guncelTalep?.mailGovdesi) return; // kullanıcı taslağı var, ezme
    // Kaydedilmemiş elle düzenleme de ezilmez; ekranda "Metni yenile" seçeneği çıkar
    if (mailElleDegistiRef.current && !zorla) { setMetinBayat(true); return; }
    const istek = Symbol();
    mailOnizlemeIstegi.current = istek;
    setMailOnizleniyor(true);
    try {
      const m = await svc.mailOnizle(id);
      if (mailOnizlemeIstegi.current !== istek) return;
      mailGovdeAnlik.current = null;
      setMail((p) => ({ ...p, subject: m.subject || '', body: m.body || '' }));
      mailElleDegistiRef.current = false;
      setMetinBayat(false);
    } catch (e) {
      if (mailOnizlemeIstegi.current === istek) {
        setMetinBayat(true);
        if (zorla) notify(errMsg(e), 'error');
      }
    } finally {
      if (mailOnizlemeIstegi.current === istek) onizlemeyiDurdur();
    }
  };

  // Elle ya da "Mailde iste" işaretiyle otomatik kayıt. Otomatik kayıt arka planda çalışır: kullanıcı bu
  // sırada yazmaya devam edebildiği için yanıt listeyi ezmez, yalnız değişmemiş satırlara işlenir.
  const evraklariKaydet = async ({ otomatik = false, yuklemeOncesi = false } = {}) => {
    if (mailIslemi.current || (ornekIslemiSuruyorRef.current && !yuklemeOncesi)) return;
    // Süren kayıt varken yenisini sıraya al: iki istek aynı listeyi birbirinin üstüne yazmasın
    if (kayitSuruyorRef.current) {
      if (!yuklemeOncesi) { tekrarKaydetRef.current = true; return; }
      await kayitTamamlandiRef.current;
      return evraklariKaydet({ otomatik, yuklemeOncesi });
    }
    kayitSuruyorRef.current = true;
    let kaydiBitir;
    kayitTamamlandiRef.current = new Promise((resolve) => { kaydiBitir = resolve; });
    const gonderimListesi = evraklarRef.current;
    const gonderilen = gonderimListesi.filter((e) => String(e.ad || '').trim());
    if (otomatik) setOtomatikKayit('kaydediliyor'); else setBusy('evrak');
    try {
      const g = await svc.talepGuncelle(id, { istenenEvraklar: gonderilecekSatirlar(gonderilen) });
      const sonradanDegisti = evraklarRef.current !== gonderimListesi;
      const sunucuListesi = g.istenenEvraklar || [];
      // Elle kayıtta adı boş satırlar eskisi gibi düşer; otomatik kayıtta kullanıcı henüz yazıyor olabilir
      const yeniListe = !otomatik && !sonradanDegisti
        ? kayitSonucunuIsle(gonderilen, gonderilen, sunucuListesi)
        : kayitSonucunuIsle(evraklarRef.current, gonderilen, sunucuListesi);
      evraklarRef.current = yeniListe;
      setTalep(g);
      setEvraklar(yeniListe);
      setKaydedilmemis(sonradanDegisti || yeniListe.length !== gonderilen.length);
      if (otomatik) {
        setOtomatikKayit('kaydedildi');
        clearTimeout(kaydedildiZamanlayiciRef.current);
        kaydedildiZamanlayiciRef.current = setTimeout(() => setOtomatikKayit(''), 1500);
      } else {
        notify('İstenen evrak listesi kaydedildi');
      }
      await mailMetniniTazele(g);
      return g;
    } catch (e) {
      if (otomatik) setOtomatikKayit('');
      setKaydedilmemis(true);
      if (yuklemeOncesi) throw e;
      notify(errMsg(e), 'error');
    } finally {
      kayitSuruyorRef.current = false;
      kaydiBitir();
      if (!otomatik) setBusy('');
      if (tekrarKaydetRef.current) {
        tekrarKaydetRef.current = false;
        evraklariKaydetSabit({ otomatik: true });
      }
    }
  };
  const evraklariKaydetSabit = useSabitFonksiyon(evraklariKaydet);

  // "Mailde iste": işaret anında değişir, kayıt kısa bir beklemeyle arka planda yapılır — art arda
  // birkaç satır işaretlenirse tek istek gider
  const maildeIsteDegisti = useCallback((i, deger) => {
    if (ornekIslemiSuruyorRef.current || mailIslemi.current) return;
    evrakDegistir(i, 'zorunlu', deger);
    clearTimeout(otomatikZamanlayiciRef.current);
    otomatikZamanlayiciRef.current = setTimeout(() => evraklariKaydetSabit({ otomatik: true }), 600);
  }, [evrakDegistir, evraklariKaydetSabit]);

  const varyantDegistir = async (kod) => {
    if (ornekIslemiSuruyorRef.current || busy || mailIslemi.current || kayitSuruyorRef.current) return;
    if (!window.confirm('Evrak listesi bu türün şablonuyla yeniden oluşturulacak. Devam edilsin mi?')) return;
    setBusy('varyant');
    try {
      const g = await svc.varyantUygula(id, kod);
      setTalep(g); setEvraklar(listeyiAnahtarla(g.istenenEvraklar)); setKaydedilmemis(false);
      notify(`${g.varyantAd || 'Varsayılan'} şablonu uygulandı`);
      setMetinBayat(true);
      if (!mailAcik) return;
      await mailMetniniTazele(g);
    } catch (e) { notify(errMsg(e), 'error'); } finally { setBusy(''); }
  };

  // Örnek yükleme sunucudaki kayıtlı listeye ekler. Çipten kaldırılan örneğin
  // geri gelmemesi ve yeni satırların kimlik alması için önce bekleyen listeyi kaydet.
  const ornekIsleminiYurut = async (islemTuru, islem) => {
    if (busy || ornekIslemiSuruyorRef.current || mailIslemi.current) return;
    ornekIslemiSuruyorRef.current = true;
    setBusy(islemTuru);
    clearTimeout(otomatikZamanlayiciRef.current);
    try {
      if (kaydedilmemis || kayitSuruyorRef.current) {
        await evraklariKaydet({ otomatik: true, yuklemeOncesi: true });
      }
      await islem();
    } catch (e) {
      notify(e?.kullaniciMesaji || errMsg(e), 'error');
    } finally {
      ornekIslemiSuruyorRef.current = false;
      setBusy('');
      setYukleme(null);
    }
  };

  const ornekSecildi = async (index, files, ev) => {
    if (ev?.target) ev.target.value = ''; // aynı dosya tekrar seçilebilsin
    if (!files.length) return;

    const satir = evraklarRef.current[index];

    if (!String(satir?.ad || '').trim()) {
      notify('Örnek eklemeden önce evrak adını yazın.', 'warning');
      return;
    }

    return ornekIsleminiYurut('ornek', async () => {
      const evrakId = evraklarRef.current.find((e) => e._anahtar === satir._anahtar)?._id;
      if (!evrakId) throw new Error('Satırın kimliği alınamadı, tekrar deneyin.');
      const g = await ornekYukle(evrakId, files);
      await mailMetniniTazele(g);
      notify('Örnek dosya eklendi — maile ek olarak eklenecek');
    });
  };

  const ornekYukle = async (evrakId, files, sira = {}) => {
    setYukleme({ fileName: files.length > 1 ? `${files.length} örnek dosya` : files[0].name, pct: 0, loaded: 0, total: files.reduce((n, f) => n + f.size, 0), ...sira });
    const fd = new FormData();
    files.forEach((file) => fd.append('dosyalar', file));
    const g = await svc.ornekDosyaYukle(id, evrakId, fd,
      (p) => setYukleme((o) => (o ? { ...o, ...p } : o)));
    const guncelSatir = g.istenenEvraklar?.find((e) => e._id === evrakId);
    if (guncelSatir) {
      const yeniListe = evraklarRef.current.map((e) => e._id === evrakId
        ? { ...e, ornekDosyalar: ornekDosyalari(guncelSatir), ornekDosya: guncelSatir.ornekDosya }
        : e);
      evraklarRef.current = yeniListe;
      setEvraklar(yeniListe);
    }
    setTalep(g);
    return g;
  };
  const ornekSecildiSabit = useSabitFonksiyon(ornekSecildi);
  const ornekAcSabit = useSabitFonksiyon((evrak, ornek, indeks) => setOnizleme({
    ad: ornek.dosyaAdi || 'Örnek dosya', mimeType: ornek.mimeType,
    yukle: (signal) => svc.dosyaIndir(id, evrak._id, signal, indeks)
  }));

  // ── 📎 Toplu örnek yükleme
  const topluDosyaSecildi = (dosyalar) => {
    if (busy || ornekIslemiSuruyorRef.current) return;
    const liste = Array.from(dosyalar || []);
    if (!liste.length) return;
    const adliSatirlar = evraklar.filter((e) => String(e.ad || '').trim());
    if (!adliSatirlar.length) {
      notify('Önce evrak satırlarını ekleyin, sonra örnekleri toplu bırakın.', 'warning');
      return;
    }
    setTopluDialog({ open: true, eslesmeler: dosyalariEslestir(liste, evraklar) });
  };

  const topluEslesmeDegistir = (i, evrakIndex) =>
    setTopluDialog((o) => ({
      ...o,
      eslesmeler: o.eslesmeler.map((x, j) => (j === i ? { ...x, evrakIndex } : x))
    }));

  const topluYukle = async () => {
    const secililer = topluDialog.eslesmeler.filter((x) => x.evrakIndex >= 0);
    if (!secililer.length) { notify('Eşleştirilmiş dosya yok.', 'warning'); return; }
    const eslesmeler = secililer.map(({ file, evrakIndex }) => ({
      file, anahtar: evraklar[evrakIndex]?._anahtar
    }));
    setTopluDialog({ open: false, eslesmeler: [] });
    return ornekIsleminiYurut('toplu', async () => {
      let basarili = 0; let hatali = 0;
      let sonTalep;
      for (let i = 0; i < eslesmeler.length; i++) {
        const { file, anahtar } = eslesmeler[i];
        const evrakId = evraklarRef.current.find((e) => e._anahtar === anahtar)?._id;
        if (!evrakId) { hatali += 1; continue; }
        try {
          sonTalep = await ornekYukle(evrakId, [file], { index: i + 1, count: eslesmeler.length });
          basarili += 1;
        } catch (_) { hatali += 1; }
      }
      if (sonTalep) await mailMetniniTazele(sonTalep);
      notify(
        hatali === 0
          ? `${basarili} örnek dosya eklendi — maile ek olarak gidecek`
          : `${basarili} eklendi, ${hatali} başarısız.`,
        hatali === 0 ? 'success' : (basarili ? 'warning' : 'error')
      );
    });
  };

  // Panodan yapıştırarak da örnek eklenebilsin (ekran görüntüsü/kopyalanan dosya)
  usePanoDosyaYapistir((dosyalar) => topluDosyaSecildi(dosyalar), { aktif: !loading && !busy });

  const taslagiHazirla = async () => {
    if (kayitSuruyorRef.current || ornekIslemiSuruyorRef.current || busy || mailIslemi.current) return;
    if (!devamModu && !kaydedilmemis && !metinDegisti && !metinBayat && mail.body) { mailiGoster(true); return; }
    const yenidenOlustur = metinDegisti || kaydedilmemis || metinBayat;
    if (yenidenOlustur && (talep.mailGovdesi || mailElleDegistiRef.current) && !window.confirm('Talep metni veya evraklar değişti. Mail taslağındaki düzenlemeler yerine güncel bilgilerle yeni taslak oluşturulsun mu?')) return;
    const islem = mailIsleminiBaslat('hazirla');
    if (!islem) return;
    clearTimeout(otomatikZamanlayiciRef.current);
    try {
      const g = await svc.talepGuncelle(id, {
        istenenEvraklar: gonderilecekSatirlar(evraklarRef.current.filter((e) => String(e.ad || '').trim())),
        talepMetni
      });
      if (mailIslemi.current !== islem) return;
      setTalep(g); setEvraklar(listeyiAnahtarla(g.istenenEvraklar)); setKaydedilmemis(false);
      setMetinDegisti(false);
      const m = yenidenOlustur ? await svc.mailOnizle(id, { sablon: true }) : await svc.mailOnizle(id);
      if (mailIslemi.current !== islem) return;
      if (yenidenOlustur && (g.mailGovdesi || g.mailKonusu)) {
        const temiz = await svc.talepGuncelle(id, { mailGovdesi: '', mailKonusu: '' });
        if (mailIslemi.current !== islem) return;
        setTalep(temiz);
      }
      mailGovdeAnlik.current = null;
      setMail({ ...m, to: (m.to || []).join(', '), cc: (m.cc || []).join(', ') });
      if (devamModu) setMailEkleri([]);
      setDevamModu(false);
      mailElleDegistiRef.current = false;
      setMetinBayat(false);
      mailiGoster(true);
    } catch (e) {
      if (mailIslemi.current === islem) { setMetinBayat(true); notify(errMsg(e), 'error'); }
    } finally { mailIsleminiBitir(islem); }
  };

  // ── Mail taslağı (gm modüller: "Maili istediğimiz gibi düzenleyip/kaydedip/silebilelim")
  const virgullu = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

  const mailTaslakKaydet = async () => {
    const islem = mailIsleminiBaslat('mail-kaydet');
    if (!islem) return;
    try {
      const g = await svc.talepGuncelle(id, {
        mailKonusu: mail.subject,
        mailGovdesi: mailGovdeAnlik.current ?? mail.body,
        mailAlicilar: virgullu(mail.to),
        mailCc: virgullu(mail.cc)
      });
      if (mailIslemi.current !== islem) return;
      setTalep(g);
      notify('Mail taslağı kaydedildi');
    } catch (e) { if (mailIslemi.current === islem) notify(errMsg(e), 'error'); }
    finally { mailIsleminiBitir(islem); }
  };

  // Taslağı sil → konu/gövde boşaltılır, önizleme tekrar şablondan üretilir
  const mailTaslakSil = async () => {
    if (busy || mailIslemi.current || kayitSuruyorRef.current) return;
    if (!window.confirm('Kaydedilmiş mail taslağı silinecek ve metin şablondan yeniden üretilecek. Devam edilsin mi?')) return;
    const islem = mailIsleminiBaslat('mail-kaydet');
    if (!islem) return;
    try {
      const m = await svc.mailOnizle(id, { sablon: true, devam: devamModu });
      if (mailIslemi.current !== islem) return;
      const g = await svc.talepGuncelle(id, { mailKonusu: '', mailGovdesi: '' });
      if (mailIslemi.current !== islem) return;
      setTalep(g); // "kaydedilmiş taslak" uyarısı ve Taslağı Sil düğmesi hemen güncellensin
      mailGovdeAnlik.current = null;
      setMail((p) => ({ ...p, subject: m.subject || '', body: m.body || '' }));
      mailElleDegistiRef.current = false;
      setMetinBayat(false);
      notify('Taslak silindi — şablon metni yüklendi');
    } catch (e) { if (mailIslemi.current === islem) notify(errMsg(e), 'error'); }
    finally { mailIsleminiBitir(islem); }
  };

  // ── Mail
  const mailGonder = async () => {
    const body = mailGovdeAnlik.current ?? mail.body;
    if (mailOnizlemeIstegi.current || !mail.smtpConfigured || !mail.to.includes('@') || !htmlMetin(body).trim()) return;
    if (mailEkBoyutu > MAIL_EK_SINIRI) { notify('Eklerin toplamı 20 MB\'ı geçmesin — mail sunucusu büyük maili reddeder.', 'warning'); return; }
    const islem = mailIsleminiBaslat('mail');
    if (!islem) return;
    if (mailEkleri.length) setMailYukleme({ fileName: mailEkleri.length > 1 ? `${mailEkleri.length} ek` : mailEkleri[0].name, pct: 0, loaded: 0, total: mailEkBoyutu });
    try {
      const ekEvrakIdler = devamModu ? [] : [...gidecekEkIdler].sort();
      const ekOrnekler = ekAdaylari.filter((e) => ekEvrakIdler.includes(String(e._id)))
        .flatMap((e) => ornekDosyalari(e).map((o) => JSON.stringify([String(e._id), o.fileUrl || '', o.filePath || '', o.dosyaAdi || ''])))
        .sort();
      const icerik = { to: mail.to, cc: mail.cc, subject: mail.subject, body, ekEvrakIdler, ekOrnekler };
      const istek = await mailGonderimIstegi('islem-evrak', id, {
        ...icerik, ekler: mailEkleri.map((f) => [f.name, f.size, f.type, f.lastModified])
      });
      if (mailIslemi.current !== islem) return;
      const sonuc = await svc.mailGonder(id, { ...icerik, istekId: istek.istekId }, mailEkleri,
        (p) => setMailYukleme((o) => (o ? { ...o, ...p } : o)));
      istek.tamamla(sonuc);
      if (mailIslemi.current !== islem) return;
      if (sonuc.talep) setTalep(sonuc.talep);
      if (devamModu) {
        setMail((p) => ({ ...p, body: '', subject: '' }));
        mailGovdeAnlik.current = null;
      }
      setDevamModu(false);
      setMailEkleri([]);
      mailiGoster(false);
      const uyari = mailGonderimUyarilari(sonuc);
      notify(uyari || `Mail gönderildi${sonuc.ekSayisi ? ` · ${sonuc.ekSayisi} ek` : ''} ✅`, uyari ? 'warning' : 'success');
    } catch (e) {
      if (mailIslemi.current === islem) {
        notify(e?.response?.data?.message || e?.kullaniciMesaji || 'Gönderim sonucu alınamadı. Aynı taslakla yeniden deneyerek sonucu kontrol edin.', 'error');
        if (e?.response?.data?.code === 'MAIL_EK_DEGISTI') {
          const guncel = await svc.talepDetay(id).catch(() => null);
          if (guncel && mailIslemi.current === islem) {
            setTalep(guncel);
            setEvraklar(listeyiAnahtarla(guncel.istenenEvraklar));
          }
        }
      }
    } finally { mailIsleminiBitir(islem); setMailYukleme(null); }
  };

  // Firmanın eklediği belge satırı (yüklenmiş dosya varsa o ayrıca durur)
  const firmaEkiniKaldir = async (b) => {
    if (!window.confirm(`Firmanın eklediği "${b.ad}" satırı kaldırılsın mı?`)) return;
    try { setTalep(await svc.firmaEkiSil(id, b._id)); notify('Firmanın eklediği belge kaldırıldı'); }
    catch (e) { notify(errMsg(e), 'error'); }
  };

  const mailEkiniLinktenKaldir = async (ek) => {
    if (!window.confirm(`"${ek.dosyaAdi}" yükleme linkinden kaldırılsın mı? Gönderilmiş mail değişmez.`)) return;
    try { setTalep(await svc.mailEkiSil(id, ek._id)); notify('Ek linkten kaldırıldı'); }
    catch (e) { notify(errMsg(e), 'error'); }
  };

  const linkKopyala = async () => {
    try {
      const link = mail.uploadLink || (await svc.linkUret(id)).uploadLink;
      await navigator.clipboard.writeText(link);
      setMail((p) => ({ ...p, uploadLink: link }));
      notify('Yükleme linki kopyalandı');
    } catch (e) { notify(errMsg(e), 'error'); }
  };

  // Gerçek dosya mevcut yetkili API'den gelir; belge dış görüntüleme servisine gitmez.
  const dosyaAc = (dosya) => setOnizleme({
    ad: dosya.orijinalAd || dosya.dosyaAdi || 'dosya',
    mimeType: dosya.mimeType,
    yukle: (signal) => svc.dosyaIndir(id, dosya._id, signal)
  });

  // 📦 Müşteri (21.09.2026): "Yüklenen evrakları tek tek değil de toplu bir şekilde indirebilme özelliği
  // ekleyebilirsek çok işimize yarar." Sunucu hepsini evrak adına göre klasörlü tek ZIP yapıyor.
  const topluIndir = async () => {
    if (ornekIslemiSuruyorRef.current) return;
    setBusy('toplu-indir');
    try {
      const res = await svc.topluIndir(id);
      const baslik = res.headers?.['content-disposition'] || '';
      const eslesme = baslik.match(/filename\*=UTF-8''([^;]+)/i);
      let ad = `${talep?.firmaAdi || 'Firma'} - Evraklar.zip`;
      try { if (eslesme) ad = decodeURIComponent(eslesme[1]); } catch (_) { /* kodlanmamış ad */ }
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = ad;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => window.URL.revokeObjectURL(url), 60000);
      notify('Evraklar ZIP olarak indirildi');
    } catch (e) {
      let mesaj = 'Evraklar indirilemedi.';
      try { mesaj = JSON.parse(await e?.response?.data?.text())?.message || mesaj; } catch (x) { /* düz metin */ }
      notify(mesaj, 'error');
    } finally { setBusy(''); }
  };

  // 🔁 Eksik / hatalı — tekrar iste: evrak "gelmedi"ye döner (dosya silinmez), firma yükleme sayfasında
  // notu görür; devam maili bu evrakları notuyla listeler.
  const tekrarIste = async (evrakId, evrakAdi) => {
    if (ornekIslemiSuruyorRef.current) return;
    const not = window.prompt(`"${evrakAdi}" tekrar istenecek. Firmaya iletilecek not (ör. "Kaşe/imza eksik", "Güncel tarihli olmalı"):`, '');
    if (not === null) return;
    setBusy(`tekrar-${evrakId}`);
    try {
      const g = await svc.tekrarIste(id, evrakId, not);
      setTalep(g); setEvraklar(listeyiAnahtarla(g.istenenEvraklar));
      notify(`"${evrakAdi}" tekrar istenecek — devam mailiyle firmaya bildirin`);
    } catch (e) { notify(errMsg(e), 'error'); } finally { setBusy(''); }
  };
  const tekrarIstemeGeriAl = async (evrakId, evrakAdi) => {
    if (ornekIslemiSuruyorRef.current) return;
    setBusy(`tekrar-${evrakId}`);
    try {
      const g = await svc.tekrarIstemeGeriAl(id, evrakId);
      setTalep(g); setEvraklar(listeyiAnahtarla(g.istenenEvraklar));
      notify(`"${evrakAdi}" için tekrar isteme geri alındı`);
    } catch (e) { notify(errMsg(e), 'error'); } finally { setBusy(''); }
  };
  // Devam maili: aynı bağlantı, yalnız bekleyen / eksik-hatalı evraklar. Metin gönderilmeden düzenlenebilir.
  const devamMailiHazirla = async () => {
    const islem = mailIsleminiBaslat('devam');
    if (!islem) return;
    try {
      const m = await svc.mailOnizle(id, { devam: true });
      if (mailIslemi.current !== islem) return;
      mailGovdeAnlik.current = null;
      setMail({ ...m, to: (m.to || []).join(', '), cc: (m.cc || []).join(', ') });
      if (!devamModu) setMailEkleri([]);
      mailElleDegistiRef.current = true; // evrak listesi kaydı bu metni şablonla ezmesin
      setMetinBayat(false);
      setDevamModu(true);
      mailiGoster(true);
      if (!m.bekleyenSayisi) notify('Bekleyen evrak yok — önce gelen evraklarda "Eksik / Hatalı" işaretleyin', 'warning');
    } catch (e) { if (mailIslemi.current === islem) notify(errMsg(e), 'error'); }
    finally { mailIsleminiBitir(islem); }
  };

  const yuklenenSil = async (dosyaId) => {
    if (!window.confirm('Bu dosyayı silmek istediğinize emin misiniz?')) return;
    try {
      const g = await svc.yuklenenSil(id, dosyaId);
      setTalep(g);
      notify('Dosya silindi');
    } catch (e) { notify(errMsg(e), 'error'); }
  };

  if (kaldirildi) return <Alert severity="success">Evrak talebi kaldırıldı. Yükleme bağlantısı kapatıldı.</Alert>;
  if (loading) {
    return <Box sx={{ p: 4, display: 'flex', justifyContent: 'center' }}><CircularProgress /></Box>;
  }
  if (!talep) {
    return <Box sx={{ p: 4 }}><Alert severity="error">Talep bulunamadı.</Alert></Box>;
  }

  // Devam mailinde örnek dosya yeniden eklenmez (firmada zaten var)
  const ornekliEvraklar = devamModu ? [] : ekAdaylari;
  const tekrarIstenenler = (talep.istenenEvraklar || []).filter((e) => e.tekrarIstemeTarihi);
  const evrakDurumlari = istenenEvrakDurumlari(evraklar, talep.yuklenenEvraklar);
  const dosyasiOlmayanlar = evrakDurumlari.filter(({ dosyaGeldi }) => !dosyaGeldi);
  const yanitGelenSayisi = evrakDurumlari.filter(({ dosyaGeldi, nedenBildirildi }) => dosyaGeldi || nedenBildirildi).length;
  const mailGecmisi = talep.mailGecmisi || [];

  return (
    <>
      <Box sx={gomulu ? { p: { xs: 0, md: 0.5 } } : { p: { xs: 1.5, md: 3 }, maxWidth: 1100, mx: 'auto' }}>
        {/* Başlık */}
        <Paper sx={{ p: 2, mb: 2, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          {onGeri && <IconButton onClick={onGeri}><ArrowBackIcon /></IconButton>}
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>{talep.firmaAdi}</Typography>
            <Typography variant="body2" color="text.secondary">
              {talep.islemTuruAdi}{talep.varyantAd ? ` · ${talep.varyantAd}` : ''}
            </Typography>
          </Box>
          {/* Belge Takip'ten açılan talepte oraya dönüş (pencerede zaten Belge Takip'teyiz) */}
          {!gomulu && talep.dosyaTakipOzet && (
            <Tooltip title="Bu evrak talebinin açıldığı Belge Takip talebine git">
              <Chip size="small" variant="outlined" color="primary"
                label={`Belge Takip: ${talep.dosyaTakipOzet.talepTuru || talep.dosyaTakipOzet.takipId || 'talep'}`}
                onClick={() => navigate(`/dosya-takip/${talep.dosyaTakip}?sekme=mail`)} />
            </Tooltip>
          )}
          {tur?.varyantlar?.length > 0 && (
            <TextField
              select size="small" label="Tür" value={talep.varyantKod || ''}
              onChange={(e) => varyantDegistir(e.target.value)}
              disabled={!!busy} sx={{ minWidth: 150 }}
            >
              {tur.varyantlar.map((v) => <MenuItem key={v.kod} value={v.kod}>{v.ad}</MenuItem>)}
            </TextField>
          )}
          <Tooltip title={mail.uploadLink || 'Link üretilecek'}>
            <Chip icon={<ContentCopyIcon />} label="Yükleme linki" onClick={linkKopyala} color="info" size="small" />
          </Tooltip>
          <Tooltip title="Yenile"><span><IconButton onClick={yukle} disabled={!!busy || otomatikKayit === 'kaydediliyor'}><RefreshIcon /></IconButton></span></Tooltip>
          {kaldirabilir && <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} disabled={!!busy || otomatikKayit === 'kaydediliyor'}
            onClick={() => { setSilmeHatasi(''); setSilmeAcik(true); }}>Talebi Kaldır</Button>}
        </Paper>

        {/* 1) İstenen evraklar — açılır/kapanır (müşteri, 21.09.2026) */}
        <Paper sx={{ p: 2, mb: 2 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: evrakListesiAcik ? 1 : 0 }} flexWrap="wrap" useFlexGap spacing={1}>
            <Box
              role="button"
              tabIndex={0}
              aria-expanded={evrakListesiAcik}
              onClick={() => setEvrakListesiAcik((a) => !a)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEvrakListesiAcik((a) => !a); } }}
              sx={{ display: 'flex', alignItems: 'center', gap: 0.75, cursor: 'pointer', userSelect: 'none', minWidth: 0 }}
            >
              <ExpandMoreIcon sx={{ transition: 'transform .2s', transform: evrakListesiAcik ? 'rotate(0deg)' : 'rotate(-90deg)', color: '#64748b' }} />
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>1. İstenen Evraklar ({evraklar.length})</Typography>
              {/* Kapalıyken de özet görünsün: kaçı mailde isteniyor, kaçı geldi */}
              <Typography variant="caption" color="text.secondary" noWrap>
                · mailde istenen {evraklar.filter((e) => e.zorunlu !== false).length}
                {' '}· yanıt gelen {yanitGelenSayisi}
                {!evrakListesiAcik ? ' — açmak için tıklayın' : ''}
              </Typography>
            </Box>
            <Stack direction="row" spacing={1}>
              <Button size="small" startIcon={<AddIcon />} onClick={evrakEkle} disabled={ornekIslemiSuruyor || busy === 'hazirla'}>Satır Ekle</Button>
              <Button size="small" variant="contained" startIcon={<SaveIcon />}
                onClick={() => evraklariKaydet()} disabled={!!busy}>Kaydet</Button>
            </Stack>
          </Stack>

          <Collapse in={evrakListesiAcik} timeout="auto" unmountOnExit={false}>

          {/* 📎 Toplu örnek yükleme — satır satır "Örnek" düğmesine basmak yerine
              hepsini bir kerede bırak, sistem dosya adına göre satırlara dağıtsın */}
          <Box
            component="label"
            onDragOver={(ev) => ev.preventDefault()}
            onDrop={(ev) => { ev.preventDefault(); topluDosyaSecildi(ev.dataTransfer?.files); }}
            sx={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              gap: 0.25, py: 1.5, px: 2, mb: 1.5, textAlign: 'center',
              border: '2px dashed #e2e8f0', background: '#fafafa',
              cursor: ornekIslemiSuruyor ? 'not-allowed' : 'pointer',
              opacity: ornekIslemiSuruyor ? 0.6 : 1
            }}
          >
            <Typography variant="body2" sx={{ color: '#475569', fontWeight: 500 }}>
              <AttachFileIcon sx={{ fontSize: 16, verticalAlign: 'text-bottom', mr: 0.5 }} />
              Örnek dosyaları buraya toplu bırakın
            </Typography>
            <Typography variant="caption" sx={{ color: '#94a3b8' }}>
              Tıklayıp çoklu seçebilir veya Ctrl/⌘+V ile yapıştırabilirsiniz • dosyalar
              adlarına göre satırlara otomatik eşleştirilir, onaydan önce düzeltebilirsiniz
            </Typography>
            <input hidden multiple type="file" accept={EVRAK_ACCEPT}
              onChange={(ev) => { topluDosyaSecildi(ev.target.files); if (ev.target) ev.target.value = ''; }}
              disabled={!!busy} />
          </Box>

          {/* 📤 Örnek/şablon dosya yükleme göstergesi */}
          <UploadProgress active={!!yukleme} {...(yukleme || {})} />

          <Stack spacing={1}>
            {evraklar.map((e, i) => (
              <EvrakSatiri
                key={e._anahtar || e._id || i}
                e={e}
                i={i}
                sonSatir={i === evraklar.length - 1}
                ornekKilitli={ornekIslemiSuruyor || busy === 'hazirla'}
                indirmeKilitli={kaydedilmemis || ornekIslemiSuruyor}
                suruklemeProps={satirProps(i)}
                onDegistir={evrakDegistir}
                onMaildeIste={maildeIsteDegisti}
                onTasi={evrakTasi}
                onSil={evrakSil}
                onOrnekSec={ornekSecildiSabit}
                onOrnekAc={ornekAcSabit}
              />
            ))}
            {evraklar.length === 0 && (
              <Typography variant="body2" color="text.secondary">Henüz evrak eklenmedi. "Satır Ekle" ile başlayın.</Typography>
            )}
          </Stack>
          </Collapse>
        </Paper>

        <Paper sx={{ p: 2, mb: 2 }}>
          <TextField label="Talep metni" fullWidth multiline minRows={5} value={talepMetni}
            disabled={busy === 'hazirla'}
            inputProps={{ maxLength: 3000 }} helperText={`${talepMetni.length}/3000 karakter`}
            onChange={(e) => { if (!mailIslemi.current) { setTalepMetni(e.target.value); setMetinDegisti(true); } }} />
          <Button variant="contained" sx={{ mt: 2 }} onClick={taslagiHazirla}
            disabled={!!busy || otomatikKayit === 'kaydediliyor'}>Mail Taslağı Hazırla</Button>
        </Paper>
        <Dialog fullScreen open={mailAcik} onClose={mailiKapat}>
          <DialogTitle><Button startIcon={<ArrowBackIcon />} onClick={mailiKapat} disabled={!!busy}>Evraklara dön</Button> Mail Taslağı</DialogTitle>
          <DialogContent>
        {/* 2) Mail */}
        <Paper sx={{ p: 2, mb: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
            2. Mail Gönderimi{devamModu ? ' — Devam Maili' : ''}
          </Typography>
          {devamModu && (
            <Alert severity="info" icon={<ForwardToInboxIcon />} sx={{ mb: 1 }}>
              Devam maili: yalnız henüz gelmeyen ve "eksik / hatalı" işaretlenen evraklar istenir. Bağlantı ilk
              maildekiyle <strong>aynı</strong>; firma aynı sayfadan yükler. Metni gönderimden önce düzenleyebilirsiniz.
            </Alert>
          )}
          {!mail.smtpConfigured && <Alert severity="info" sx={{ mb: 1 }}>SMTP yapılandırılmamış — gönderim devre dışı.</Alert>}
          {/* Taslak durumu görünür olsun: kullanıcı "kaydetmiyor" sanmasın */}
          {devamModu ? null : talep.mailGovdesi ? (
            <Alert severity="success" sx={{ mb: 1 }}>
              Kaydedilmiş taslak kullanılıyor — sayfayı yenilesen de bu metin kalır.
              Evrak listesini değiştirdiysen metni elle güncelle ya da <strong>Taslağı Sil</strong> ile şablondan yeniden üret.
            </Alert>
          ) : (
            <Alert severity="info" sx={{ mb: 1 }}>
              Metin şablondan üretiliyor. Düzenlemelerinin kalıcı olması için <strong>Taslağı Kaydet</strong>'e bas —
              aksi halde sayfa yenilendiğinde şablon metni geri gelir.
            </Alert>
          )}
          {metinBayat && !talep.mailGovdesi && (
            <Alert severity="warning" sx={{ mb: 1 }}
              action={
                <Button size="small" color="inherit" sx={{ textTransform: 'none' }} disabled={!!busy || mailOnizleniyor}
                  onClick={() => {
                    if (window.confirm('Mail metnine elle yaptığınız değişiklikler silinip metin güncel evrak listesine göre yeniden oluşturulacak. Devam edilsin mi?')) {
                      mailMetniniTazele(talep, { zorla: true });
                    }
                  }}>
                  Metni yenile
                </Button>
              }>
              Evrak listesi değişti; mail metnini elle düzenlediğiniz için metin otomatik güncellenmedi.
            </Alert>
          )}

          {ornekliEvraklar.length > 0 && (
            <Box sx={{ mb: 1.5, p: 1.25, bgcolor: '#f8fafc', border: '1px dashed #cbd5e1' }}>
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569', display: 'block', mb: 0.5 }}>
                Maile eklenecek örnek dosyalar:
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {ornekliEvraklar.map((e) => {
                  const secili = !kaldirilanEkler.includes(String(e._id));
                  return (
                    <Chip
                      key={e._id} size="small" disabled={!!busy}
                      label={ornekDosyalari(e).map((o) => o.dosyaAdi).join(' · ')}
                      color={secili ? 'primary' : 'default'}
                      variant={secili ? 'filled' : 'outlined'}
                      onClick={() => setKaldirilanEkler((p) =>
                        secili ? [...p, String(e._id)] : p.filter((x) => x !== String(e._id)))}
                    />
                  );
                })}
              </Stack>
            </Box>
          )}

          <Stack spacing={1.5}>
            <TextField label="Kime" size="small" fullWidth value={mail.to} disabled={!!busy}
              onChange={(e) => setMail((p) => ({ ...p, to: e.target.value }))}
              placeholder="firma@ornek.com (virgülle birden fazla)" />
            <TextField label="CC" size="small" fullWidth value={mail.cc} disabled={!!busy}
              onChange={(e) => setMail((p) => ({ ...p, cc: e.target.value }))} placeholder="isteğe bağlı" />
            <TextField label="Konu" size="small" fullWidth value={mail.subject} disabled={!!busy}
              onChange={(e) => { mailDuzenlendi(); setMail((p) => ({ ...p, subject: e.target.value })); }} />
            {/* Müşteri (13.10.2026): "Buraya mail düzenleme aparatı koyabilir miyiz?" — Gmail benzeri araç çubuğu */}
            <ZenginMetinEditoru etiket="İçerik" value={mail.body} disabled={!!busy}
              onDuzenleme={(html) => { mailGovdeAnlik.current = html; mailDuzenlendi(); }}
              onChange={(html) => setMail((p) => ({ ...p, body: html }))}
              yardim="Metni istediğiniz gibi düzenleyip biçimlendirebilirsiniz — mail bu haliyle gönderilir." />
            <Box>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Button component="label" size="small" variant="outlined" startIcon={<AttachFileIcon />} sx={{ textTransform: 'none' }} disabled={!!busy}>
                  Dosya Ekle (yalnız bu mail)
                  <input hidden multiple type="file" accept={EVRAK_ACCEPT} disabled={!!busy}
                    onChange={(e) => { const yeni = Array.from(e.target.files || []); e.target.value = ''; setMailEkleri((o) => [...o, ...yeni]); }} />
                </Button>
                {mailEkleri.map((f, i) => (
                  <Chip key={`${f.name}-${i}`} size="small" icon={<AttachFileIcon />}
                    label={`${f.name} · ${Math.max(1, Math.round((f.size || 0) / 1024))} KB`}
                    onDelete={busy ? undefined : () => setMailEkleri((o) => o.filter((_, j) => j !== i))} />
                ))}
              </Stack>
              {mailEkBoyutu > MAIL_EK_SINIRI && (
                <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>
                  Eklerin toplamı {(mailEkBoyutu / 1048576).toFixed(1)} MB — 20 MB'ı geçmesin.
                </Typography>
              )}
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                Buradan eklenen dosyalar maille birlikte firmanın yükleme linkinde de indirilebilir.
              </Typography>
              {/* Müşteri (23.10.2026): maile özel ekler linke de dahil — daha önce gidenler buradan linkten kaldırılabilir */}
              {(talep.mailEkleri || []).length > 0 && (
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
                  <Typography variant="caption" sx={{ fontWeight: 700 }}>Linkte duran mail ekleri:</Typography>
                  {talep.mailEkleri.map((ek) => (
                    <Chip key={ek._id} size="small" variant="outlined" icon={<AttachFileIcon />} label={ek.dosyaAdi}
                      onDelete={busy ? undefined : () => mailEkiniLinktenKaldir(ek)} />
                  ))}
                </Stack>
              )}
              <UploadProgress active={busy === 'mail' && !!mailYukleme} {...(mailYukleme || {})} />
            </Box>
          </Stack>

          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 2 }} flexWrap="wrap" useFlexGap>
            <Typography variant="caption" color="text.secondary">
              {talep.mailGonderimSayisi > 0
                ? `${talep.mailGonderimSayisi} kez gönderildi · Son: ${new Date(talep.sonMailTarihi).toLocaleString('tr-TR')}`
                : 'Henüz gönderilmedi'}
              {mailGecmisi.length > 0 && mailGecmisi.map((g, i) => (
                <Box component="span" key={`${g.tarih}-${i}`} sx={{ display: 'block' }}>
                  {i + 1}. {g.tur === 'devam' ? 'Devam maili' : 'İlk talep'} · {new Date(g.tarih).toLocaleString('tr-TR')}
                  {g.gonderenAdi ? ` · ${g.gonderenAdi}` : ''}
                  {g.reddedilenler?.length ? ` · SMTP reddetti: ${g.reddedilenler.join(', ')}` : ''}
                </Box>
              ))}
            </Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Button size="small" startIcon={<SaveIcon />} onClick={mailTaslakKaydet} disabled={!!busy || mailOnizleniyor}>
                Taslağı Kaydet
              </Button>
              <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} onClick={mailTaslakSil}
                disabled={!!busy || mailOnizleniyor || !talep.mailGovdesi}>
                Taslağı Sil
              </Button>
              <Button variant="contained" startIcon={busy === 'mail' ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
                onClick={mailGonder} disabled={!!busy || mailOnizleniyor || !mail.smtpConfigured || !mail.to.includes('@') || !htmlMetin(mail.body).trim()}>
                SMTP ile Gönder
              </Button>
            </Stack>
          </Stack>
        </Paper>

          </DialogContent>
        </Dialog>

        {/* 3) Gelen evraklar */}
        <Paper sx={{ p: 2 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }} flexWrap="wrap" useFlexGap spacing={1}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              3. Firmadan Gelen Evraklar ({(talep.yuklenenEvraklar || []).length + nedenler.length})
            </Typography>
            {talep.mailGonderimSayisi > 0 && (
              <Tooltip title="Eksik ya da hatalı gelenleri ve hâlâ beklenenleri AYNI bağlantıyla yeniden iste">
                <Button size="small" variant="contained" color="warning" onClick={devamMailiHazirla}
                  disabled={!!busy || otomatikKayit === 'kaydediliyor'} startIcon={busy === 'devam' ? <CircularProgress size={14} color="inherit" /> : <ForwardToInboxIcon />}
                  sx={{ textTransform: 'none' }}>
                  Devam Maili Hazırla
                </Button>
              </Tooltip>
            )}
            {(talep.yuklenenEvraklar || []).length > 0 && (
              <Button size="small" variant="outlined" onClick={topluIndir} disabled={ornekIslemiSuruyor || busy === 'toplu-indir'}
                startIcon={busy === 'toplu-indir' ? <CircularProgress size={14} /> : <FolderZipIcon />}
                sx={{ textTransform: 'none' }}>
                {busy === 'toplu-indir' ? 'Hazırlanıyor…' : 'Tümünü İndir (ZIP)'}
              </Button>
            )}
          </Stack>
          {(talep.yuklenenEvraklar || []).length === 0 && nedenler.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              Henüz yükleme yok. Firma maildeki bağlantıdan dosya yükleyince burada listelenir.
            </Typography>
          )}
          {tekrarIstenenler.length > 0 && (
            <Box sx={{ mb: 1.5, p: 1.25, border: '1px solid #fca5a5', bgcolor: '#fef2f2', borderRadius: 1 }}>
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#b91c1c', display: 'block', mb: 0.5 }}>
                Tekrar istenen evraklar ({tekrarIstenenler.length})
              </Typography>
              <Stack spacing={0.5}>
                {tekrarIstenenler.map((e) => (
                  <Box key={`tekrar-${e._id}`} sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Chip size="small" label={e.ad} color="error" variant="outlined" />
                    <Chip size="small" label={e.geldiMi ? 'Yeni dosya geldi' : 'Bekleniyor'} color={e.geldiMi ? 'success' : 'warning'} />
                    <Typography variant="body2" sx={{ flex: 1, minWidth: 160 }}>
                      {e.tekrarIstemeNotu || '(not yok)'}
                      <Typography component="span" variant="caption" color="text.secondary">
                        {' · '}{new Date(e.tekrarIstemeTarihi).toLocaleString('tr-TR')}{e.tekrarIsteyenAdi ? ` · ${e.tekrarIsteyenAdi}` : ''}
                      </Typography>
                    </Typography>
                    <Button size="small" onClick={() => tekrarIstemeGeriAl(e._id, e.ad)} disabled={ornekIslemiSuruyor || busy === `tekrar-${e._id}`}
                      sx={{ textTransform: 'none' }}>
                      Geri al
                    </Button>
                  </Box>
                ))}
              </Stack>
            </Box>
          )}
          <Stack spacing={1}>
            {/* Müşteri (29.09.2026): "Yükleyemiyorum notu gönderince istenen evraklar içinde
                görünmek yerine, firmadan gelen evraklar kısmında görünme şansı var mı acaba?" */}
            {nedenler.map((e) => (
              <Box key={`neden-${e._id}`} sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px dashed #e2e8f0', pb: 0.75 }}>
                <Chip size="small" variant="outlined" color="warning" label={e.ad} />
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {e.nedenBildirimTarihi ? new Date(e.nedenBildirimTarihi).toLocaleString('tr-TR') : '—'}
                </Typography>
                <Typography variant="body2" sx={{ flex: 1, minWidth: 160 }}>
                  Yükleyemedi: {e.yuklenememeNedeni}
                </Typography>
                {(!e.tekrarIstemeTarihi || new Date(e.nedenBildirimTarihi) > new Date(e.tekrarIstemeTarihi)) && (
                  <Button size="small" color="warning" startIcon={<ReplayIcon />} onClick={() => tekrarIste(e._id, e.ad)}
                    disabled={ornekIslemiSuruyor || busy === `tekrar-${e._id}`} sx={{ textTransform: 'none' }}>
                    Kabul etme, tekrar iste
                  </Button>
                )}
              </Box>
            ))}
            {/* Firmanın yükleme sayfasından kendi eklediği belgeler (müşteri, 13.10.2026) — dosyası henüz gelmeyenler */}
            {(talep.firmaEkBelgeleri || [])
              .filter((b) => !(talep.yuklenenEvraklar || []).some((y) => String(y.istenenEvrakId) === String(b._id)))
              .map((b) => (
                <Box key={b._id} sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px dashed #e2e8f0', pb: 0.75 }}>
                  <Chip size="small" color="info" label="Firma ekledi" />
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 160 }}>{b.ad} — dosyası henüz yüklenmedi</Typography>
                  {b.ekleyenAdi && <Typography variant="caption" color="text.secondary">{b.ekleyenAdi}</Typography>}
                  <Tooltip title="Firmanın listesinden kaldır">
                    <IconButton size="small" color="error" aria-label={`${b.ad} kaldır`} onClick={() => firmaEkiniKaldir(b)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Box>
              ))}
            {(talep.yuklenenEvraklar || []).map((y) => (
              <Box key={y._id} sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px dashed #e2e8f0', pb: 0.75 }}>
                {(talep.firmaEkBelgeleri || []).some((b) => String(b._id) === String(y.istenenEvrakId)) && (
                  <Chip size="small" color="info" label="Firma eki" />
                )}
                {y.istenenEvrakAdi && <Chip size="small" variant="outlined" label={y.istenenEvrakAdi} />}
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {new Date(y.yuklemeTarihi).toLocaleString('tr-TR')}
                </Typography>
                <Typography variant="body2" sx={{ flex: 1, minWidth: 160 }} noWrap>{y.orijinalAd || y.dosyaAdi}</Typography>
                {y.yukleyenAdi && <Typography variant="caption" color="text.secondary">{y.yukleyenAdi}</Typography>}
                <Button size="small" onClick={() => dosyaAc(y)} aria-label={`${y.orijinalAd || y.dosyaAdi} önizle`}>
                  Aç
                </Button>
                {y.istenenEvrakId && (() => {
                  const ev = (talep.istenenEvraklar || []).find((e) => String(e._id) === String(y.istenenEvrakId));
                  // Bu dosya tekrar istemeden ÖNCE geldiyse artık sayılmıyor — satırda belli olsun
                  const eski = ev?.tekrarIstemeTarihi && new Date(y.yuklemeTarihi) <= new Date(ev.tekrarIstemeTarihi);
                  if (eski) return <Chip size="small" color="error" variant="outlined" label="Eksik / hatalı" />;
                  if (!ev) return null; // düzeltilmiş dosya da hatalıysa yeniden işaretlenebilir
                  return (
                    <Tooltip title="Dosya eksik ya da yanlış: evrak yeniden istenir, firma aynı bağlantıdan yükler">
                      <Button size="small" color="warning" startIcon={<ReplayIcon />} onClick={() => tekrarIste(ev._id, ev.ad)}
                        disabled={ornekIslemiSuruyor || busy === `tekrar-${ev._id}`} sx={{ textTransform: 'none' }}>
                        Eksik / Hatalı
                      </Button>
                    </Tooltip>
                  );
                })()}
                <Tooltip title="Sil">
                  <IconButton size="small" color="error" onClick={() => yuklenenSil(y._id)}>
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </Box>
            ))}
          </Stack>
          <Box component="section" aria-labelledby="yuklenmeyen-evraklar-baslik" sx={{ mt: 2 }}>
            <Typography id="yuklenmeyen-evraklar-baslik" variant="subtitle2" sx={{ fontWeight: 700 }}>
              Yüklenmeyen İstenen Evraklar ({dosyasiOlmayanlar.length})
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1 }}>
              Mailde istenen: {evrakDurumlari.length} · Dosyası gelen: {evrakDurumlari.length - dosyasiOlmayanlar.length} · Dosyası olmayan: {dosyasiOlmayanlar.length}
            </Typography>
            {dosyasiOlmayanlar.length ? <Stack component="ul" spacing={1} sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {dosyasiOlmayanlar.map(({ evrak, sira, nedenBildirildi }) => (
                <Box component="li" key={evrak._anahtar || evrak._id || `beklenen-${sira}`}
                  sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px dashed #e2e8f0', pb: 0.75 }}>
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 160, overflowWrap: 'anywhere' }}>{sira}. {evrak.ad}</Typography>
                  <Chip size="small" variant="outlined" color="warning" label={nedenBildirildi
                    ? 'Dosya yok — neden bildirildi' : (evrak.tekrarIstemeTarihi ? 'Eksik / hatalı — tekrar bekleniyor' : 'Boş')} />
                </Box>
              ))}
            </Stack> : <Typography variant="body2" color="text.secondary">
              {evrakDurumlari.length ? 'Mailde istenen tüm evrakların dosyaları yüklendi.' : 'Mailde istenen evrak yok.'}
            </Typography>}
          </Box>
        </Paper>

        <Divider sx={{ my: 2, opacity: 0 }} />
      </Box>

      <DosyaOnizlemeDialog dosya={onizleme} onClose={() => setOnizleme(null)} />

      {/* 💾 Müşteri (15.09.2026): "istenen evrakları kaydet kısmını sağ alt tarafa da ekleyebilir miyiz her
          seferinde mailde iste dedikten sonra yukarı çıkmak zor oluyor". Kaydedilmemiş değişiklik varken
          sayfanın neresinde olunursa olunsun sağ altta durur; "Mailde iste" kaydının durumunu da gösterir. */}
      {(kaydedilmemis || otomatikKayit) && (
        <Paper elevation={6} sx={{
          position: 'fixed', right: { xs: 12, sm: 24 }, bottom: { xs: 80, sm: 24 }, zIndex: 1250,
          px: 2, py: 1, display: 'flex', alignItems: 'center', gap: 1.5, maxWidth: 'calc(100vw - 24px)',
          borderLeft: '4px solid', borderColor: kaydedilmemis ? 'warning.main' : 'success.main'
        }}>
          {otomatikKayit === 'kaydediliyor' && <CircularProgress size={14} />}
          <Typography variant="body2">
            {otomatikKayit === 'kaydediliyor'
              ? 'Kaydediliyor…'
              : (kaydedilmemis ? 'Evrak listesinde kaydedilmemiş değişiklik var' : 'Kaydedildi ✓')}
          </Typography>
          {kaydedilmemis && (
            <Button size="small" variant="contained" startIcon={<SaveIcon />}
              onClick={() => evraklariKaydet()}
              disabled={!!busy || otomatikKayit === 'kaydediliyor'}>
              Kaydet
            </Button>
          )}
        </Paper>
      )}

      {/* 📎 Toplu örnek yükleme — eşleştirme onayı.
          Otomatik eşleştirme yanılabilir; yüklemeden önce kullanıcı görüp düzeltir. */}
      <Dialog open={topluDialog.open} onClose={() => setTopluDialog({ open: false, eslesmeler: [] })} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>
          Örnek dosyaları eşleştir
          <Typography variant="caption" sx={{ display: 'block', color: '#64748b', fontWeight: 400 }}>
            {topluDialog.eslesmeler.length} dosya • dosya adına göre önerildi, değiştirebilirsiniz
          </Typography>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {topluDialog.eslesmeler.map((x, i) => (
              <Box key={`${x.file.name}-${i}`}>
                <Typography variant="body2" sx={{ fontWeight: 500, wordBreak: 'break-all' }}>
                  {x.file.name}
                  <Typography component="span" variant="caption" sx={{ color: '#94a3b8', ml: 1 }}>
                    {(x.file.size / 1024).toFixed(1)} KB
                  </Typography>
                </Typography>
                <TextField
                  select fullWidth size="small" sx={{ mt: 0.5 }}
                  value={x.evrakIndex}
                  onChange={(ev) => topluEslesmeDegistir(i, Number(ev.target.value))}
                  error={x.evrakIndex < 0}
                  helperText={x.evrakIndex < 0 ? 'Eşleşme bulunamadı — satır seçin veya atlanacak' : ' '}
                >
                  <MenuItem value={-1}><em>Bu dosyayı atla</em></MenuItem>
                  {evraklar.map((e, j) => (
                    <MenuItem key={e._id || j} value={j} disabled={!String(e.ad || '').trim()}>
                      {e.ad || '(adsız satır)'}{ornekDosyalari(e).length ? ' — mevcut örneklere eklenir' : ''}
                    </MenuItem>
                  ))}
                </TextField>
              </Box>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTopluDialog({ open: false, eslesmeler: [] })} sx={{ textTransform: 'none' }}>Vazgeç</Button>
          <Button variant="contained" onClick={topluYukle}
            disabled={!topluDialog.eslesmeler.some((x) => x.evrakIndex >= 0)}
            sx={{ textTransform: 'none' }}>
            {`Yükle (${topluDialog.eslesmeler.filter((x) => x.evrakIndex >= 0).length})`}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={silmeAcik} onClose={() => !busy && setSilmeAcik(false)} fullWidth maxWidth="xs" aria-labelledby="eski-evrak-talebi-kaldir-baslik">
        <DialogTitle id="eski-evrak-talebi-kaldir-baslik">Evrak Talebini Kaldır</DialogTitle>
        <DialogContent>
          <Typography>Bu evrak talebi listeden kaldırılacak ve yükleme bağlantısı kapanacak. Yüklenmiş dosyalar kayıtlarda korunur.</Typography>
          {silmeHatasi && <Alert severity="error" sx={{ mt: 2 }}>{silmeHatasi}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button disabled={!!busy} onClick={() => setSilmeAcik(false)}>Vazgeç</Button>
          <Button color="error" variant="contained" disabled={!!busy} onClick={talebiKaldir}>Talebi Kaldır</Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.message}</Alert> : null}
      </Snackbar>
    </>
  );
};

export default IslemEvrakTalepPaneli;
