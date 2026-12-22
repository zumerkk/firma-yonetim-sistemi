// user-event v13 MUI odak güncellemelerini React 18 act içine almıyor.
/* eslint testing-library/no-unnecessary-act: "off" */
import React, { act } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import MakineYonetimi from './MakineYonetimi';
import YeniMakineYonetimi from '../YeniTesvik/MakineYonetimi';
import api from '../../utils/axios';
import currencyService from '../../services/currencyService';
import tesvikService from '../../services/tesvikService';
import yeniTesvikService from '../../services/yeniTesvikService';

jest.mock('../../utils/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
  uploadPost: jest.fn(),
}));
jest.mock('../../services/tesvikService', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    listMakineRevizyonlari: jest.fn(),
    startMakineRevizyon: jest.fn(),
    saveMakineListeleri: jest.fn(),
    finalizeMakineRevizyon: jest.fn(),
  },
}));
jest.mock('../../services/yeniTesvikService', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    listMakineRevizyonlari: jest.fn(),
    startMakineRevizyon: jest.fn(),
    saveMakineListeleri: jest.fn(),
    finalizeMakineRevizyon: jest.fn(),
  },
}));
jest.mock('../../services/currencyService', () => ({ __esModule: true, default: { getRate: jest.fn() } }));
jest.mock('../../components/Files/FileUpload', () => () => null);
jest.mock('../TesvikMakine/MakineDetailModal', () => () => null);
jest.mock('../../components/Tesvik/EkipmanSatiri', () => () => null);
jest.mock('../../components/common/UstKaydirmaCubugu', () => ({ children }) => (
  <div style={{ width: 2400, height: 400 }}>{children}</div>
));
jest.mock('@mui/x-data-grid', () => {
  const modul = jest.requireActual('@mui/x-data-grid');
  return {
    ...modul,
    DataGrid: (props) => <modul.DataGrid {...props} disableVirtualization />,
  };
});

const belge = {
  _id: 'belge-1',
  tesvikId: '123456',
  gmId: 'GM-1',
  yatirimciUnvan: 'TEST FİRMASI',
  firma: { tamUnvan: 'TEST FİRMASI' },
  makineListeleri: {
    yerli: [
      { rowId: 'yerli-1', siraNo: 1, adiVeOzelligi: 'FORKLİFT', miktar: 1, birim: '142', birimFiyatiTl: 100000, toplamTutariTl: 100000, etuysSecili: true },
    ],
    ithal: [
      { rowId: 'ithal-1', siraNo: 1, adiVeOzelligi: 'İTHAL MAKİNE', miktar: 2, birim: '142', birimFiyatiFob: 100, gumrukDovizKodu: 'EUR', toplamTutarFobUsd: 220, toplamTutarFobTl: 8000 },
    ],
  },
};

jest.setTimeout(60000);
let kayitliBelge;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  kayitliBelge = JSON.parse(JSON.stringify(belge));
  api.get.mockImplementation(async (url) => (url === '/tesvik' || url === '/yeni-tesvik'
    ? { data: { data: { tesvikler: [kayitliBelge] } } }
    : { data: { data: [] } }));
  currencyService.getRate.mockImplementation(async (_kaynak, hedef) => hedef === 'USD' ? 1.1 : 40);
  for (const service of [tesvikService, yeniTesvikService]) {
    service.get.mockImplementation(async () => kayitliBelge);
    service.listMakineRevizyonlari.mockResolvedValue([]);
    service.startMakineRevizyon.mockResolvedValue({ success: true, data: { revizeId: 'baslangic-1' } });
    service.saveMakineListeleri.mockResolvedValue({ success: true });
    service.finalizeMakineRevizyon.mockImplementation(async (_id, payload) => {
      kayitliBelge = { ...kayitliBelge, makineListeleri: { yerli: payload.yerli, ithal: payload.ithal } };
      return { success: true };
    });
  }
});

afterEach(() => jest.restoreAllMocks());

