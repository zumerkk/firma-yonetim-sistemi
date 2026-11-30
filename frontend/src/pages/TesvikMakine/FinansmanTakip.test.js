import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import FinansmanTakip from './FinansmanTakip';
import svc from '../../services/tesvikMakineService';
import { saveBlobResponse } from './helpers';

jest.mock('../../services/tesvikMakineService', () => ({
  finansmanlariGetir: jest.fn(), finansmanEkle: jest.fn(), finansmanGuncelle: jest.fn(), finansmanSil: jest.fn(), finansmanEvrakiIndir: jest.fn(),
  musteriFinansmanlariniGetir: jest.fn(), musteriFinansmanEkle: jest.fn(), musteriFinansmanGuncelle: jest.fn(), musteriFinansmanSil: jest.fn(), musteriFinansmanEvrakiIndir: jest.fn()
}));
jest.mock('./helpers', () => ({ ...jest.requireActual('./helpers'), saveBlobResponse: jest.fn() }));

const plan = { _id: 'evrak-1', dosyaAdi: 'plan.pdf', mimeType: 'application/pdf', fileSize: 25 };
const ilk = {
  _id: 'kalem-1', krediTuru: 'kredi', bankaAdi: 'Deneme Bankası', kullanimTarihi: '2026-11-30T00:00:00.000Z',
  kullanimMiktari: 1200.5, dovizCinsi: 'USD', krediKaynagi: 'dis', evraklar: [plan], duzenlenebilir: true, silinebilir: true, kaynak: 'personel'
};
const liste = (kalemler = []) => ({ kalemler, dovizler: [{ kod: 'TRY', aciklama: 'Türk Lirası' }, { kod: 'USD', aciklama: 'ABD Doları' }, { kod: 'EUR', aciklama: 'Euro' }] });
const sec = (etiket, ad) => { fireEvent.mouseDown(screen.getByRole('combobox', { name: etiket })); fireEvent.click(screen.getByRole('option', { name: ad })); };
const yeniForm = async (musteri = false) => {
  const ekle = screen.getByRole('button', { name: 'Finansman Ekle' });
  await waitFor(() => expect(ekle).toBeEnabled());
  fireEvent.click(ekle);
  fireEvent.change(screen.getByLabelText(/Banka Adı/), { target: { value: 'Yeni Banka' } });
  fireEvent.change(screen.getByLabelText(/Kullanım Tarihi/), { target: { value: '2026-11-30' } });
  fireEvent.change(screen.getByLabelText(/Kullanım Miktarı/), { target: { value: '1.500,75' } });
  if (musteri) fireEvent.change(screen.getByLabelText(/Adınız Soyadınız/), { target: { value: 'Test Kullanıcısı' } });
};
const dosyalariSec = () => fireEvent.change(screen.getByLabelText(/İtfa Planı/), { target: { files: [
  new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' }),
  new File(['excel'], 'taksitler.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
] } });

beforeEach(() => { jest.resetAllMocks(); localStorage.clear(); });

test('salt okunur personel istenen tüm finansman alanlarını ve güvenli itfa planı indirmesini görür', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste([ilk]));
  const response = { data: new Blob(['plan']) };
  svc.finansmanEvrakiIndir.mockResolvedValue(response);
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir={false} />);
  const satir = within(await screen.findByRole('row', { name: /Deneme Bankası/ }));
  for (const alan of ['Kredi', 'Deneme Bankası', '30.11.2026', 'USD', 'Dış Kredi']) expect(satir.getByText(alan, { exact: true })).toBeInTheDocument();
  expect(satir.getByText(/1\.200,50/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Finansman Ekle|finansmanını düzenle|finansmanını sil/ })).toBeNull();
  fireEvent.click(satir.getByRole('button', { name: 'plan.pdf' }));
  await waitFor(() => expect(saveBlobResponse).toHaveBeenCalledWith(response, 'plan.pdf'));
  expect(svc.finansmanEvrakiIndir).toHaveBeenCalledWith('Tesvik', 'belge-1', 'kalem-1', 'evrak-1', { signal: expect.anything() });
});

test('müşteri finansman ve kredi kaynağını seçer, eksik itfa planında durur ve PDF/Excel ile tek kayıtta gönderir', async () => {
  svc.musteriFinansmanlariniGetir.mockResolvedValue(liste());
  svc.musteriFinansmanEkle.mockResolvedValue({ ...ilk, bankaAdi: 'Yeni Banka', kullanimMiktari: 1500.75, krediTuru: 'finansalKiralama' });
  render(<FinansmanTakip musteriToken="firma-token" />);
  await yeniForm(true);
  sec(/Kredi \/ Finansal Kiralama/, 'Finansal Kiralama'); sec(/İç Kredi \/ Dış Kredi/, 'Dış Kredi'); sec(/Döviz Cinsi/, 'USD — ABD Doları');
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(screen.getByRole('alert')).toHaveTextContent('İtfa Planı yüklenmemiştir');
  expect(svc.musteriFinansmanEkle).not.toHaveBeenCalled();
  expect(screen.getByLabelText(/İtfa Planı/)).toHaveAttribute('multiple');
  dosyalariSec(); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [token, data, options] = svc.musteriFinansmanEkle.mock.calls[0];
  expect(token).toBe('firma-token'); expect(options.signal).toBeDefined();
  expect(data.getAll('itfaPlani').map(({ name }) => name)).toEqual(['plan.pdf', 'taksitler.xlsx']);
  expect(JSON.parse(data.get('veri'))).toMatchObject({ krediTuru: 'finansalKiralama', krediKaynagi: 'dis', bankaAdi: 'Yeni Banka',
    kullanimTarihi: '2026-11-30', kullanimMiktari: 1500.75, dovizCinsi: 'USD', giren: 'Test Kullanıcısı', istekId: expect.any(String) });
  expect(screen.getByRole('row', { name: /Yeni Banka/ })).toHaveTextContent('1.500,75');
});

