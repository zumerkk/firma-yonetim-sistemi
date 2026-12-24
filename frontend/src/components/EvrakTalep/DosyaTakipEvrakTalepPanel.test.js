import React from 'react';
import { createPortal } from 'react-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Panel from './DosyaTakipEvrakTalepPanel';
import DosyaOnizlemeDialog from '../common/DosyaOnizlemeDialog';
import svc from '../../services/evrakTalepService';
import eskiSvc from '../../services/islemEvrakService';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { useAuth } from '../../contexts/AuthContext';

jest.mock('../../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../services/evrakTalepService', () => ({ dosya: jest.fn(), metinler: jest.fn(), listeler: jest.fn(), talepOlustur: jest.fn(), talepKaydet: jest.fn(), talepYayinla: jest.fn(), talepSil: jest.fn(), talepPasif: jest.fn(), ekYukle: jest.fn(), ekKaydet: jest.fn(), ekSil: jest.fn(), ekIndir: jest.fn(), link: jest.fn(), linkKapat: jest.fn() }));
jest.mock('../../services/islemEvrakService', () => ({ dosyaIndir: jest.fn() }));
jest.mock('../../utils/evrakDosyasi', () => ({ dosyayiGoster: jest.fn() }));
jest.mock('../common/DosyaOnizlemeDialog', () => ({ __esModule: true, default: jest.fn(({ dosya, onClose }) => dosya ? <div role="dialog" aria-label="Dosya önizleme"><span>{dosya.ad}</span><button onClick={onClose}>Önizlemeyi kapat</button></div> : null) }));
jest.mock('../common/ZenginMetinEditoru', () => ({ value, onChange, etiket, disabled }) => <textarea aria-label={etiket} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />);

const talep = { _id: 'talep1', talepNo: 1, talepTarihi: '2026-12-05T12:00:00Z', islemTuru: 'grup1', metin: '<p>İlk metin</p>', yayinda: false,
  istenenEvraklar: [{ _id: 'e1', ad: 'Vergi Levhası', zorunlu: true }], ekler: [], erisim: { sayac: 2, sonIp: '192.0.2.4', ilkTarih: '2026-12-05T12:00:00Z', sonTarih: '2026-12-05T13:00:00Z' } };
const dosya = { dosyaTakip: { _id: 'dosya1', firmaAdi: 'Firma A' }, link: { url: 'https://gmplansis.com/evrak-talep/key', aktif: true }, talepler: [] };
beforeEach(() => {
  jest.clearAllMocks(); useAuth.mockReturnValue({ user: { rol: 'kullanici' } });
  DosyaOnizlemeDialog.mockImplementation(({ dosya, onClose }) => dosya ? createPortal(<div role="dialog" aria-label="Dosya önizleme"><span>{dosya.ad}</span><button onClick={onClose}>Önizlemeyi kapat</button></div>, document.body) : null);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn().mockResolvedValue() } });
  svc.dosya.mockResolvedValue(dosya); svc.metinler.mockResolvedValue([{ _id: 'm1', ad: 'Matbu', metin: '<p>Seçilen metin</p>' }]);
  svc.listeler.mockResolvedValue([{ _id: 'grup1', ad: 'Yeni Belge', istenenEvraklar: [{ _id: 'ornek-id', ad: 'Vergi Levhası', zorunlu: true }] }]);
});
const sec = (label, ad) => { fireEvent.mouseDown(screen.getByRole('combobox', { name: label })); fireEvent.click(screen.getByRole('option', { name: ad })); };
const yeniAc = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Yeni Evrak Talebi' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Evrak Talebi' })); await screen.findByRole('dialog');
};
const onizlemeDosyasi = () => DosyaOnizlemeDialog.mock.calls[DosyaOnizlemeDialog.mock.calls.length - 1][0].dosya;

