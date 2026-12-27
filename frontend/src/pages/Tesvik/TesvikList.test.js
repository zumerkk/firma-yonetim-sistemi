import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import TesvikList from './TesvikList';
import api from '../../utils/axios';
import { useAuth } from '../../contexts/AuthContext';

jest.mock('../../utils/axios', () => ({ __esModule: true, default: { get: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
jest.mock('../../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../components/Layout/Header', () => () => null);
jest.mock('../../components/Layout/Sidebar', () => () => null);
jest.mock('../../components/common/UstKaydirmaCubugu', () => ({ children }) => <>{children}</>);

beforeEach(() => {
  useAuth.mockReturnValue({ user: { rol: 'admin', yetkiler: {} } });
  api.delete.mockReset();
});

function BelgeDetayi() {
  const navigate = useNavigate();
  const { id } = useParams();
  return <>
    <h1>Belge {id}</h1>
    <button onClick={() => navigate(-1)}>Geri Git</button>
  </>;
}

test('sayfa boyutu 25, 50 ve 100 seçilebilir, değişiklikte ilk sayfaya dönülür ve Yeni filtresinde korunur', async () => {
  api.get.mockImplementation(async (url) => {
    const params = new URL(url, 'http://localhost').searchParams;
    const currentPage = Number(params.get('sayfa'));
    const limit = Number(params.get('limit'));
    return { data: { success: true, data: {
      tesvikler: [{ _id: 'belge', yatirimciUnvan: `Sayfa ${currentPage}, limit ${limit}` }],
      pagination: { currentPage, totalPages: Math.ceil(80 / limit), totalCount: 80 }
    } } };
  });
  render(<MemoryRouter><TesvikList /></MemoryRouter>);
  const secici = () => screen.getByRole('combobox', { name: 'Sayfa başına kayıt' });
  expect(await screen.findByText('Sayfa 1, limit 25')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /go to page 2/i }));
  expect(await screen.findByText('Sayfa 2, limit 25')).toBeInTheDocument();
  fireEvent.mouseDown(secici());
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['25', '50', '100']);
  fireEvent.click(screen.getByRole('option', { name: '50' }));
  expect(await screen.findByText('Sayfa 1, limit 50')).toBeInTheDocument();
  fireEvent.mouseDown(secici());
  fireEvent.click(screen.getByRole('option', { name: '100' }));
  expect(await screen.findByText('Sayfa 1, limit 100')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /go to page 2/i })).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sistem' }));
  fireEvent.click(screen.getByRole('option', { name: 'Yeni' }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith(expect.stringMatching(/^\/yeni-tesvik\?.*limit=100&/)));
  expect(secici()).toHaveTextContent('100');
});

