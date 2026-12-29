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
  kullanimMiktariTl: 45000.75, dovizCinsi: 'USD', dovizTutari: 1200.5, krediKaynagi: 'dis', evraklar: [plan], duzenlenebilir: true, silinebilir: true, kaynak: 'personel'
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

test('finansman girişinde önceki firmadan kalan ortak isim gösterilmez', async () => {
  localStorage.setItem('musteriBelge.giren', 'Cahit ağar');
  localStorage.setItem('musteriBelge.giren:baska-firma', 'Başka Firma Yetkilisi');
  svc.musteriFinansmanlariniGetir.mockResolvedValue(liste());
  render(<FinansmanTakip musteriToken="firma-token" />);
  await yeniForm();
  expect(screen.getByLabelText(/Adınız Soyadınız/)).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
});

test('salt okunur personel istenen tüm finansman alanlarını ve güvenli itfa planı indirmesini görür', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste([ilk]));
  const response = { data: new Blob(['plan']) };
  svc.finansmanEvrakiIndir.mockResolvedValue(response);
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir={false} />);
  const satir = within(await screen.findByRole('row', { name: /Deneme Bankası/ }));
  for (const alan of ['Kredi', 'Deneme Bankası', '30.11.2026', 'USD', 'Dış Kredi']) expect(satir.getByText(alan, { exact: true })).toBeInTheDocument();
  expect(satir.getByText(/1\.200,50/)).toBeInTheDocument();
  expect(satir.getByText(/45\.000,75/)).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Kullanım Miktarı TL' })).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: 'Döviz Tutarı' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Finansman Ekle|finansmanını düzenle|finansmanını sil/ })).toBeNull();
  fireEvent.click(satir.getByRole('button', { name: 'plan.pdf' }));
  await waitFor(() => expect(saveBlobResponse).toHaveBeenCalledWith(response, 'plan.pdf'));
  expect(svc.finansmanEvrakiIndir).toHaveBeenCalledWith('Tesvik', 'belge-1', 'kalem-1', 'evrak-1', { signal: expect.anything() });
});

test('müşteri finansman ve kredi kaynağını seçer, eksik itfa planında durur ve PDF/Excel ile tek kayıtta gönderir', async () => {
  svc.musteriFinansmanlariniGetir.mockResolvedValue(liste());
  svc.musteriFinansmanEkle.mockResolvedValue({ ...ilk, bankaAdi: 'Yeni Banka', kullanimMiktariTl: 1500.75, dovizTutari: 25.5, krediTuru: 'finansalKiralama' });
  render(<FinansmanTakip musteriToken="firma-token" />);
  await yeniForm(true);
  sec(/Kredi \/ Finansal Kiralama/, 'Finansal Kiralama'); sec(/İç Kredi \/ Dış Kredi/, 'Dış Kredi'); sec(/Döviz Cinsi/, 'USD — ABD Doları');
  fireEvent.change(screen.getByLabelText(/Döviz Tutarı/), { target: { value: '25,50' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(screen.getByRole('alert')).toHaveTextContent('İtfa Planı yüklenmemiştir');
  expect(svc.musteriFinansmanEkle).not.toHaveBeenCalled();
  expect(screen.getByLabelText(/İtfa Planı/)).toHaveAttribute('multiple');
  dosyalariSec(); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(localStorage.getItem('musteriBelge.giren:firma-token')).toBe('Test Kullanıcısı');
  expect(localStorage.getItem('musteriBelge.giren')).toBeNull();
  const [token, data, options] = svc.musteriFinansmanEkle.mock.calls[0];
  expect(token).toBe('firma-token'); expect(options.signal).toBeDefined();
  expect(data.getAll('itfaPlani').map(({ name }) => name)).toEqual(['plan.pdf', 'taksitler.xlsx']);
  expect(JSON.parse(data.get('veri'))).toMatchObject({ krediTuru: 'finansalKiralama', krediKaynagi: 'dis', bankaAdi: 'Yeni Banka',
    kullanimTarihi: '2026-11-30', kullanimMiktariTl: 1500.75, dovizCinsi: 'USD', dovizTutari: 25.5, giren: 'Test Kullanıcısı', istekId: expect.any(String) });
  expect(screen.getByRole('row', { name: /Yeni Banka/ })).toHaveTextContent('1.500,75');
});

test('döviz seçmeden zorunlu TL tutarıyla kayıt yapılır ve döviz tutarı boş kalır', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste());
  svc.finansmanEkle.mockResolvedValue({ ...ilk, bankaAdi: 'Yeni Banka', kullanimMiktariTl: 1500.75, dovizCinsi: null, dovizTutari: null });
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir />);
  await yeniForm();
  expect(screen.getByRole('combobox', { name: 'Döviz Cinsi' })).not.toHaveAttribute('aria-required', 'true');
  expect(screen.queryByLabelText(/Döviz Tutarı/)).toBeNull();
  dosyalariSec(); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const veri = JSON.parse(svc.finansmanEkle.mock.calls[0][2].get('veri'));
  expect(veri).toMatchObject({ kullanimMiktariTl: 1500.75, dovizCinsi: null, dovizTutari: null });
  expect(veri).not.toHaveProperty('kullanimMiktari');
  const hucreler = within(screen.getByRole('row', { name: /Yeni Banka/ })).getAllByRole('cell');
  expect(hucreler[3]).toHaveTextContent('1.500,75');
  expect(hucreler[4]).toHaveTextContent('–');
  expect(hucreler[5]).toHaveTextContent('–');
});

