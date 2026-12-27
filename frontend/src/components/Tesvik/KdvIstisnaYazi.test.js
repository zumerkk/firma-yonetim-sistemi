import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import KdvIstisnaYazi from './KdvIstisnaYazi';
import api, { uploadPost } from '../../utils/axios';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { useAuth } from '../../contexts/AuthContext';

jest.mock('../../utils/axios', () => ({ __esModule: true, default: { get: jest.fn() }, uploadPost: jest.fn() }));
jest.mock('../../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../utils/evrakDosyasi', () => ({ dosyayiGoster: jest.fn() }));
jest.mock('../common/DosyaOnizlemeDialog', () => ({ dosya, onClose }) => dosya && (
  <div>
    <button onClick={() => dosya.yukle()}>{dosya.ad} aç</button>
    <button onClick={onClose}>Kapat</button>
  </div>
));

const yanit = (ek = {}) => ({ data: { data: { yazilar: [], bilgiler: [], yazabilir: true, bilgiYukleyebilir: false, ...ek } } });
const yazi = {
  _id: 'y1', kategori: 'bildirim', tarih: '2026-12-27',
  dosyalar: [{ _id: 'd1', dosyaAdi: 'yazi.pdf' }, { _id: 'd2', dosyaAdi: 'ek.png', mimeType: 'image/png' }]
};
const bilgi = { kategori: 'gecici_37', dosyaAdi: 'kilavuz.pdf' };
const pdf = new File(['pdf'], 'yazi.pdf', { type: 'application/pdf' });
const png = new File(['png'], 'ek.png', { type: 'image/png' });
const dugme = name => screen.getByRole('button', { name });

beforeEach(() => {
  jest.resetAllMocks();
  useAuth.mockReturnValue({ user: { rol: 'kullanici' } });
  api.get.mockResolvedValue(yanit());
  uploadPost.mockResolvedValue({ data: { success: true } });
});

test('yeni belge için bildirim yazısı tarih ve ekleriyle kaydedilir, tarih ve ek ayrı ayrı açılır', async () => {
  api.get.mockResolvedValueOnce(yanit()).mockResolvedValueOnce(yanit({ yazilar: [yazi] }));
  render(<KdvIstisnaYazi sistem="yeni" tesvikId="tesvik1" />);
  const bildirim = within(await screen.findByRole('region', { name: /Bildirim Yazısı/ }));
  expect(screen.getAllByRole('region')).toHaveLength(4);
  expect(screen.queryByText(/Eski KDV arşivini/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Bilgilendirme PDF’i yükle/)).not.toBeInTheDocument();
  fireEvent.click(bildirim.getByText('Yazı Ekle'));
  expect(dugme('Kaydet')).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Yazı Tarihi/), { target: { value: yazi.tarih } });
  fireEvent.change(screen.getByLabelText('Resmî Yazı ve Ekleri'), { target: { files: [pdf, png] } });
  fireEvent.click(dugme('Kaydet'));
  const tarih = await screen.findByRole('button', { name: '27.12.2026' });
  expect(uploadPost).toHaveBeenCalledTimes(1);
  const [adres, fd] = uploadPost.mock.calls[0];
  expect(adres).toBe('/kdv-istisna/yeni/tesvik1/yazi');
  expect(fd.get('kategori')).toBe('bildirim');
  expect(fd.get('tarih')).toBe(yazi.tarih);
  expect(fd.getAll('dosyalar')).toEqual([pdf, png]);
  fireEvent.click(tarih);
  fireEvent.click(dugme('yazi.pdf aç'));
  expect(api.get).toHaveBeenLastCalledWith('/kdv-istisna/yeni/tesvik1/dosya/d1', expect.objectContaining({ responseType: 'blob' }));
  fireEvent.click(dugme('Kapat'));
  fireEvent.click(dugme('ek.png'));
  fireEvent.click(dugme('ek.png aç'));
  expect(api.get).toHaveBeenLastCalledWith('/kdv-istisna/yeni/tesvik1/dosya/d2', expect.objectContaining({ responseType: 'blob' }));
});