test('Teşvik birleşik aramasından yeni belgeyi açıp dönünce Hüner görünümü korunur', async () => {
  api.get.mockImplementation(async (url, config) => {
    const arama = url === '/tesvik/birlesik-arama' && config?.params?.q === 'Hüner';
    const tesvikler = arama ? [
      { _id: 'eski', sistem: 'Eski', yatirimciUnvan: 'Hüner Eski Yatırım', durumBilgileri: { genelDurum: 'kapandi' } },
      { _id: 'yeni', sistem: 'Yeni', yatirimciUnvan: 'Hüner Yeni Yatırım', durumBilgileri: { genelDurum: 'kapandi' } }
    ].filter((t) => !config.params.sistem || t.sistem === config.params.sistem) : [];
    return { data: { success: true, data: {
      tesvikler, pagination: { currentPage: 1, totalPages: 1, totalCount: tesvikler.length }
    } } };
  });

  render(<MemoryRouter initialEntries={['/tesvik/liste']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/tesvik/liste" element={<TesvikList />} />
      <Route path="/yeni-tesvik/:id" element={<BelgeDetayi />} />
    </Routes>
  </MemoryRouter>);
  const sec = (alan, deger) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: alan }));
    fireEvent.click(screen.getByRole('option', { name: deger }));
  };

  sec('Sayfa başına kayıt', '50');
  fireEvent.change(screen.getByRole('textbox', { name: 'Arama' }), { target: { value: 'Hüner' } });
  fireEvent.change(screen.getByLabelText('İl'), { target: { value: 'ANKARA' } });
  sec('Sistem', 'Yeni');
  fireEvent.click(screen.getByRole('button', { name: 'Arşiv' }));
  sec('Durum', 'Kapandı');
  sec('Süre Durumu', 'Belge bitiş tarihi geçenler');
  fireEvent.click(screen.getByText('Belge Bitiş Tarihi'));
  const belge = await screen.findByRole('row', { name: /Hüner Yeni Yatırım/ });
  screen.getByRole('main').scrollTop = 180;
  screen.getByRole('region', { name: 'Teşvik kayıtları' }).scrollLeft = 75;
  fireEvent.click(within(belge).getByRole('button', { name: 'Görüntüle' }));
  expect(await screen.findByRole('heading', { name: 'Belge yeni' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Geri Git' }));

  expect(await screen.findByText('Hüner Yeni Yatırım')).toBeInTheDocument();
  expect(screen.queryByText('Hüner Eski Yatırım')).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Arama' })).toHaveValue('Hüner');
  expect(screen.getByLabelText('İl')).toHaveValue('ANKARA');
  expect(screen.getByRole('combobox', { name: 'Sistem' })).toHaveTextContent('Yeni');
  expect(screen.getByRole('combobox', { name: 'Sayfa başına kayıt' })).toHaveTextContent('50');
  expect(screen.getByRole('button', { name: 'Arşiv', pressed: true })).toBeInTheDocument();
  expect(screen.getByRole('main').scrollTop).toBe(180);
  expect(screen.getByRole('region', { name: 'Teşvik kayıtları' }).scrollLeft).toBe(75);
  expect(api.get).toHaveBeenLastCalledWith('/tesvik/birlesik-arama', expect.objectContaining({
    params: expect.objectContaining({ q: 'Hüner', il: 'ANKARA', sistem: 'Yeni', sayfa: 1, limit: 50, durum: 'kapandi', arsiv: '1', sureDurumu: 'gecen',
      siraBy: 'belgeYonetimi.belgeBitisTarihi', siraSekli: 'asc' })
  }));
});

test.each(['Kapandı', 'Pasife Alındı', 'İptal Edildi'])('%s seçilince satır ve sayaç yenilenir, belge arşivde görünür', async (etiket) => {
  let durum = 'onaylandi';
  api.get.mockImplementation(async (url) => {
    const params = new URL(url, 'http://localhost').searchParams;
    const tesvikler = (params.get('arsiv') === '1') === ['kapandi', 'pasife_alindi', 'iptal_edildi'].includes(durum)
      ? [{ _id: 'belge', yatirimciUnvan: 'Kapatılacak Belge', durumBilgileri: { genelDurum: durum } }] : [];
    return { data: { success: true, data: {
      tesvikler, pagination: { currentPage: 1, totalPages: tesvikler.length, totalCount: tesvikler.length }
    } } };
  });
  api.patch.mockImplementation(async (_url, { yeniDurum }) => {
    durum = yeniDurum;
    return { data: { success: true } };
  });
  render(<MemoryRouter><TesvikList /></MemoryRouter>);
  expect(await screen.findByText('Kapatılacak Belge')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Durum: Onaylandı/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: etiket }));
  expect(await screen.findByText(/Toplam 0 teşvik kaydı/)).toBeInTheDocument();
  expect(screen.queryByText('Kapatılacak Belge')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Arşiv' }));
  expect(await screen.findByText('Kapatılacak Belge')).toBeInTheDocument();
  expect(screen.getByText(/Toplam 1 arşiv kaydı/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: new RegExp(`Durum: ${etiket}`) })).toBeInTheDocument();
});

