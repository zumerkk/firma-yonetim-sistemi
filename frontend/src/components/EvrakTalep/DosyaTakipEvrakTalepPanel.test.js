import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Panel from './DosyaTakipEvrakTalepPanel';
import svc from '../../services/evrakTalepService';
import { useAuth } from '../../contexts/AuthContext';

jest.mock('../../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../services/evrakTalepService', () => ({ dosya: jest.fn(), metinler: jest.fn(), listeler: jest.fn(), talepOlustur: jest.fn(), talepKaydet: jest.fn(), talepYayinla: jest.fn(), talepSil: jest.fn(), ekYukle: jest.fn(), ekKaydet: jest.fn(), ekSil: jest.fn(), link: jest.fn(), linkKapat: jest.fn() }));
jest.mock('../common/ZenginMetinEditoru', () => ({ value, onChange, etiket, disabled }) => <textarea aria-label={etiket} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />);

const talep = { _id: 'talep1', talepNo: 1, talepTarihi: '2026-12-05T12:00:00Z', islemTuru: 'grup1', metin: '<p>İlk metin</p>', yayinda: false,
  istenenEvraklar: [{ _id: 'e1', ad: 'Vergi Levhası', zorunlu: true }], ekler: [], erisim: { sayac: 2, sonIp: '192.0.2.4', ilkTarih: '2026-12-05T12:00:00Z', sonTarih: '2026-12-05T13:00:00Z' } };
const dosya = { dosyaTakip: { _id: 'dosya1', firmaAdi: 'Firma A' }, link: { url: 'https://gmplansis.com/evrak-talep/key', aktif: true }, talepler: [] };
beforeEach(() => {
  jest.clearAllMocks(); useAuth.mockReturnValue({ user: { rol: 'kullanici' } });
  svc.dosya.mockResolvedValue(dosya); svc.metinler.mockResolvedValue([{ _id: 'm1', ad: 'Matbu', metin: '<p>Seçilen metin</p>' }]);
  svc.listeler.mockResolvedValue([{ _id: 'grup1', ad: 'Yeni Belge', istenenEvraklar: [{ _id: 'ornek-id', ad: 'Vergi Levhası', zorunlu: true }] }]);
});
const sec = (label, ad) => { fireEvent.mouseDown(screen.getByRole('combobox', { name: label })); fireEvent.click(screen.getByRole('option', { name: ad })); };
const yeniAc = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Yeni Evrak Talebi' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Evrak Talebi' })); await screen.findByRole('dialog');
};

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
});

test('yayınlama başarısız olduğunda oluşturulan taslak kimliği korunur, tekrar ikinci talep oluşturmaz', async () => {
  svc.talepOlustur.mockResolvedValue(talep); svc.talepYayinla.mockRejectedValueOnce({ response: { data: { message: 'Yayınlanamadı.' } } }).mockResolvedValue({ ...talep, yayinda: true });
  svc.talepKaydet.mockResolvedValue(talep);
  render(<Panel dosyaTakipId="dosya1" />); await yeniAc(); sec('Metin Seçimi', 'Matbu'); sec('Evrak Listesi Seçimi', 'Yeni Belge');
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await within(screen.getByRole('dialog')).findByText('Yayınlanamadı.');
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve Müşteriye Paylaş' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(svc.talepOlustur).toHaveBeenCalledTimes(1); expect(svc.talepKaydet).toHaveBeenCalledWith('talep1', expect.anything());
});
