import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import api from '../../utils/axios';
import Dashboard from './Dashboard';

jest.mock('../../components/Layout/Header', () => () => null);
jest.mock('../../components/Layout/Sidebar', () => () => null);
jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'user1', adSoyad: 'Atanmış Kullanıcı', rol: 'standard' } }) }));
jest.mock('../../utils/axios', () => ({ __esModule: true, default: { get: jest.fn(), patch: jest.fn() } }));

const yanit = (data) => ({ data: { success: true, data } });
const kayit = (ek = {}) => ({ _id: 'dosya1', takipId: 'DT20260001', firmaUnvan: 'Örnek Firma', talepTuru: 'Belge Başvuru Talebi',
  anaAsama: 'MURACAAT_ONCESI', anaAsamaEtiketi: '1. Müracaat Öncesi', durum: '2.1.1_GORUSULUYOR', durumEtiketi: 'Görüşülüyor',
  ytbNo: '123456', firmaIl: 'Ankara', firmaIlce: 'Çankaya', ...ek });
const evrak = (ek = {}) => kayit({ _id: 'evrak1', dosyaTakipId: 'dosya1', talepNo: 1, yayinda: true,
  tamamlanma: { gelen: 3, istenen: 6, oran: 50 }, sonGirisTarihi: '2026-12-08T15:00:00Z', ...ek });
const veri = (ek = {}) => ({ evrakBeklenenler: [], muracaatOncesi: [], kurumDegerlendirme: [], kurumEksik: [], ...ek });
const bolum = (ad) => screen.getByRole('region', { name: ad, exact: true });
function Konum() { const v = useLocation(); return <output data-testid="konum">{v.pathname}{v.search}</output>; }
function ac() { return render(<MemoryRouter initialEntries={['/dashboard']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Konum /><Dashboard /></MemoryRouter>); }
beforeEach(() => { jest.clearAllMocks(); api.get.mockResolvedValue(yanit(veri())); api.patch.mockResolvedValue(yanit({})); });

test('yeni dört tablo, talep başına sayaç, taslak ve gönderim durumu ile evrak sekmesine bağlantı gösterir', async () => {
  api.get.mockResolvedValue(yanit(veri({ evrakBeklenenler: [evrak(), evrak({ _id: 'evrak2', talepNo: 2, gonderildi: true }), evrak({ _id: 'evrak3', talepNo: 3, yayinda: false })],
    muracaatOncesi: [kayit()], kurumDegerlendirme: [kayit({ _id: 'dosya2', anaAsama: 'KURUM_DEGERLENDIRME' })] })));
  ac();
  const beklenen = bolum('BEKLENEN EVRAK KONTROL');
  expect(await within(beklenen).findByText('TAMAMLANDI')).toBeInTheDocument();
  expect(within(beklenen).getAllByText('3/6 evrak geldi')).toHaveLength(3);
  expect(within(beklenen).getByText('Taslak')).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(4);
  expect(screen.queryByText('Toplam Firma')).not.toBeInTheDocument();
  expect(within(beklenen).getAllByRole('columnheader').map((n) => n.textContent)).toEqual(['FİRMA ADI', 'Talep Türü', 'Aşama', 'Durum', 'Tamamlanma', 'Hazır', 'Firma Son Giriş Tarihi', 'Listeden Kaldır']);
  expect(api.get).toHaveBeenCalledWith('/evrak-talep/dashboard', expect.objectContaining({ params: { kapama: '0', gizlileriGoster: '0' } }));
  expect(within(bolum('MÜRACAAT DÖNEMİ TAKİP')).getByRole('checkbox', { name: 'E-TUYS takip' })).toBeInTheDocument();
  expect(within(bolum('MÜRACAAT ÖNCESİ TAKİP')).queryByRole('checkbox')).not.toBeInTheDocument();
  fireEvent.click(within(beklenen).getAllByRole('link', { name: 'Örnek Firma' })[0]);
  expect(screen.getByTestId('konum')).toHaveTextContent('/dosya-takip/dosya1?sekme=evrak-talep');
});

test('kapama görünümü bütün listeleri ve başlıklarını değiştirir, gecikmiş genel yanıtı göstermez', async () => {
  let gecGenel;
  api.get.mockImplementation((_url, opts) => opts.params.kapama === '1'
    ? Promise.resolve(yanit(veri({ muracaatOncesi: [kayit({ firmaUnvan: 'Kapama Firma' })] })))
    : new Promise((r) => { gecGenel = r; }));
  ac();
  fireEvent.click(screen.getByRole('button', { name: 'KAPAMA TALEPLERİ' }));
  expect(await screen.findByText('Kapama Firma')).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { level: 2 }).every((n) => n.textContent.includes('(KAPATMA)'))).toBe(true);
  expect(screen.getByRole('button', { name: 'KAPAMA TALEPLERİ' })).toHaveAttribute('aria-pressed', 'true');
  await act(async () => { gecGenel(yanit(veri({ muracaatOncesi: [kayit({ firmaUnvan: 'Eski Genel Firma' })] }))); });
  expect(screen.queryByText('Eski Genel Firma')).not.toBeInTheDocument();
  expect(screen.getByText('Kapama Firma')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1 })).toHaveStyle({ color: '#8A2626' });
});