test('metin ve liste seçilip düzenlenen talep açıkça paylaşılır; grup satır kimliği yeni talebe taşınmaz', async () => {
  svc.talepOlustur.mockResolvedValue(talep); svc.talepYayinla.mockResolvedValue({ ...talep, yayinda: true });
  render(<Panel dosyaTakipId="dosya1" />); await yeniAc(); sec('Metin Seçimi', 'Matbu'); sec('Evrak Listesi Seçimi', 'Yeni Belge');
  fireEvent.change(screen.getByLabelText('Talep metni'), { target: { value: '<p>Düzenlenen metin</p>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await waitFor(() => expect(svc.talepYayinla).toHaveBeenCalledWith('talep1'));
  expect(svc.talepOlustur).toHaveBeenCalledWith('dosya1', { metin: '<p>Düzenlenen metin</p>', islemTuruId: 'grup1', varyantKod: '', istenenEvraklar: [{ ad: 'Vergi Levhası', zorunlu: true }] });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('salt okunur personel erişim kaydını ve bağlantıyı görür, talep düzenleyemez', async () => {
  useAuth.mockReturnValue({ user: { rol: 'readonly' } }); svc.dosya.mockResolvedValue({ ...dosya, talepler: [talep] });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  expect(screen.getByText(/Son IP: 192.0.2.4/)).toHaveTextContent('Açılma sayısı: 2');
  expect(screen.getByLabelText('Müşteri bağlantısı')).toHaveValue(dosya.link.url);
  expect(screen.queryByRole('button', { name: 'Yeni Evrak Talebi' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Talebi Kaldır' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /talebini kaldır/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /pasife al|aktifleştir/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Müşteriye Paylaş', exact: true })).not.toBeInTheDocument();
});

test('tamamlanan talepte her müşteri notu ilgili evrakta bir kez görünür, yüklenen dosya sayısı notları etkilemez', async () => {
  const metin = 'İlk satır\nİkinci satır ' + 'x'.repeat(240);
  const kayit = { ...talep, yayinda: true, gonderildi: true, gonderimTarihi: '2026-12-24T10:30:00Z',
    istenenEvraklar: [
      { _id: 'a', ad: 'Yazı' },
      { _id: 'b', ad: 'Proformalar', yuklenememeNedeni: metin, nedenBildirimTarihi: '2026-12-24T10:00:00Z' },
      { _id: 'c', ad: 'Revizeler', yuklenememeNedeni: 'Listeyi güncelleyelim.' }
    ],
    yuklenenEvraklar: ['a', 'b', 'b', 'b', 'c'].map((istenenEvrakId, i) => ({
      _id: 'y' + i, istenenEvrakId, dosyaAdi: 'dosya' + i + '.pdf'
    })) };
  svc.dosya.mockResolvedValue({ ...dosya, talepler: [kayit] });
  render(<Panel dosyaTakipId="dosya1" />);
  const baslik = await screen.findByRole('button', { name: /Talep No: 1/ });
  fireEvent.click(baslik);
  expect(screen.getAllByRole('note')).toHaveLength(2);
  const not = screen.getByRole('note', { name: /Proformalar/ });
  expect(not.textContent).toContain(metin);
  expect(not).toHaveTextContent(new Date('2026-12-24T10:00:00Z').toLocaleString('tr-TR'));
  expect(screen.getByRole('note', { name: /Revizeler/ })).toHaveTextContent('Listeyi güncelleyelim.');
  expect(within(baslik).getByText('2 bilgi notu')).toBeVisible();
  expect(within(baslik).getByText('3/3 evrak')).toBeVisible();
  expect(within(baslik).getByText('TAMAMLANDI')).toBeVisible();
  expect(screen.getByText('Firmadan Gelen Evraklar (5)')).toBeVisible();
});

test('dosyasız not yenilenir, gizli satırlar ve tekrar istemeden önceki notlar güncel yanıt sayılmaz', async () => {
  const oku = (metin) => ({ ...dosya, talepler: [{ ...talep, yayinda: true, istenenEvraklar: [
    { _id: 'a', ad: 'Dilekçe', yuklenememeNedeni: metin },
    { _id: 'b', ad: 'Ek', zorunlu: false, yuklenememeNedeni: 'Gizli not' },
    { _id: 'c', ad: 'Form', yuklenememeNedeni: 'Eski not', nedenBildirimTarihi: '2026-12-01', tekrarIstemeTarihi: '2026-12-02' }
  ] }] });
  svc.dosya.mockResolvedValueOnce(oku('Hazırlanıyor')).mockResolvedValueOnce(oku('Yarın hazır olacak'));
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  expect(screen.getByRole('note')).toHaveTextContent('Hazırlanıyor');
  expect(screen.getAllByText(/Hazırlanıyor/)).toHaveLength(1);
  expect(screen.getByText('1 bilgi notu')).toBeVisible();
  expect(screen.getByText('0/2 evrak')).toBeVisible();
  expect(screen.queryByText(/Eski not|Gizli not/)).not.toBeInTheDocument();
  expect(screen.getByText('Boş')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
  expect(await screen.findByText('Yarın hazır olacak')).toBeVisible();
  expect(screen.queryByText(/Hazırlanıyor/)).not.toBeInTheDocument();
});

test('Pasif talep gri başlıkla açılır, metin ve dosyayla birlikte kaydedilmiş not okunur, evrak indirilebilir', async () => {
  const kayit = { ...talep, istenenEvraklar: [{ ...talep.istenenEvraklar[0], yuklenememeNedeni: 'Eski bilgi' }],
    yuklenenEvraklar: [{ _id: 'y1', istenenEvrakId: 'e1', dosyaAdi: 'vergi.pdf' }] };
  let guncel = { ...dosya, talepler: [kayit] };
  svc.dosya.mockImplementation(async () => guncel);
  svc.talepPasif.mockImplementation(async (_id, pasif) => { guncel = { ...dosya, talepler: [{ ...kayit, pasif }] }; return guncel.talepler[0]; });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ })); expect(screen.getByText('İlk metin')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Talep 1 pasife al' }));
  await screen.findByText('Talep pasife alındı. İçerik okunabilir ve dosyalar indirilebilir.');
  const baslik = screen.getByRole('button', { name: /Talep No: 1/ });
  expect(baslik).toHaveAttribute('aria-expanded', 'false');
  expect(baslik).toHaveStyle({ backgroundColor: '#979797' });
  fireEvent.click(baslik);
  expect(baslik).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('İlk metin')).toBeInTheDocument();
  expect(screen.getByRole('note', { name: /Vergi Levhası/ })).toHaveTextContent('Eski bilgi');
  expect(screen.queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Müşteriye Paylaş', exact: true })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'İndir' }));
  await waitFor(() => expect(dosyayiGoster).toHaveBeenCalled());
  expect(eskiSvc.dosyaIndir).toHaveBeenCalledWith('talep1', 'y1');
  expect(screen.getByRole('button', { name: 'Talep 1 talebini kaldır' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Talep 1 aktifleştir' })); await screen.findByText('Talep aktifleştirildi.');
  fireEvent.click(screen.getByRole('button', { name: /Talep No: 1/ })); expect(screen.getByRole('button', { name: 'Düzenle' })).toBeEnabled();
  expect(svc.talepPasif.mock.calls).toEqual([['talep1', true], ['talep1', false]]);
});

test('ilk kayıttan önce dosya seçilebilir; geçerli Kaydet seçili dosyaları yükledikten sonra paylaşır', async () => {
  let kayit;
  const sira = [];
  svc.dosya.mockImplementation(async () => ({ ...dosya, talepler: kayit ? [kayit] : [] }));
  svc.talepOlustur.mockImplementation(async (_id, body) => { sira.push('oluştur'); kayit = { ...talep, ...body, ekler: [] }; return kayit; });
  svc.ekYukle.mockImplementation(async (_id, fd) => {
    sira.push('ekleri yükle'); kayit = { ...kayit, ekler: fd.getAll('dosyalar').map((f, i) => ({ _id: `ek${i}`, dosyaAdi: f.name, aciklama: fd.get('aciklama') })) }; return kayit;
  });
  svc.talepYayinla.mockImplementation(async () => { sira.push('paylaş'); kayit = { ...kayit, yayinda: true }; return kayit; });
  render(<Panel dosyaTakipId="dosya1" />); await yeniAc();
  expect(screen.getByLabelText('Talep eki seç')).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Talep eki seç'), { target: { files: [new File(['pdf'], 'ilk.pdf'), new File(['docx'], 'ikinci.docx')] } });
  fireEvent.change(screen.getByLabelText('Ek açıklaması'), { target: { value: 'İlk kayıtla birlikte' } });
  expect(screen.getByRole('button', { name: 'Taslak Kaydet' })).toBeDisabled();
  expect(svc.talepOlustur).not.toHaveBeenCalled(); expect(svc.ekYukle).not.toHaveBeenCalled();
  sec('Metin Seçimi', 'Matbu'); sec('Evrak Listesi Seçimi', 'Yeni Belge');
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(sira).toEqual(['oluştur', 'ekleri yükle', 'paylaş']); expect(svc.talepOlustur).toHaveBeenCalledTimes(1);
  const [talepId, fd] = svc.ekYukle.mock.calls[0];
  expect(talepId).toBe('talep1'); expect(fd.getAll('dosyalar').map((f) => f.name)).toEqual(['ilk.pdf', 'ikinci.docx']);
  expect(fd.get('aciklama')).toBe('İlk kayıtla birlikte'); expect(fd.get('yuklemeAnahtari')).toMatch(/^[\w-]{16,100}$/);
});

test('ek yanıtı kaybolursa oluşturulan kimlik ve kalan kuyruk korunur; aynı anahtarla tekrar yüklenir', async () => {
  let kayit; let yanitKayboldu = false;
  const kabulEdilen = new Set();
  svc.dosya.mockImplementation(async () => ({ ...dosya, talepler: kayit ? [kayit] : [] }));
  svc.talepOlustur.mockImplementation(async (_id, body) => { kayit = { ...talep, ...body, ekler: [] }; return kayit; });
  svc.talepKaydet.mockImplementation(async (_id, body) => { kayit = { ...kayit, ...body, yayinda: false }; return kayit; });
  svc.ekYukle.mockImplementation(async (_id, fd) => {
    const anahtar = fd.get('yuklemeAnahtari'); const dosya = fd.getAll('dosyalar')[0];
    if (!kabulEdilen.has(anahtar)) {
      kabulEdilen.add(anahtar); kayit = { ...kayit, ekler: [...kayit.ekler, { _id: anahtar, dosyaAdi: dosya.name, aciklama: fd.get('aciklama') }] };
    }
    if (dosya.name === 'ikinci.pdf' && !yanitKayboldu) { yanitKayboldu = true; throw { response: { data: { message: 'İkinci ek yanıtı alınamadı.' } } }; }
    return kayit;
  });
  svc.talepYayinla.mockImplementation(async () => { kayit = { ...kayit, yayinda: true }; return kayit; });
  render(<Panel dosyaTakipId="dosya1" />); await yeniAc();
  fireEvent.change(screen.getByLabelText('Talep eki seç'), { target: { files: [new File(['a'], 'ilk.pdf')] } });
  fireEvent.change(screen.getByLabelText('Ek açıklaması'), { target: { value: 'İlk açıklama' } }); fireEvent.click(screen.getByRole('button', { name: 'Eki Sıraya Al' }));
  fireEvent.change(screen.getByLabelText('Talep eki seç'), { target: { files: [new File(['b'], 'ikinci.pdf')] } });
  fireEvent.change(screen.getByLabelText('Ek açıklaması'), { target: { value: 'İkinci açıklama' } }); fireEvent.click(screen.getByRole('button', { name: 'Eki Sıraya Al' }));
  sec('Metin Seçimi', 'Matbu'); sec('Evrak Listesi Seçimi', 'Yeni Belge'); fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  const pencere = within(screen.getByRole('dialog')); await pencere.findByText('İkinci ek yanıtı alınamadı.');
  expect(pencere.getByText('Yüklenmeyi Bekleyen Ekler')).toBeInTheDocument(); expect(pencere.getByText('İkinci açıklama')).toBeInTheDocument();
  expect(svc.talepOlustur).toHaveBeenCalledTimes(1); expect(svc.talepYayinla).not.toHaveBeenCalled();
  await waitFor(() => expect(pencere.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' })).toBeEnabled());
  fireEvent.click(pencere.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const yuklemeler = svc.ekYukle.mock.calls.map(([id, fd]) => ({ id, ad: fd.getAll('dosyalar')[0].name, anahtar: fd.get('yuklemeAnahtari'), aciklama: fd.get('aciklama') }));
  expect(yuklemeler.map((y) => y.ad)).toEqual(['ilk.pdf', 'ikinci.pdf', 'ikinci.pdf']);
  expect(yuklemeler[1]).toEqual(yuklemeler[2]); expect(yuklemeler.every((y) => y.id === 'talep1')).toBe(true);
  expect(kayit.ekler.map((e) => e.dosyaAdi)).toEqual(['ilk.pdf', 'ikinci.pdf']);
  expect(svc.talepOlustur).toHaveBeenCalledTimes(1); expect(svc.talepKaydet).toHaveBeenCalledTimes(1); expect(svc.talepYayinla).toHaveBeenCalledTimes(1);
});

test.each([false, true])('taslak veya paylaşılmış talep başlıktan onayla kaldırılır (yayında:%s), diğer talepler korunur', async (yayinda) => {
  const ikinci = { ...talep, _id: 'talep2', talepNo: 2 };
  let guncel = { ...dosya, talepler: [{ ...talep, yayinda }, ikinci] };
  svc.dosya.mockImplementation(async () => guncel);
  svc.talepSil.mockImplementation(async (id) => { guncel = { ...guncel, talepler: guncel.talepler.filter((t) => t._id !== id) }; });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Talep 1 talebini kaldır' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Evrak Talebini Kaldır' })).getByRole('button', { name: 'Vazgeç' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(svc.talepSil).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Talep 1 talebini kaldır' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Evrak Talebini Kaldır' })).getByRole('button', { name: 'Talebi Kaldır' }));
  await screen.findByText('Talep kaldırıldı. Müşteri bağlantısında artık görünmez.');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(svc.talepSil).toHaveBeenCalledTimes(1); expect(svc.talepSil).toHaveBeenCalledWith('talep1');
  expect(screen.queryByRole('button', { name: /Talep No: 1/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Talep No: 2/ })).toBeInTheDocument();
  expect(screen.getByLabelText('Müşteri bağlantısı')).toHaveValue(dosya.link.url);
});

test('eksik bırakılmış kayıtlı taslak düzenleme penceresinden de kaldırılabilir', async () => {
  let guncel = { ...dosya, talepler: [{ ...talep, metin: '', istenenEvraklar: [] }] };
  svc.dosya.mockImplementation(async () => guncel);
  svc.talepSil.mockImplementation(async () => { guncel = { ...dosya, talepler: [] }; });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ })); fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  const formPenceresi = within(screen.getByRole('dialog'));
  expect(formPenceresi.getByRole('button', { name: 'Taslak Kaydet' })).toBeDisabled();
  fireEvent.click(formPenceresi.getByRole('button', { name: 'Talebi Kaldır' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Evrak Talebini Kaldır' })).getByRole('button', { name: 'Talebi Kaldır' }));
  await screen.findByText('Henüz evrak talebi oluşturulmadı.');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()); expect(svc.talepSil).toHaveBeenCalledWith('talep1');
});

test('kaldırma hatası talebi kaybetmez ve aynı onay penceresinden yeniden denenebilir', async () => {
  let guncel = { ...dosya, talepler: [talep] };
  svc.dosya.mockImplementation(async () => guncel);
  svc.talepSil.mockRejectedValueOnce({ response: { data: { message: 'Kaldırma başarısız.' } } })
    .mockImplementationOnce(async () => { guncel = { ...dosya, talepler: [] }; });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Talep 1 talebini kaldır' }));
  const onay = within(screen.getByRole('dialog', { name: 'Evrak Talebini Kaldır' }));
  fireEvent.click(onay.getByRole('button', { name: 'Talebi Kaldır' }));
  await onay.findByText('Kaldırma başarısız.');
  await waitFor(() => expect(onay.getByRole('button', { name: 'Talebi Kaldır' })).toBeEnabled());
  fireEvent.click(onay.getByRole('button', { name: 'Talebi Kaldır' }));
  await screen.findByText('Henüz evrak talebi oluşturulmadı.'); expect(svc.talepSil).toHaveBeenCalledTimes(2);
});

test('başlık evrak ilerlemesini gösterir; tüm dosyalar gelse bile yalnız müşteri gönderimi TAMAMLANDI yapar', async () => {
  let guncel = { ...dosya, talepler: [{ ...talep, tamamlanma: { gelen: 3, istenen: 6, oran: 50 }, gonderildi: false }] };
  svc.dosya.mockImplementation(async () => guncel);
  render(<Panel dosyaTakipId="dosya1" />); await screen.findByText('3/6 evrak');
  expect(screen.queryByText('TAMAMLANDI')).not.toBeInTheDocument();
  guncel = { ...dosya, talepler: [{ ...talep, tamamlanma: { gelen: 6, istenen: 6, oran: 100 }, gonderildi: false }] };
  fireEvent.click(screen.getByRole('button', { name: 'Yenile' })); await screen.findByText('6/6 evrak');
  expect(screen.queryByText('TAMAMLANDI')).not.toBeInTheDocument();
  guncel = { ...guncel, talepler: [{ ...guncel.talepler[0], gonderildi: true, gonderimTarihi: '2026-12-08T10:00:00Z' }] };
  await waitFor(() => expect(screen.getByRole('button', { name: 'Yenile' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Yenile' })); await screen.findByText('TAMAMLANDI');
  fireEvent.click(screen.getByRole('button', { name: /Talep No: 1/ }));
  expect(screen.getByText(/Müşteri evrakları gönderdi:/)).toBeInTheDocument();
});

test('detay yalnız istenen evrakları ardışık numaralar; düzenleme bütün satırları ve seçimlerini korur', async () => {
  const satirlar = [
    { _id: 'gizli', ad: 'İstenmeyen belge', aciklama: 'Gizli açıklama', zorunlu: false, ornekDosyalar: [{ dosyaAdi: 'gizli-ornek.pdf', filePath: 'gizli.pdf' }] },
    { _id: 'secili', ad: 'Seçilen belge', aciklama: 'Seçilen açıklama', zorunlu: true, ornekDosyalar: [{ dosyaAdi: 'secili-ornek.pdf', filePath: 'secili.pdf' }] },
    { _id: 'varsayilan', ad: 'Varsayılan belge', aciklama: 'Varsayılan açıklama', ornekDosyalar: [{ dosyaAdi: 'varsayilan-ornek.pdf', filePath: 'varsayilan.pdf' }] }
  ];
  svc.dosya.mockResolvedValue({ ...dosya, talepler: [{ ...talep, istenenEvraklar: satirlar }] });
  useAuth.mockReturnValue({ user: { rol: 'readonly' } });
  const { rerender } = render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  expect(screen.getByText('1. Seçilen belge', { exact: true })).toBeInTheDocument();
  expect(screen.getByText('2. Varsayılan belge', { exact: true })).toBeInTheDocument();
  expect(screen.getByText('Seçilen açıklama')).toBeInTheDocument(); expect(screen.getByText('Varsayılan açıklama')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'secili-ornek.pdf' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'varsayilan-ornek.pdf' })).toBeInTheDocument();
  expect(screen.queryByText(/İstenmeyen belge|Gizli açıklama|Bu talepte istenmiyor/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'gizli-ornek.pdf' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Düzenle' })).not.toBeInTheDocument();

  useAuth.mockReturnValue({ user: { rol: 'kullanici' } });
  rerender(<Panel dosyaTakipId="dosya1" />); fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  const pencere = within(screen.getByRole('dialog'));
  satirlar.forEach((satir, i) => {
    expect(pencere.getByLabelText(`${i + 1}. Evrak adı`)).toHaveValue(satir.ad);
    expect(pencere.getByLabelText(`${i + 1}. Açıklama`)).toHaveValue(satir.aciklama);
    expect(pencere.getByText(satir.ornekDosyalar[0].dosyaAdi)).toBeInTheDocument();
  });
  const secimler = pencere.getAllByRole('checkbox', { name: 'Talepte iste' });
  expect(secimler).toHaveLength(3); expect(secimler[0]).not.toBeChecked(); expect(secimler[1]).toBeChecked(); expect(secimler[2]).toBeChecked();
  expect(svc.talepKaydet).not.toHaveBeenCalled(); expect(svc.talepYayinla).not.toHaveBeenCalled();
});

test('ek yükleme yanıtı kaydedilmemiş metni veya evrak satırını ezmez', async () => {
  svc.dosya.mockResolvedValue({ ...dosya, talepler: [talep] });
  svc.ekYukle.mockResolvedValue({ ...talep, ekler: [{ _id: 'ek1', dosyaAdi: 'ornek.pdf', aciklama: 'Ek açıklaması' }] });
  svc.talepKaydet.mockImplementation(async (_, body) => ({ ...talep, ...body }));
  render(<Panel dosyaTakipId="dosya1" />); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ })); fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  const pencere = within(screen.getByRole('dialog'));
  fireEvent.change(pencere.getByLabelText('Talep metni'), { target: { value: '<p>Henüz kaydedilmeyen metin</p>' } });
  fireEvent.change(pencere.getByLabelText('1. Evrak adı'), { target: { value: 'Düzeltilmiş belge' } });
  fireEvent.change(pencere.getByLabelText('Talep eki seç'), { target: { files: [new File(['pdf'], 'ornek.pdf')] } });
  fireEvent.change(pencere.getByLabelText('Ek açıklaması'), { target: { value: 'Ek açıklaması' } });
  fireEvent.click(pencere.getByRole('button', { name: 'Eki Yükle' }));
  await pencere.findByText('ornek.pdf');
  expect(pencere.getByLabelText('Talep metni')).toHaveValue('<p>Henüz kaydedilmeyen metin</p>');
  expect(pencere.getByLabelText('1. Evrak adı')).toHaveValue('Düzeltilmiş belge');
  await waitFor(() => expect(pencere.getByRole('button', { name: 'Taslak Kaydet' })).toBeEnabled());
  fireEvent.click(pencere.getByRole('button', { name: 'Taslak Kaydet' }));
  await waitFor(() => expect(svc.talepKaydet).toHaveBeenCalledWith('talep1', expect.objectContaining({ metin: '<p>Henüz kaydedilmeyen metin</p>', istenenEvraklar: [expect.objectContaining({ ad: 'Düzeltilmiş belge' })] })));
  await pencere.findByText('Talep taslağı kaydedildi. Müşteriye görünmesi için paylaşın.');
});

test('yayınlama başarısız olduğunda oluşturulan taslak kimliği korunur, tekrar ikinci talep oluşturmaz', async () => {
  svc.talepOlustur.mockResolvedValue(talep); svc.talepYayinla.mockRejectedValueOnce({ response: { data: { message: 'Yayınlanamadı.' } } }).mockResolvedValue({ ...talep, yayinda: true });
  svc.talepKaydet.mockResolvedValue(talep);
  render(<Panel dosyaTakipId="dosya1" />); await yeniAc(); sec('Metin Seçimi', 'Matbu'); sec('Evrak Listesi Seçimi', 'Yeni Belge');
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await within(screen.getByRole('dialog')).findByText(/Yayınlanamadı\./);
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(svc.talepOlustur).toHaveBeenCalledTimes(1); expect(svc.talepKaydet).toHaveBeenCalledWith('talep1', expect.anything());
});

test('bağlantı kopyalamadan önce sunucu yenilenir; son paylaşım taslaksa bağlantı oluşturulmaz ve taslak incelemeye açılır', async () => {
  svc.dosya.mockResolvedValueOnce({ ...dosya, talepler: [{ ...talep, yayinda: true }] })
    .mockResolvedValue({ ...dosya, talepler: [talep] });
  render(<Panel dosyaTakipId="dosya1" />);
  await screen.findByText('Paylaşılan: 1 · Taslak: 0');
  fireEvent.click(screen.getByRole('button', { name: 'Müşteri Linkini Kopyala' }));
  await screen.findByText(/Henüz paylaşılmış talep yok; bağlantı kopyalanmadı/);
  expect(screen.getByText('Paylaşılan: 0 · Taslak: 1')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Talep No: 1/ })).toHaveAttribute('aria-expanded', 'true');
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  expect(svc.link).not.toHaveBeenCalled(); expect(svc.talepYayinla).not.toHaveBeenCalled();
});

test('hiç talep yokken bağlantı kopyalanmaz veya oluşturulmaz; yeni talep paylaşmaya yönlendirir', async () => {
  render(<Panel dosyaTakipId="dosya1" />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Müşteri Linkini Kopyala' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Müşteri Linkini Kopyala' }));
  await screen.findByText(/Önce yeni bir evrak talebi oluşturup müşteriye paylaşın/);
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  expect(svc.link).not.toHaveBeenCalled(); expect(svc.talepYayinla).not.toHaveBeenCalled();
});

test('yalnız seçilen taslak doğrudan paylaşılır; içerik yeniden kaydedilmez ve diğer taslak korunur', async () => {
  const ikinci = { ...talep, _id: 'talep2', talepNo: 2 };
  let guncel = { ...dosya, talepler: [talep, ikinci] };
  svc.dosya.mockImplementation(async () => guncel);
  svc.talepYayinla.mockImplementation(async (id) => {
    guncel = { ...guncel, talepler: [talep, { ...ikinci, yayinda: true }] };
    return guncel.talepler.find((t) => t._id === id);
  });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 2/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Müşteriye Paylaş', exact: true }));
  await screen.findByText('Talep 2 müşteri bağlantısında paylaşıldı.');
  expect(svc.talepYayinla).toHaveBeenCalledTimes(1); expect(svc.talepYayinla).toHaveBeenCalledWith('talep2');
  expect(svc.talepKaydet).not.toHaveBeenCalled(); expect(svc.talepOlustur).not.toHaveBeenCalled();
  expect(svc.link).not.toHaveBeenCalled();
  expect(screen.getByText('Paylaşılan: 1 · Taslak: 1')).toBeInTheDocument();
  expect(screen.getByLabelText('Müşteri bağlantısı')).toHaveValue(dosya.link.url);
});

test('başka taslak olsa da paylaşılan talep varsa aynı müşteri bağlantısı kopyalanır, taslak paylaşılmaz', async () => {
  svc.dosya.mockResolvedValue({ ...dosya, talepler: [{ ...talep, yayinda: true }, { ...talep, _id: 'talep2', talepNo: 2 }] });
  render(<Panel dosyaTakipId="dosya1" />);
  await screen.findByText('Paylaşılan: 1 · Taslak: 1');
  fireEvent.click(screen.getByRole('button', { name: 'Müşteri Linkini Kopyala' }));
  await screen.findByText('Müşteri bağlantısı kopyalandı.');
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(dosya.link.url);
  expect(svc.talepYayinla).not.toHaveBeenCalled(); expect(svc.link).not.toHaveBeenCalled();
  expect(screen.getByText(/1 taslak müşteri bağlantısında görünmüyor/)).toBeInTheDocument();
});

test('paylaşım hatasında başarılı taslak kaydı dış listeye yansır ve müşteriye görünmediği açıklanır', async () => {
  let guncel = { ...dosya, talepler: [{ ...talep, yayinda: true }] };
  svc.dosya.mockImplementation(async () => guncel);
  svc.talepKaydet.mockImplementation(async () => { guncel = { ...dosya, talepler: [talep] }; return talep; });
  svc.talepYayinla.mockRejectedValue({ response: { data: { message: 'Paylaşım reddedildi.' } } });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await within(screen.getByRole('dialog')).findByText(/Talep taslak olarak kaydedildi ve müşteri bağlantısında görünmüyor.*Paylaşım reddedildi/);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat', exact: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByText('Paylaşılan: 0 · Taslak: 1')).toBeInTheDocument();
  expect(screen.queryByText('Paylaşıldı', { exact: true })).not.toBeInTheDocument();
});

test.each(['açıklama', 'silme'])('paylaşılan talebin ek %s işlemi kalıcı taslak ve yeniden paylaşım uyarısı gösterir', async (islem) => {
  const ek = { _id: 'ek1', dosyaAdi: 'ornek.pdf', aciklama: 'İlk açıklama' };
  const paylasilan = { ...talep, yayinda: true, ekler: [ek] };
  let guncel = { ...dosya, talepler: [paylasilan] };
  svc.dosya.mockImplementation(async () => guncel);
  const sonuc = async () => { const taslak = { ...talep, ekler: islem === 'silme' ? [] : [{ ...ek, aciklama: 'Yeni açıklama' }] }; guncel = { ...dosya, talepler: [taslak] }; return taslak; };
  svc.ekKaydet.mockImplementation(sonuc); svc.ekSil.mockImplementation(sonuc);
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ })); fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  const pencere = within(screen.getByRole('dialog'));
  if (islem === 'açıklama') {
    fireEvent.change(pencere.getByLabelText('ornek.pdf açıklaması'), { target: { value: 'Yeni açıklama' } });
    fireEvent.click(pencere.getByRole('button', { name: 'Kaydet', exact: true }));
  } else fireEvent.click(pencere.getByRole('button', { name: 'ornek.pdf ekini kaldır' }));
  await pencere.findByText(/Ek değişikliği kaydedildi. Talep taslak durumunda/);
  expect(pencere.getByText(/Bu talep taslak durumunda ve müşteri bağlantısında görünmüyor/)).toBeInTheDocument();
  expect(svc.talepYayinla).not.toHaveBeenCalled();
});