async function revizeyiAc(Component) {
  const view = render(
    <MemoryRouter
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      initialEntries={[{ pathname: '/makine', state: { autoSelectBelgeId: 'belge-1' } }]}
    >
      <Component />
    </MemoryRouter>
  );
  const revize = screen.getByRole('button', { name: 'Revize' });
  await waitFor(() => expect(revize).toBeEnabled(), { timeout: 5000 });
  fireEvent.click(revize);
  await screen.findByRole('button', { name: 'Bitir' }, { timeout: 5000 });
  await waitFor(() => expect(hucre(0, 'birimFiyatiTl')).toBeInTheDocument(), { timeout: 5000 });
  return view;
}

function hucre(satir, alan) {
  return screen.getByRole('grid').querySelector(`[role="row"][data-rowindex="${satir}"] [data-field="${alan}"]`);
}

function sayisalHucreyiDuzenle(satir, alan, deger) {
  const hedef = hucre(satir, alan);
  fireEvent.doubleClick(hedef);
  const girdi = within(hedef).getByRole('textbox');
  expect(girdi).toHaveFocus();
  fireEvent.change(girdi, { target: { value: deger } });
  return girdi;
}

async function sonYerliFiyatiniDuzenle(Component) {
  await revizeyiAc(Component);
  fireEvent.click(within(screen.getByLabelText('Satır Ekle')).getByRole('button'));
  await screen.findByText('Yerli (2)');
  const miktar = sayisalHucreyiDuzenle(1, 'miktar', '2');
  fireEvent.keyDown(miktar, { key: 'Enter', code: 'Enter' });
  await waitFor(() => expect(hucre(1, 'miktar')).toHaveTextContent('2'));
  return sayisalHucreyiDuzenle(1, 'birimFiyatiTl', '400000');
}