test('döviz seçilince yanındaki tutar gerekir, TL tutarı da her zaman zorunludur', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste());
  svc.finansmanEkle.mockResolvedValue({ ...ilk, bankaAdi: 'Yeni Banka', kullanimMiktariTl: 2000.25, dovizCinsi: 'EUR', dovizTutari: 30 });
  render(<FinansmanTakip tesvikModel="YeniTesvik" tesvikId="belge-2" duzenlenebilir />);
  await yeniForm();
  sec(/Döviz Cinsi/, 'EUR — Euro');
  expect(screen.getByLabelText(/Döviz Tutarı/)).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Döviz Tutarı/), { target: { value: '30' } });
  fireEvent.change(screen.getByLabelText(/Kullanım Miktarı TL/), { target: { value: '' } });
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Kullanım Miktarı TL/), { target: { value: '2.000,25' } });
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeEnabled();
  dosyalariSec(); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(JSON.parse(svc.finansmanEkle.mock.calls[0][2].get('veri'))).toMatchObject({ kullanimMiktariTl: 2000.25, dovizCinsi: 'EUR', dovizTutari: 30 });
});

test('döviz seçimi kaldırılınca döviz tutarı temizlenir ve TL tutarı korunur', async () => {
  svc.musteriFinansmanlariniGetir.mockResolvedValue(liste([ilk]));
  svc.musteriFinansmanGuncelle.mockResolvedValue({ ...ilk, dovizCinsi: null, dovizTutari: null });
  render(<FinansmanTakip musteriToken="firma-token" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Deneme Bankası finansmanını düzenle' }));
  sec(/Döviz Cinsi/, 'Döviz seçilmedi');
  expect(screen.queryByLabelText(/Döviz Tutarı/)).toBeNull();
  expect(screen.getByLabelText(/Kullanım Miktarı TL/)).toHaveValue('45.000,75');
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(svc.musteriFinansmanGuncelle).toHaveBeenCalledWith('firma-token', 'kalem-1', {
    dovizCinsi: null, dovizTutari: null, giren: '', istekId: expect.any(String)
  }, { signal: expect.anything() });
});

test('döviz değişince tutar yeniden girilir ve aynı sayı olsa bile yeni para birimiyle gönderilir', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste([ilk]));
  svc.finansmanGuncelle.mockResolvedValue({ ...ilk, dovizCinsi: 'EUR' });
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir />);
  fireEvent.click(await screen.findByRole('button', { name: 'Deneme Bankası finansmanını düzenle' }));
  sec(/Döviz Cinsi/, 'EUR — Euro');
  expect(screen.getByLabelText(/Döviz Tutarı/)).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Döviz Tutarı/), { target: { value: '1.200,50' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(svc.finansmanGuncelle).toHaveBeenCalledWith('Tesvik', 'belge-1', 'kalem-1', {
    dovizCinsi: 'EUR', dovizTutari: 1200.5, istekId: expect.any(String)
  }, { signal: expect.anything() });
});