test('dashboarddan kaldırma talebi silmez; kullanıcı gizli satırı geri getirebilir', async () => {
  let gizli = false;
  api.get.mockImplementation((_u, o) => Promise.resolve(yanit(veri({ evrakBeklenenler: !gizli || o.params.gizlileriGoster === '1' ? [evrak({ gizli })] : [] }))));
  api.patch.mockImplementation(async (_u, body) => { gizli = body.gizli; return yanit({}); });
  ac();
  fireEvent.click(await screen.findByRole('button', { name: 'Örnek Firma Talep 1 listeden kaldır' }));
  await waitFor(() => expect(screen.queryByText('3/6 evrak geldi')).not.toBeInTheDocument());
  expect(api.patch).toHaveBeenCalledWith('/evrak-talep/dashboard/evrak/evrak1/gizle', { gizli: true });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Listeden kaldırdıklarımı göster' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Örnek Firma Talep 1 listede göster' }));
  await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/evrak-talep/dashboard/evrak/evrak1/gizle', { gizli: false }));
  expect(await screen.findByRole('button', { name: 'Örnek Firma Talep 1 listeden kaldır' })).toBeInTheDocument();
});

test('25, 50 ve 100 satır seçimi ve sonraki sayfa kayıtları kaybetmeden çalışır', async () => {
  api.get.mockResolvedValue(yanit(veri({ muracaatOncesi: Array.from({ length: 105 }, (_, i) => kayit({ _id: `dosya${i}`, firmaUnvan: `Firma ${i + 1}` })) })));
  ac();
  const liste = bolum('MÜRACAAT ÖNCESİ TAKİP');
  await within(liste).findByText('Firma 25');
  expect(within(liste).queryByText('Firma 26')).not.toBeInTheDocument();
  fireEvent.click(within(liste).getByRole('button', { name: 'Sonraki sayfa' }));
  expect(within(liste).getByText('Firma 26')).toBeInTheDocument();
  fireEvent.mouseDown(within(liste).getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: '50', exact: true }));
  expect(within(liste).getByText('Firma 50')).toBeInTheDocument();
  expect(within(liste).getByText('Firma 1')).toBeInTheDocument();
  fireEvent.mouseDown(within(liste).getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: '100', exact: true }));
  expect(within(liste).getByText('Firma 100')).toBeInTheDocument();
  fireEvent.click(within(liste).getByRole('button', { name: 'Sonraki sayfa' }));
  expect(within(liste).getByText('Firma 105')).toBeInTheDocument();
});

test('yükleme hatası boş liste gibi gösterilmez; yenileme güncel sayaçları getirir', async () => {
  api.get.mockRejectedValueOnce(new Error('Ağ hatası')).mockResolvedValue(yanit(veri({ evrakBeklenenler: [evrak({ tamamlanma: { gelen: 6, istenen: 6 }, gonderildi: true })] })));
  ac();
  expect(await screen.findByRole('alert')).toHaveTextContent('Dashboard yüklenemedi');
  expect(screen.queryByText('Bu koşullara uygun talep bulunmuyor.')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
  expect(await screen.findByText('6/6 evrak geldi')).toBeInTheDocument();
  expect(screen.getByText('TAMAMLANDI')).toBeInTheDocument();
});

test('E-TUYS kaydı hata alırsa eski değer kalır, başarıdan sonra dashboard yenilenir', async () => {
  let isaretli = false;
  api.get.mockImplementation(async () => yanit(veri({ kurumDegerlendirme: [kayit({ anaAsama: 'KURUM_DEGERLENDIRME', etuysTakip: { isaretli } })] })));
  api.patch.mockRejectedValueOnce({ response: { data: { message: 'Kayıt başarısız' } } }).mockImplementation(async (_u, b) => { isaretli = b.isaretli; return yanit({}); });
  ac();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'E-TUYS takip' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Kayıt başarısız');
  expect(screen.getByRole('checkbox', { name: 'E-TUYS takip' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'E-TUYS takip' }));
  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'E-TUYS takip' })).toBeChecked());
  expect(api.patch).toHaveBeenLastCalledWith('/dosya-takip/dosya1/etuys-takip', { isaretli: true });
});