test('personel kayıt isteği başarısız olursa alanlar, dosyalar ve aynı istek kimliğiyle yeniden denenir', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste());
  svc.finansmanEkle.mockRejectedValueOnce({ response: { data: { message: 'Depoya ulaşılamadı.' } } }).mockResolvedValueOnce({ ...ilk, bankaAdi: 'Yeni Banka' });
  render(<FinansmanTakip tesvikModel="YeniTesvik" tesvikId="belge-2" duzenlenebilir />);
  await yeniForm(); dosyalariSec(); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Depoya ulaşılamadı.');
  expect(screen.getByLabelText(/Banka Adı/)).toHaveValue('Yeni Banka');
  expect(screen.getByText('taksitler.xlsx')).toBeInTheDocument();
  const onceki = svc.finansmanEkle.mock.calls[0][2];
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(svc.finansmanEkle).toHaveBeenCalledTimes(2);
  expect(svc.finansmanEkle.mock.calls[1][2].get('veri')).toBe(onceki.get('veri'));
  expect(svc.finansmanEkle.mock.calls[1][2].getAll('itfaPlani')).toEqual(onceki.getAll('itfaPlani'));
});

test('müşteri personelin kaydını mevcut planla yeniden yüklemeden kısmi olarak düzenleyebilir', async () => {
  svc.musteriFinansmanlariniGetir.mockResolvedValue(liste([ilk]));
  svc.musteriFinansmanGuncelle.mockResolvedValue({ ...ilk, bankaAdi: 'Güncel Banka' });
  render(<FinansmanTakip musteriToken="firma-token" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Deneme Bankası finansmanını düzenle' }));
  expect(screen.getByLabelText(/Kullanım Tarihi/)).toHaveValue('2026-11-30');
  expect(screen.getByRole('button', { name: 'plan.pdf' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Banka Adı/), { target: { value: 'Güncel Banka' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(svc.musteriFinansmanGuncelle).toHaveBeenCalledWith('firma-token', 'kalem-1', {
    bankaAdi: 'Güncel Banka', giren: '', istekId: expect.any(String)
  }, { signal: expect.anything() });
  expect(screen.queryByText('Deneme Bankası')).toBeNull();
  expect(screen.getByText('Güncel Banka')).toBeInTheDocument();
});

test('müşteri silme hatasında kaydı kaybetmez ve onaylı tekrar sonrasında listeden kaldırır', async () => {
  svc.musteriFinansmanlariniGetir.mockResolvedValue(liste([ilk]));
  svc.musteriFinansmanSil.mockRejectedValueOnce({ response: { data: { message: 'Tekrar deneyin.' } } }).mockResolvedValueOnce({ _id: ilk._id });
  render(<FinansmanTakip musteriToken="firma-token" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Deneme Bankası finansmanını sil' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sil', exact: true }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Tekrar deneyin.');
  expect(screen.getByText('Deneme Bankası', { exact: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sil', exact: true }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('Henüz finansman kaydı yok.')).toBeInTheDocument();
  expect(svc.musteriFinansmanSil).toHaveBeenLastCalledWith('firma-token', 'kalem-1', { signal: expect.anything() });
});

test('geçersiz dosya ve silinen seçili plan kayıt oluşturmaz', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste());
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir />);
  await yeniForm();
  fireEvent.change(screen.getByLabelText(/İtfa Planı/), { target: { files: [new File(['html'], 'plan.html')] } });
  expect(screen.getByRole('alert')).toHaveTextContent('PDF veya Excel dosyası seçin');
  dosyalariSec();
  for (const ad of ['plan.pdf', 'taksitler.xlsx']) fireEvent.keyUp(screen.getByRole('button', { name: ad }), { key: 'Delete' });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(screen.getByRole('alert')).toHaveTextContent('İtfa Planı yüklenmemiştir');
  expect(svc.finansmanEkle).not.toHaveBeenCalled();
});

test('yüklenirken ayrılmak isteği iptal eder ve geç gelen eski listeyi yansıtmaz', async () => {
  let coz;
  svc.finansmanlariGetir.mockImplementation(() => new Promise((resolve) => { coz = resolve; }));
  const { unmount } = render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir />);
  expect(screen.getByRole('progressbar', { name: 'Finansman kayıtları yükleniyor' })).toBeInTheDocument();
  const signal = svc.finansmanlariGetir.mock.calls[0][2].signal;
  unmount(); expect(signal.aborted).toBe(true);
  await act(async () => { coz(liste([ilk])); });
});