test('eski dövizli kayıtta TL tahmin edilmez, gerçek TL girilmeden düzenleme kaydedilemez', async () => {
  const eski = { ...ilk, kullanimMiktari: 600, dovizCinsi: 'EUR' };
  delete eski.kullanimMiktariTl; delete eski.dovizTutari;
  svc.finansmanlariGetir.mockResolvedValue(liste([eski]));
  svc.finansmanGuncelle.mockResolvedValue({ ...ilk, kullanimMiktariTl: 24000, dovizCinsi: 'EUR', dovizTutari: 600 });
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir />);
  const satir = within(await screen.findByRole('row', { name: /Deneme Bankası/ }));
  expect(satir.getByText('TL tutarı girilmeli')).toBeInTheDocument();
  expect(satir.getByText(/600,00/)).toBeInTheDocument();
  fireEvent.click(satir.getByRole('button', { name: /finansmanını düzenle/ }));
  expect(screen.getByLabelText(/Kullanım Miktarı TL/)).toHaveValue('');
  expect(screen.getByLabelText(/Döviz Tutarı/)).toHaveValue('600,00');
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Kullanım Miktarı TL/), { target: { value: '24.000,00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(svc.finansmanGuncelle).toHaveBeenCalledWith('Tesvik', 'belge-1', 'kalem-1', {
    kullanimMiktariTl: 24000, istekId: expect.any(String)
  }, { signal: expect.anything() });
  expect(screen.queryByText('TL tutarı girilmeli')).toBeNull();
});

test('eski TRY kaydı TL olarak gösterilir, döviz alanları boş tutulur', async () => {
  const eski = { ...ilk, kullanimMiktari: 1750, dovizCinsi: 'TRY' };
  delete eski.kullanimMiktariTl; delete eski.dovizTutari;
  svc.finansmanlariGetir.mockResolvedValue(liste([eski]));
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir={false} />);
  const hucreler = within(await screen.findByRole('row', { name: /Deneme Bankası/ })).getAllByRole('cell');
  expect(hucreler[3]).toHaveTextContent('1.750,00');
  expect(hucreler[4]).toHaveTextContent('–'); expect(hucreler[5]).toHaveTextContent('–');
  expect(screen.queryByText('TL tutarı girilmeli')).toBeNull();
});

test('para birimi bilinmeyen eski tutar TL kabul edilmez', async () => {
  const eski = { ...ilk, kullanimMiktari: 1750, dovizCinsi: null };
  delete eski.kullanimMiktariTl; delete eski.dovizTutari;
  svc.finansmanlariGetir.mockResolvedValue(liste([eski]));
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir={false} />);
  const satir = within(await screen.findByRole('row', { name: /Deneme Bankası/ }));
  expect(satir.getByText('TL tutarı girilmeli')).toBeInTheDocument();
  expect(satir.queryByText(/1\.750,00/)).toBeNull();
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
  expect(screen.getByRole('alert')).toHaveTextContent('PDF, Excel, ZIP veya RAR dosyası seçin');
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

test('itfa planı arşivleri farklı tarayıcı türleriyle yüklenebilir', async () => {
  svc.finansmanlariGetir.mockResolvedValue(liste());
  svc.finansmanEkle.mockResolvedValue(ilk);
  render(<FinansmanTakip tesvikModel="Tesvik" tesvikId="belge-1" duzenlenebilir />);
  await yeniForm();
  const dosyalar = [new File(['x'], 'plan.RAR'), new File(['x'], 'ek.zip', { type: 'application/x-zip' })];
  fireEvent.change(screen.getByLabelText(/İtfa Planı/), { target: { files: dosyalar } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(svc.finansmanEkle.mock.calls[0][2].getAll('itfaPlani')).toEqual(dosyalar);
});
