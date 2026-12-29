import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import KdvIstisnaYazi from './KdvIstisnaYazi';
import api, { uploadPost } from '../../utils/axios';
import { dosyayiGoster } from '../../utils/evrakDosyasi';
import { useAuth } from '../../contexts/AuthContext';

jest.mock('../../utils/axios', () => ({ __esModule: true, default: { get: jest.fn(), delete: jest.fn() }, uploadPost: jest.fn() }));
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
  expect(screen.queryByText('Sil')).not.toBeInTheDocument();
  expect(screen.queryByText('PDF’i değiştir')).not.toBeInTheDocument();
});

test.each([
  [{ sistem: 'eski', tesvikId: 't1' }, '/kdv-istisna/eski/t1'],
  [{ musteriToken: 'baglanti' }, '/musteri-belge/baglanti/kdv-istisna']
])('silme onayında tarih ve tüm dosyalar gösterilir, yalnız onaylanan yazı kaldırılır (%s)', async (props, adres) => {
  api.get.mockResolvedValueOnce(yanit({ yazilar: [yazi] }));
  api.delete.mockResolvedValue({ data: { success: true } });
  render(<KdvIstisnaYazi {...props} />);
  const sil = await screen.findByRole('button', { name: '27.12.2026 tarihli yazıyı sil' });
  fireEvent.click(sil);
  const onay = within(screen.getByRole('dialog'));
  expect(onay.getByText(/27.12.2026.*Bildirim Yazısı/)).toBeInTheDocument();
  expect(onay.getByText('yazi.pdf')).toBeInTheDocument();
  expect(onay.getByText('ek.png')).toBeInTheDocument();
  fireEvent.click(onay.getByText('Vazgeç'));
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(sil);
  fireEvent.click(dugme('Yazıyı sil'));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect(api.delete).toHaveBeenCalledTimes(1);
  expect(api.delete).toHaveBeenCalledWith(`${adres}/yazi/y1`);
  expect(screen.queryByText('27.12.2026')).not.toBeInTheDocument();
});

test('müşteri yönetici oturumu olsa da yalnız kendi bağlantısından yükler, bilgi PDF’ini ve ekleri açar', async () => {
  useAuth.mockReturnValue({ user: { rol: 'admin' } });
  api.get.mockResolvedValue(yanit({ yazilar: [yazi], bilgiler: [bilgi], bilgiYukleyebilir: true }));
  const { rerender } = render(<KdvIstisnaYazi musteriToken="t1" />);
  const adres = '/musteri-belge/t1/kdv-istisna';
  const bildirim = within(await screen.findByRole('region', { name: /Bildirim Yazısı/ }));
  expect(useAuth).not.toHaveBeenCalled();
  expect(screen.queryByText(/PDF’i değiştir|Bilgilendirme PDF’i yükle|Eski KDV arşivini/)).not.toBeInTheDocument();
  fireEvent.click(dugme('Bilgilendirme için tıklayınız'));
  fireEvent.click(dugme('kilavuz.pdf aç'));
  expect(api.get).toHaveBeenLastCalledWith(`${adres}/bilgi/gecici_37`, expect.objectContaining({ responseType: 'blob' }));
  fireEvent.click(dugme('Kapat'));
  fireEvent.click(dugme('ek.png'));
  fireEvent.click(dugme('ek.png aç'));
  expect(api.get).toHaveBeenLastCalledWith(`${adres}/dosya/d2`, expect.objectContaining({ responseType: 'blob' }));
  fireEvent.click(dugme('Kapat'));
  fireEvent.click(bildirim.getByText('Yazı Ekle'));
  fireEvent.change(screen.getByLabelText(/Yazı Tarihi/), { target: { value: yazi.tarih } });
  fireEvent.change(screen.getByLabelText('Resmî Yazı ve Ekleri'), { target: { files: [pdf] } });
  fireEvent.click(dugme('Kaydet'));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(uploadPost).toHaveBeenCalledWith(`${adres}/yazi`, expect.any(FormData), expect.anything());
  fireEvent.click(await screen.findByText('Sil'));
  api.delete.mockRejectedValueOnce({ response: { data: { message: 'Bağlantı geçersiz.' } } });
  fireEvent.click(dugme('Yazıyı sil'));
  expect(await screen.findByText('Bağlantı geçersiz.')).toBeInTheDocument();
  api.get.mockResolvedValueOnce(yanit());
  rerender(<KdvIstisnaYazi musteriToken="t2" />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByText('27.12.2026')).not.toBeInTheDocument();
  expect(await screen.findByText(/Vergi Dairesi/)).toBeInTheDocument();
  expect(api.get).toHaveBeenLastCalledWith('/musteri-belge/t2/kdv-istisna', expect.anything());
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

test('müşteri tarihli yazıya ZIP ve RAR ekleyebilir', async () => {
  render(<KdvIstisnaYazi musteriToken="firma" />);
  const bolum = within(await screen.findByRole('region', { name: /Bildirim Yazısı/ }));
  fireEvent.click(bolum.getByText('Yazı Ekle'));
  const arsivler = [new File(['bir'], 'Belge.zip'), new File(['iki'], 'Ekler.RAR')];
  fireEvent.change(screen.getByLabelText(/Yazı Tarihi/), { target: { value: yazi.tarih } });
  fireEvent.change(screen.getByLabelText('Resmî Yazı ve Ekleri'), { target: { files: arsivler } });
  fireEvent.click(dugme('Kaydet'));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(uploadPost.mock.calls[0][1].getAll('dosyalar')).toEqual(arsivler);
});