describe('Birleşik aramadan teşvik silme', () => {
  const ortak = { yatirimciUnvan: 'Örnek Yatırım', belgeYonetimi: { belgeNo: '900001', belgeId: '8000001' } };
  const eski = { ...ortak, sistem: 'Eski', _id: '100000000000000000000001', olusturanKullanici: { adSoyad: 'Eski Kullanıcı' } };
  const ilk = { ...ortak, sistem: 'Yeni', _id: '200000000000000000000001', olusturanKullanici: { adSoyad: 'İlk Kullanıcı' }, createdAt: '2026-02-11T10:00:00Z' };
  const ikinci = { ...ortak, sistem: 'Yeni', _id: '200000000000000000000002', olusturanKullanici: { adSoyad: 'İkinci Kullanıcı' }, createdAt: '2026-03-15T10:00:00Z' };

  async function ara(kayitlar = [eski, ilk, ikinci]) {
    api.get.mockImplementation(async (url, config) => {
      const tesvikler = url === '/tesvik/birlesik-arama' && config?.params.q === 'Örnek' ? kayitlar : [];
      return { data: { success: true, data: {
        tesvikler: [...tesvikler], pagination: { currentPage: 1, totalPages: 1, totalCount: tesvikler.length }
      } } };
    });
    render(<MemoryRouter><TesvikList /></MemoryRouter>);
    fireEvent.change(screen.getByRole('textbox', { name: 'Arama' }), { target: { value: 'Örnek' } });
    await screen.findByText('Eski Kullanıcı');
  }

  function onayAc(olusturan) {
    const satir = screen.getByRole('row', { name: olusturan });
    fireEvent.click(within(satir).getByRole('button', { name: 'Sil' }));
    return screen.getByRole('dialog');
  }

  test('admin aynı belge numarası ve ID ile eklenen yeni kayıtları ayırt ederek yalnızca seçileni siler', async () => {
    const kayitlar = [eski, ilk, ikinci];
    await ara(kayitlar);
    expect(screen.getAllByRole('button', { name: 'Sil' })).toHaveLength(3);
    const onay = onayAc(/İkinci Kullanıcı/);
    expect(onay).toHaveTextContent('900001');
    expect(onay).toHaveTextContent('8000001');
    expect(onay).toHaveTextContent('İkinci Kullanıcı');
    expect(onay).toHaveTextContent('15.03.2026');
    expect(onay).not.toHaveTextContent('İlk Kullanıcı');
    expect(api.delete).not.toHaveBeenCalled();

    let tamamla;
    api.delete.mockReturnValueOnce(new Promise(resolve => { tamamla = resolve; }));
    const sil = within(onay).getByRole('button', { name: 'Sil' });
    fireEvent.click(sil);
    expect(sil).toBeDisabled();
    fireEvent.click(sil);
    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(api.delete).toHaveBeenCalledWith(`/yeni-tesvik/${ikinci._id}`);
    kayitlar.pop();
    tamamla({ data: { success: true } });
    expect(await screen.findByText(/Toplam 2 teşvik kaydı/)).toBeInTheDocument();
    expect(screen.getByText('İlk Kullanıcı')).toBeInTheDocument();
    expect(screen.queryByText('İkinci Kullanıcı')).not.toBeInTheDocument();
  });

  test('belgeSil yetkili kullanıcı yeni kaydı silmekten vazgeçip eski kaydı kendi yolundan silebilir', async () => {
    useAuth.mockReturnValue({ user: { rol: 'kullanici', yetkiler: { belgeSil: true } } });
    await ara();
    const onay = onayAc(/İlk Kullanıcı/);
    fireEvent.click(within(onay).getByRole('button', { name: 'İptal' }));
    await waitFor(() => expect(onay).not.toBeInTheDocument());
    expect(api.delete).not.toHaveBeenCalled();
    api.delete.mockResolvedValueOnce({ data: { success: true } });
    const eskiOnay = onayAc(/Eski Kullanıcı/);
    fireEvent.click(within(eskiOnay).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(eskiOnay).not.toBeInTheDocument());
    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(api.delete).toHaveBeenCalledWith(`/tesvik/${eski._id}`);
  });

  test('yalnızca düzenleme yetkisi silme düğmesini açmaz', async () => {
    useAuth.mockReturnValue({ user: { rol: 'kullanici', yetkiler: { belgeDuzenle: true } } });
    await ara();
    expect(screen.queryByRole('button', { name: 'Sil' })).not.toBeInTheDocument();
  });

  test('birleşik aramada sistemi veya kayıt kimliği belirsiz satırlar için silme sunulmaz', async () => {
    await ara([eski, { ...ilk, sistem: undefined }, { ...ikinci, _id: undefined }]);
    expect(screen.getAllByRole('button', { name: 'Sil' })).toHaveLength(1);
    expect(within(screen.getByRole('row', { name: /Eski Kullanıcı/ })).getByRole('button', { name: 'Sil' })).toBeEnabled();
  });

  test('sunucu silmeyi reddederse hata gösterilir ve tekrar işlem yapılabilir', async () => {
    await ara();
    api.delete.mockRejectedValueOnce({ response: { data: { message: 'Silme yetkisi yok' } } });
    const onay = onayAc(/İlk Kullanıcı/);
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    expect(await within(onay).findByText(/Silme yetkisi yok/)).toBeInTheDocument();
    api.delete.mockResolvedValueOnce({ data: { success: false, message: 'Kayıt bulunamadı' } });
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    expect(await within(onay).findByText(/Kayıt bulunamadı/)).toBeInTheDocument();
    expect(within(onay).getByRole('button', { name: 'Sil' })).toBeEnabled();
    expect(api.delete).toHaveBeenCalledTimes(2);
    expect(api.delete).toHaveBeenLastCalledWith(`/yeni-tesvik/${ilk._id}`);
  });
});