test('bilgilendirme yalnız PDF kabul eder, yönetici PDF’i kaydedip açar ve arşivi indirebilir', async () => {
  useAuth.mockReturnValue({ user: { rol: 'admin' } });
  api.get.mockResolvedValueOnce(yanit({ bilgiYukleyebilir: true })).mockResolvedValueOnce(yanit({ bilgiler: [bilgi], bilgiYukleyebilir: true }));
  render(<KdvIstisnaYazi sistem="eski" tesvikId="tesvik2" />);
  const insaat = within(await screen.findByRole('region', { name: /Geçici 37/ }));
  fireEvent.click(insaat.getByText('Bilgilendirme PDF’i yükle'));
  const girdi = screen.getByLabelText('Bilgilendirme PDF’i seç');
  fireEvent.change(girdi, { target: { files: [png] } });
  expect(screen.getByText('PDF seçin.')).toBeInTheDocument();
  expect(dugme('Kaydet')).toBeDisabled();
  fireEvent.change(girdi, { target: { files: [pdf] } });
  fireEvent.click(dugme('Kaydet'));
  fireEvent.click(await screen.findByText('Bilgilendirme için tıklayınız'));
  const [adres, fd] = uploadPost.mock.calls[0];
  expect(adres).toBe('/kdv-istisna/eski/tesvik2/bilgi');
  expect(fd.get('kategori')).toBe('gecici_37');
  expect(fd.get('dosya')).toEqual(pdf);
  expect(fd.has('tarih')).toBe(false);
  fireEvent.click(dugme('kilavuz.pdf aç'));
  expect(api.get).toHaveBeenLastCalledWith('/kdv-istisna/eski/tesvik2/bilgi/gecici_37', expect.objectContaining({ responseType: 'blob' }));
  fireEvent.click(dugme('Kapat'));
  const zip = { data: new Blob(['zip']) };
  api.get.mockResolvedValueOnce(zip);
  fireEvent.click(dugme(/Eski KDV arşivini/));
  await waitFor(() => expect(dosyayiGoster).toHaveBeenCalledWith(zip, expect.objectContaining({ mimeType: 'application/zip' })));
  expect(api.get).toHaveBeenLastCalledWith('/kdv-muafiyet/arsiv.zip', expect.objectContaining({ responseType: 'blob' }));
});

test.each([true, false])('salt okunur görünüm veya sunucu izni yüklemeyi kapatır (readOnly=%s)', async readOnly => {
  api.get.mockResolvedValue(yanit({ bilgiler: [bilgi], yazilar: [yazi], yazabilir: readOnly, bilgiYukleyebilir: readOnly }));
  render(<KdvIstisnaYazi sistem="eski" tesvikId="1" readOnly={readOnly} />);
  expect(await screen.findByText('27.12.2026')).toBeInTheDocument();
  expect(screen.getByText('Bilgilendirme için tıklayınız')).toBeInTheDocument();
  expect(screen.queryByText('Yazı Ekle')).not.toBeInTheDocument();
  expect(screen.queryByText('PDF’i değiştir')).not.toBeInTheDocument();
});

test('yükleme hatasında seçim korunur, belge değiştiğinde form sıfırlanır', async () => {
  uploadPost.mockRejectedValueOnce({ response: { data: { message: 'Dosya alınamadı' } } });
  const { rerender } = render(<KdvIstisnaYazi sistem="eski" tesvikId="1" />);
  const ekran = within(await screen.findByRole('region', { name: /Vergi Dairesi/ }));
  fireEvent.click(ekran.getByText('Yazı Ekle'));
  const secim = screen.getByLabelText('Ekran Görüntüleri');
  fireEvent.change(secim, { target: { files: Array(7).fill(png) } });
  expect(screen.getByText('En fazla 6 dosya seçin.')).toBeInTheDocument();
  fireEvent.change(secim, { target: { files: [png] } });
  fireEvent.change(screen.getByLabelText(/Yazı Tarihi/), { target: { value: yazi.tarih } });
  fireEvent.click(dugme('Kaydet'));
  expect(await screen.findByText('Dosya alınamadı')).toBeInTheDocument();
  expect(screen.getByText('ek.png')).toBeInTheDocument();
  expect(dugme('Kaydet')).toBeEnabled();
  rerender(<KdvIstisnaYazi sistem="eski" tesvikId="2" />);
  expect(await screen.findByText(/Vergi Dairesi/)).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(api.get).toHaveBeenLastCalledWith('/kdv-istisna/eski/2', expect.anything());
});