describe.each([
  ['eski', MakineYonetimi, tesvikService],
  ['yeni', YeniMakineYonetimi, yeniTesvikService],
])('%s belge makine fiyatı', (_ad, Component, service) => {
test('S.Tarih doğru satırı işaretler, sıra değişimi kayıt kimliğini ve diziyi korur', async () => {
  const satir = kayitliBelge.makineListeleri.yerli[0];
  kayitliBelge.makineListeleri.yerli = [16, 2, 18].map((siraNo) => ({
    ...satir, siraNo, rowId: 'y' + siraNo, adiVeOzelligi: 'Makine ' + siraNo,
    silinmeTarihi: siraNo === 16 ? '2026-12-01' : null
  }));
  await revizeyiAc(Component);
  expect(hucre(0, 'adi')).toHaveTextContent('Makine 2');
  expect(hucre(1, 'adi').closest('[role=row]')).toHaveClass('makine-silinmis');
  const sira = within(hucre(2, 'siraNo')).getByRole('spinbutton');
  fireEvent.change(sira, { target: { value: '14' } });
  fireEvent.blur(sira);
  await waitFor(() => expect(hucre(1, 'adi')).toHaveTextContent('Makine 18'));
  const duzenle = (indeks, deger) => {
    const tarih = hucre(indeks, 'silinmeTarihi').querySelector('input');
    fireEvent.change(tarih, { target: { value: deger } });
    fireEvent.blur(tarih);
  };
  duzenle(1, '2026-12-21');
  duzenle(2, '');
  expect(hucre(1, 'adi').closest('[role=row]')).toHaveClass('makine-silinmis');
  expect(hucre(2, 'adi').closest('[role=row]')).not.toHaveClass('makine-silinmis');
  fireEvent.click(within(screen.getByLabelText('Satır Ekle')).getByRole('button'));
  expect(within(hucre(3, 'siraNo')).getByRole('spinbutton')).toHaveValue(17);
  fireEvent.click(screen.getByRole('button', { name: 'Bitir' }));
  await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
  const kayit = service.finalizeMakineRevizyon.mock.calls[0][1].yerli;
  expect(kayit.map((r) => [r.rowId, r.siraNo]).slice(0, 3)).toEqual([['y16', 16], ['y2', 2], ['y18', 14]]);
  expect(kayit[0].silinmeTarihi).toBeNull();
  expect(new Date(kayit[2].silinmeTarihi).toISOString()).toBe('2026-12-21T00:00:00.000Z');
});

test('son makinenin fiyatı hücreden doğrudan Bitir seçildiğinde toplamıyla kaydedilir', async () => {
  const birimFiyat = await sonYerliFiyatiniDuzenle(Component);
  expect(birimFiyat).toHaveFocus();
  const bitir = screen.getByRole('button', { name: 'Bitir' });
  // user-event v13 tetiklediği MUI odak güncellemelerini act ile sarmalamıyor.
  // eslint-disable-next-line testing-library/no-unnecessary-act
  await act(async () => { userEvent.click(bitir); });

  await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
  expect(service.finalizeMakineRevizyon).toHaveBeenCalledWith('belge-1', expect.objectContaining({
    yerli: [
      expect.objectContaining({ rowId: 'yerli-1', toplamTutariTl: 100000, etuysSecili: true }),
      expect.objectContaining({ siraNo: 2, miktar: 2, birimFiyatiTl: 400000, toplamTutariTl: 800000 }),
    ],
  }));
});

test('son makinenin fiyatını Enter ile onaylamak başka satır eklemeden toplamı günceller', async () => {
  const birimFiyat = await sonYerliFiyatiniDuzenle(Component);
  fireEvent.keyDown(birimFiyat, { key: 'Enter', code: 'Enter' });

  expect(await screen.findByText(/Yerli: 900\.000/)).toBeInTheDocument();
  expect(screen.getByText('Yerli (2)')).toBeInTheDocument();
});

test('Bitir, son ithal makinenin iki kur hesabı tamamlanınca kaydeder', async () => {
  let kurlariCoz;
  const kurlar = new Promise((resolve) => { kurlariCoz = resolve; });
  currencyService.getRate.mockImplementation(async (_kaynak, hedef) => (await kurlar)[hedef]);
  await revizeyiAc(Component);
  const bitir = screen.getByRole('button', { name: 'Bitir' });
  fireEvent.click(screen.getByRole('button', { name: 'İthal (1)' }));
  sayisalHucreyiDuzenle(0, 'birimFiyatiFob', '150');
  fireEvent.click(bitir);

  await waitFor(() => expect(currencyService.getRate).toHaveBeenCalledTimes(2));
  expect(service.finalizeMakineRevizyon).not.toHaveBeenCalled();
  await act(async () => { kurlariCoz({ USD: 1.1, TRY: 40 }); });

  expect(service.finalizeMakineRevizyon).toHaveBeenCalledWith('belge-1', expect.objectContaining({
    ithal: [expect.objectContaining({ rowId: 'ithal-1', miktar: 2, birimFiyatiFob: 150, toplamTutarFobUsd: 330, toplamTutarFobTl: 12000 })],
  }));
});


test('Türkçe fiyat yapıştırılınca dördüncü satır ve genel toplam odaktayken güncellenir, Bitir sonrası yeniden açılır', async () => {
  kayitliBelge.makineListeleri.yerli = [
    { ...belge.makineListeleri.yerli[0], adiVeOzelligi: 'FORKLİFT' },
    { ...belge.makineListeleri.yerli[0], rowId: 'yerli-2', siraNo: 2, adiVeOzelligi: 'LİFT', miktar: 2, birimFiyatiTl: 650000, toplamTutariTl: 1300000 },
    { ...belge.makineListeleri.yerli[0], rowId: 'yerli-3', siraNo: 3, adiVeOzelligi: 'LİFT 2', miktar: 2, birimFiyatiTl: 350000, toplamTutariTl: 700000 },
  ];
  const view = await revizeyiAc(Component);
  fireEvent.click(within(screen.getByLabelText('Satır Ekle')).getByRole('button'));
  await screen.findByText('Yerli (4)');
  const miktar = sayisalHucreyiDuzenle(3, 'miktar', '2');
  fireEvent.keyDown(miktar, { key: 'Enter', code: 'Enter' });
  await waitFor(() => expect(hucre(3, 'miktar')).toHaveTextContent('2'));
  const fiyat = sayisalHucreyiDuzenle(3, 'birimFiyatiTl', '');
  await act(async () => { userEvent.paste(fiyat, '400.000'); });
  expect(fiyat).toHaveFocus();
  expect(fiyat).toHaveValue('400.000');
  expect(screen.getByText(/Yerli: 2\.900\.000/)).toBeInTheDocument();
  expect(hucre(3, 'toplamTl')).toHaveTextContent('800.000');
  await act(async () => { userEvent.click(screen.getByRole('button', { name: 'Bitir' })); });
  await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
  expect(kayitliBelge.makineListeleri.yerli[3]).toMatchObject({ miktar: 2, birimFiyatiTl: 400000, toplamTutariTl: 800000 });
  expect(kayitliBelge.makineListeleri.yerli.reduce((toplam, satir) => toplam + satir.toplamTutariTl, 0)).toBe(2900000);
  view.unmount();
  await revizeyiAc(Component);
  expect(screen.getByText(/Yerli: 2\.900\.000/)).toBeInTheDocument();
  await waitFor(() => expect(hucre(3, 'toplamTl')).toHaveTextContent('800.000'));
});

test('Hızlı modda Türkçe ondalıklı fiyat odak ve girdi kimliği korunarak canlı hesaplanır ve kaydedilir', async () => {
  await revizeyiAc(Component);
  fireEvent.click(screen.getByRole('button', { name: 'Hızlı' }));
  const fiyat = screen.getByRole('textbox', { name: '1. B.Fiy' });
  await act(async () => { userEvent.click(fiyat); });
  fireEvent.change(fiyat, { target: { value: '400.000,25' } });
  expect(fiyat).toHaveFocus();
  expect(screen.getByRole('textbox', { name: '1. B.Fiy' })).toBe(fiyat);
  expect(screen.getByText(/Yerli: 400\.000,25/)).toBeInTheDocument();
  await act(async () => { userEvent.click(screen.getAllByRole('button', { name: 'Bitir' })[0]); });
  await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
  expect(kayitliBelge.makineListeleri.yerli[0]).toMatchObject({ birimFiyatiTl: 400000.25, toplamTutariTl: 400000.25 });
});

test('Escape odaktaki Türkçe ondalıklı fiyat taslağını geri alır', async () => {
  await revizeyiAc(Component);
  const fiyat = sayisalHucreyiDuzenle(0, 'birimFiyatiTl', '400.000,25');
  expect(screen.getByText(/Yerli: 400\.000,25/)).toBeInTheDocument();
  fireEvent.keyDown(fiyat, { key: 'Escape', code: 'Escape' });
  expect(await screen.findByText(/Yerli: 100\.000/)).toBeInTheDocument();
  expect(hucre(0, 'toplamTl')).toHaveTextContent('100.000');
});
});