test('hiç evrak seçilmemişse yalnız taslak kaydı yapılır; personel bir evrakı açıkça seçtikten sonra paylaşabilir', async () => {
  const secimsiz = { ...talep, istenenEvraklar: [{ ...talep.istenenEvraklar[0], zorunlu: false }] };
  let guncel = { ...dosya, talepler: [secimsiz] };
  svc.dosya.mockImplementation(async () => guncel);
  svc.talepKaydet.mockImplementation(async (_, body) => { const kayit = { ...secimsiz, ...body }; guncel = { ...dosya, talepler: [kayit] }; return kayit; });
  svc.talepYayinla.mockResolvedValue({ ...talep, yayinda: true });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  expect(screen.getByRole('button', { name: 'Müşteriye Paylaş', exact: true })).toBeDisabled();
  expect(screen.getByText(/Müşteriye paylaşmak için en az bir evrakta Talepte iste seçin/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  const pencere = within(screen.getByRole('dialog'));
  expect(pencere.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' })).toBeDisabled();
  expect(pencere.getByRole('button', { name: 'Taslak Kaydet' })).toBeEnabled();
  fireEvent.click(pencere.getByRole('button', { name: 'Taslak Kaydet' }));
  await pencere.findByText('Talep taslağı kaydedildi. Müşteriye görünmesi için paylaşın.');
  expect(svc.talepKaydet).toHaveBeenCalledWith('talep1', expect.objectContaining({ istenenEvraklar: [expect.objectContaining({ zorunlu: false })] }));
  expect(svc.talepYayinla).not.toHaveBeenCalled();
  fireEvent.click(pencere.getByRole('checkbox', { name: 'Talepte iste' }));
  expect(pencere.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' })).toBeEnabled();
  fireEvent.click(pencere.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await waitFor(() => expect(svc.talepYayinla).toHaveBeenCalledWith('talep1'));
  expect(svc.talepKaydet).toHaveBeenLastCalledWith('talep1', expect.objectContaining({ istenenEvraklar: [expect.objectContaining({ zorunlu: true })] }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test.each([
  ['firma-belgesi.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['firma-tablosu.xls', 'application/vnd.ms-excel']
])('firmadan gelen %s aynı sayfadaki önizlemeye doğru dosya ve iptal sinyaliyle bağlanır', async (ad, mimeType) => {
  const gelen = { _id: 'gelen1', istenenEvrakAdi: 'Vergi Levhası', orijinalAd: ad, dosyaAdi: 'depo-kimligi', mimeType };
  svc.dosya.mockResolvedValue({ ...dosya, talepler: [{ ...talep, yuklenenEvraklar: [gelen] }] });
  const response = { data: new Blob(['dosya'], { type: mimeType }) };
  eskiSvc.dosyaIndir.mockResolvedValue(response);
  const popup = jest.spyOn(window, 'open').mockImplementation(() => null);
  try {
    render(<Panel dosyaTakipId="dosya1" />);
    fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Önizle', exact: true }));
    const modal = await screen.findByRole('dialog', { name: 'Dosya önizleme' });
    expect(modal).toHaveTextContent(ad);
    const descriptor = onizlemeDosyasi();
    expect(descriptor).toEqual(expect.objectContaining({ ad, mimeType, yukle: expect.any(Function) }));
    expect(eskiSvc.dosyaIndir).not.toHaveBeenCalled();
    const controller = new AbortController();
    expect(await descriptor.yukle(controller.signal)).toBe(response);
    expect(eskiSvc.dosyaIndir).toHaveBeenCalledWith('talep1', 'gelen1', controller.signal);
    expect(popup).not.toHaveBeenCalled(); expect(dosyayiGoster).not.toHaveBeenCalled();
    fireEvent.click(within(modal).getByRole('button', { name: 'Önizlemeyi kapat' }));
    expect(screen.queryByRole('dialog', { name: 'Dosya önizleme' })).not.toBeInTheDocument();
  } finally { popup.mockRestore(); }
});

test('firmadan gelen dosyada yalnız İndir özgün indirmeyi başlatır', async () => {
  const gelen = { _id: 'gelen1', istenenEvrakAdi: 'Vergi Levhası', orijinalAd: 'vergi.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  const response = { data: new Blob(['dosya']) };
  svc.dosya.mockResolvedValue({ ...dosya, talepler: [{ ...talep, yuklenenEvraklar: [gelen] }] });
  eskiSvc.dosyaIndir.mockResolvedValue(response);
  const popup = jest.spyOn(window, 'open').mockImplementation(() => null);
  try {
    render(<Panel dosyaTakipId="dosya1" />);
    fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'İndir', exact: true }));
    await waitFor(() => expect(dosyayiGoster).toHaveBeenCalledWith(response, gelen));
    expect(eskiSvc.dosyaIndir).toHaveBeenCalledWith('talep1', 'gelen1');
    expect(screen.queryByRole('dialog', { name: 'Dosya önizleme' })).not.toBeInTheDocument();
    expect(popup).not.toHaveBeenCalled();
  } finally { popup.mockRestore(); }
});

test('talep eki modal yükleyicisi talep ve ek kimliğini korur; dosya değişince eski modal kapanır', async () => {
  const ek = { _id: 'ek1', dosyaAdi: 'aciklama.pdf', mimeType: 'application/pdf' };
  svc.dosya.mockImplementation(async (id) => id === 'dosya1' ? { ...dosya, talepler: [{ ...talep, ekler: [ek] }] } : { ...dosya, dosyaTakip: { _id: id, firmaAdi: 'Firma B' }, talepler: [] });
  svc.ekIndir.mockResolvedValue({ data: new Blob(['pdf']) });
  const { rerender } = render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Önizle', exact: true }));
  await screen.findByRole('dialog', { name: 'Dosya önizleme' });
  const descriptor = onizlemeDosyasi();
  expect(descriptor).toEqual(expect.objectContaining({ ad: 'aciklama.pdf', mimeType: 'application/pdf' }));
  const controller = new AbortController(); await descriptor.yukle(controller.signal);
  expect(svc.ekIndir).toHaveBeenCalledWith('talep1', 'ek1', { signal: controller.signal });
  expect(eskiSvc.dosyaIndir).not.toHaveBeenCalled(); expect(dosyayiGoster).not.toHaveBeenCalled();
  rerender(<Panel dosyaTakipId="dosya2" />);
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dosya önizleme' })).not.toBeInTheDocument());
  expect(onizlemeDosyasi()).toBeNull();
});

test('kayıtlı örnekler listeden ve düzenleyiciden aynı modalda doğru örnek sırasıyla açılır', async () => {
  const ornek = { dosyaAdi: 'doldurulacak.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filePath: '/kayitli/ornek.docx' };
  const satir = { ...talep.istenenEvraklar[0], ornekDosyalar: [{ dosyaAdi: 'ilk.pdf', filePath: '/kayitli/ilk.pdf' }, ornek] };
  svc.dosya.mockResolvedValue({ ...dosya, talepler: [{ ...talep, istenenEvraklar: [satir] }] });
  eskiSvc.dosyaIndir.mockResolvedValue({ data: new Blob(['docx']) });
  render(<Panel dosyaTakipId="dosya1" />);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  fireEvent.click(screen.getByRole('button', { name: 'doldurulacak.docx', exact: true }));
  let modal = await screen.findByRole('dialog', { name: 'Dosya önizleme' });
  const controller = new AbortController(); await onizlemeDosyasi().yukle(controller.signal);
  expect(eskiSvc.dosyaIndir).toHaveBeenLastCalledWith('talep1', 'e1', controller.signal, 1);
  expect(onizlemeDosyasi()).toEqual(expect.objectContaining({ ad: ornek.dosyaAdi, mimeType: ornek.mimeType }));
  fireEvent.click(within(modal).getByRole('button', { name: 'Önizlemeyi kapat' }));
  fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'doldurulacak.docx', exact: true }));
  modal = await screen.findByRole('dialog', { name: 'Dosya önizleme' });
  const editorController = new AbortController(); await onizlemeDosyasi().yukle(editorController.signal);
  expect(eskiSvc.dosyaIndir).toHaveBeenLastCalledWith('talep1', 'e1', editorController.signal, 1);
  expect(dosyayiGoster).not.toHaveBeenCalled();
});
