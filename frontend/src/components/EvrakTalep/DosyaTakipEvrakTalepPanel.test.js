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
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn().mockResolvedValue() } });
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
  expect(screen.queryByRole('button', { name: 'Müşteriye Paylaş', exact: true })).not.toBeInTheDocument();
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