test('yeni belgede Ctrl+S odaktaki fiyatı kaydeder ve revize açık kalır', async () => {
  await revizeyiAc(YeniMakineYonetimi);
  const fiyat = sayisalHucreyiDuzenle(0, 'birimFiyatiTl', '400.000,25');
  fireEvent.keyDown(fiyat, { key: 's', code: 'KeyS', ctrlKey: true });
  await waitFor(() => expect(yeniTesvikService.saveMakineListeleri).toHaveBeenCalled());
  expect(yeniTesvikService.saveMakineListeleri).toHaveBeenLastCalledWith('belge-1', expect.objectContaining({
    yerli: [expect.objectContaining({ birimFiyatiTl: 400000.25, toplamTutariTl: 400000.25 })],
  }));
  expect(yeniTesvikService.finalizeMakineRevizyon).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Bitir' })).toBeInTheDocument();
});

async function hizliListeyiAc(Component, ithal = false) {
  await revizeyiAc(Component);
  fireEvent.click(screen.getByRole('button', { name: 'Hızlı' }));
  if (ithal) fireEvent.click(screen.getAllByRole('button', { name: `İthal (${kayitliBelge.makineListeleri.ithal.length})` }).slice(-1)[0]);
}

async function cokHucreYapistir(etiket, metin) {
  const hedef = screen.getByLabelText(etiket);
  await act(async () => { userEvent.click(hedef); });
  fireEvent.paste(hedef, { clipboardData: { getData: () => metin } });
}

async function hizliBitir() {
  const bitir = screen.getAllByRole('button', { name: 'Bitir' }).slice(-1)[0];
  await waitFor(() => expect(bitir).toBeEnabled());
  await act(async () => { userEvent.click(bitir); });
}

describe.each([
  ['eski', MakineYonetimi, tesvikService],
  ['yeni', YeniMakineYonetimi, yeniTesvikService],
])('%s hızlı yapıştırma bütünlüğü', (_ad, Component, service) => {
  test('hızlı girişte sıra değişince odaklı hücreye yapıştırma aynı kimlikten başlar', async () => {
    const satir = kayitliBelge.makineListeleri.yerli[0];
    kayitliBelge.makineListeleri.yerli = [13, 16].map((siraNo) => ({ ...satir, siraNo, rowId: 'y' + siraNo }));
    await hizliListeyiAc(Component);
    const girdi = screen.getByLabelText('16. Sıra');
    await act(async () => { userEvent.click(girdi); });
    fireEvent.change(girdi, { target: { value: '12' } });
    fireEvent.keyDown(girdi, { key: 'Enter' });
    await waitFor(() => expect(girdi).toHaveAccessibleName('12. Sıra'));
    fireEvent.paste(girdi, { clipboardData: { getData: () => '12\tYENİ-ID' } });
    await hizliBitir();
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.yerli.map((r) => [r.rowId, r.siraNo, r.makineId]))
      .toEqual([['y13', 13, ''], ['y16', 12, 'YENİ-ID']]);
  });

  test('hızlı ithal girişinde S.Tarih ve yapıştırma görünen sıraya göre doğru makineyi hedefler', async () => {
    const satir = kayitliBelge.makineListeleri.ithal[0];
    kayitliBelge.makineListeleri.ithal = [16, 14].map((siraNo) => ({
      ...satir, siraNo, rowId: 'i' + siraNo, silinmeTarihi: siraNo === 14 ? '2026-12-01' : null
    }));
    await hizliListeyiAc(Component, true);
    const adlar = screen.getAllByRole('textbox', { name: /\. Adı$/ });
    expect(adlar[0]).toHaveAccessibleName('14. Adı');
    expect(adlar[0].closest('tr')).toHaveClass('makine-silinmis');
    await cokHucreYapistir('14. Adı', 'ÖNCE\nSONRA');
    await hizliBitir();
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.ithal.map((r) => [r.rowId, r.adiVeOzelligi]))
      .toEqual([['i16', 'SONRA'], ['i14', 'ÖNCE']]);
  });

  test('yerli mevcut ve yeni satırın miktarı ve fiyatı odak bırakılmadan birlikte kaydedilir', async () => {
    await hizliListeyiAc(Component);
    await cokHucreYapistir('1. Adet', '3\t142\t150\n4\t142\t200');
    expect(screen.getByText(/Yerli: 1\.250/)).toBeInTheDocument();
    await hizliBitir();
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.yerli).toEqual([
      expect.objectContaining({ miktar: 3, birimFiyatiTl: 150, toplamTutariTl: 450 }),
      expect.objectContaining({ miktar: 4, birimFiyatiTl: 200, toplamTutariTl: 800 }),
    ]);
  });

  test('ithal mevcut ve yeni satır yapıştırıldıktan hemen sonra Bitir iki kuru bekler', async () => {
    let coz;
    const kurlar = new Promise((resolve) => { coz = resolve; });
    currencyService.getRate.mockImplementation(async (_kaynak, hedef) => (await kurlar)[hedef]);
    await hizliListeyiAc(Component, true);
    await cokHucreYapistir('1. Adet', '3\t142\t150\tEUR\n4\t142\t200\tEUR');
    await hizliBitir();
    expect(service.finalizeMakineRevizyon).not.toHaveBeenCalled();
    await act(async () => { coz({ USD: 1.1, TRY: 40 }); });
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.ithal).toEqual([
      expect.objectContaining({ miktar: 3, birimFiyatiFob: 150, toplamTutarFobUsd: 495, toplamTutarFobTl: 18000 }),
      expect.objectContaining({ miktar: 4, birimFiyatiFob: 200, toplamTutarFobUsd: 880, toplamTutarFobTl: 32000 }),
    ]);
  });

  test('geciken ithal kur sonucu son miktar/fiyat ve daha yeni makine adını ezmez', async () => {
    let coz;
    const kurlar = new Promise((resolve) => { coz = resolve; });
    currencyService.getRate.mockImplementation(async (_kaynak, hedef) => (await kurlar)[hedef]);
    await hizliListeyiAc(Component, true);
    await cokHucreYapistir('1. Adı', 'İLK AD\t3\t142\t150\tEUR');
    await cokHucreYapistir('1. Adet', '5\t142\t200\tEUR');
    const ad = screen.getByRole('textbox', { name: '1. Adı' });
    await act(async () => { userEvent.click(ad); });
    fireEvent.change(ad, { target: { value: 'SON AD' } });
    fireEvent.blur(ad);
    await act(async () => { coz({ USD: 1.1, TRY: 40 }); });
    await hizliBitir();
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.ithal[0]).toMatchObject({ adiVeOzelligi: 'SON AD', miktar: 5, birimFiyatiFob: 200, toplamTutarFobUsd: 1100, toplamTutarFobTl: 40000 });
  });

  test('kur alınamıyorsa Bitir engellenir, kur düzelince aynı değerlerle yeniden kaydedilir', async () => {
    currencyService.getRate.mockRejectedValue(new Error('kur servisi kapalı'));
    await hizliListeyiAc(Component, true);
    await cokHucreYapistir('1. Adet', '3\t142\t150\tEUR');
    await hizliBitir();
    await screen.findByText(/(?:Revize bitirilemedi|Makine listesi kaydedilemedi): .*kuru alınamadı/);
    expect(service.finalizeMakineRevizyon).not.toHaveBeenCalled();
    currencyService.getRate.mockImplementation(async (_kaynak, hedef) => hedef === 'USD' ? 1.1 : 40);
    await hizliBitir();
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.ithal[0]).toMatchObject({ miktar: 3, birimFiyatiFob: 150, toplamTutarFobUsd: 495, toplamTutarFobTl: 18000 });
  });

  test('yeniden açılmış eksik toplamlar kur hatasını bellekte tutmadan da kaydı engeller ve tek tekrarda düzelir', async () => {
    kayitliBelge.makineListeleri.ithal[0] = {
      ...kayitliBelge.makineListeleri.ithal[0], miktar: 3, birimFiyatiFob: 150, toplamTutarFobUsd: 0, toplamTutarFobTl: 0
    };
    currencyService.getRate.mockRejectedValue(new Error('kur servisi kapalı'));
    await revizeyiAc(Component);
    await act(async () => { userEvent.click(screen.getByRole('button', { name: 'Bitir' })); });
    await screen.findByText(/(?:Revize bitirilemedi|Makine listesi kaydedilemedi): .*kuru alınamadı/);
    expect(service.finalizeMakineRevizyon).not.toHaveBeenCalled();
    currencyService.getRate.mockImplementation(async (_kaynak, hedef) => hedef === 'USD' ? 1.1 : 40);
    await act(async () => { userEvent.click(screen.getByRole('button', { name: 'Bitir' })); });
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.ithal[0]).toMatchObject({ miktar: 3, birimFiyatiFob: 150, toplamTutarFobUsd: 495, toplamTutarFobTl: 18000 });
  });

  test('manuel kur varken açıkça yazılan TL, kur servisi kapalıyken de kaydedilir', async () => {
    kayitliBelge.makineListeleri.ithal[0] = { ...kayitliBelge.makineListeleri.ithal[0], kurManuel: true, kurManuelDeger: 40 };
    await hizliListeyiAc(Component, true);
    currencyService.getRate.mockRejectedValue(new Error('kur servisi kapalı'));
    const tl = screen.getByRole('textbox', { name: '1. ₺' });
    await act(async () => { userEvent.click(tl); });
    fireEvent.change(tl, { target: { value: '9.999' } });
    await hizliBitir();
    await waitFor(() => expect(service.finalizeMakineRevizyon).toHaveBeenCalledTimes(1));
    expect(kayitliBelge.makineListeleri.ithal[0]).toMatchObject({ toplamTutarFobTl: 9999, kurManuel: true });
  });
});
