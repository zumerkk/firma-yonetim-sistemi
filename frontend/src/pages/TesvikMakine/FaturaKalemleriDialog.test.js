import React, { act } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import FaturaKalemleriDialog from './FaturaKalemleriDialog';
import api, { uploadPost, uploadPatch } from '../../utils/axios';

jest.mock('../../utils/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
  uploadPost: jest.fn(), uploadPatch: jest.fn()
}));

const makine = { listType: 'local', rowId: 'makine-1', machineName: 'Pres', siraNo: 1 };
const props = { open: true, tesvikModel: 'Tesvik', tesvikId: 'belge-1', makine, onClose: () => {} };
const ekler = [
  { _id: 'pdf-1', tur: 'fatura_pdf', dosyaAdi: 'fatura.pdf' },
  { _id: 'pdf-2', tur: 'fatura_pdf', dosyaAdi: 'ikinci.pdf' },
  { _id: 'xml-1', tur: 'fatura_xml', dosyaAdi: 'e-fatura' },
  { _id: 'yevmiye-1', tur: 'yevmiye_pdf', dosyaAdi: 'yevmiye.pdf' },
  { _id: 'bilinmeyen', tur: 'bilinmeyen', dosyaAdi: 'gosterme.html' }
];
const ithalEkler = [
  { _id: 'beyanname', tur: 'beyanname_pdf', dosyaAdi: 'beyanname.pdf' },
  { _id: 'yurtdisi', tur: 'yurtdisi_fatura_pdf', dosyaAdi: 'fatura.pdf' },
  { _id: 'yevmiye', tur: 'yevmiye_pdf', dosyaAdi: 'yevmiye.pdf' }
];
const surec = { _id: 'surec-1', faturalar: [
  { _id: 'kalem-1', no: 'F-1', kaynak: 'firma', evraklar: ekler },
  { _id: 'kalem-2', no: 'F-2', evraklar: [{ _id: 'xml-2', tur: 'fatura_xml', dosyaAdi: 'baska.xml' }] },
  { _id: 'kalem-3', no: 'F-3', tutar: 25 }
] };
const pdf = () => new Blob(['%PDF-test'], { type: 'application/pdf' });
const kur = (extra) => render(<FaturaKalemleriDialog {...props} {...extra} />);
const evraklariAc = async () => fireEvent.click(await screen.findByRole('button', { name: 'F-1 evrakları' }));

const eskiOlustur = URL.createObjectURL;
const eskiKaldir = URL.revokeObjectURL;
let pencere;
let indirilen;

beforeEach(() => {
  jest.clearAllMocks();
  api.post.mockResolvedValue({ data: { data: surec } });
  pencere = { closed: false, opener: window, document: { body: {} }, location: { replace: jest.fn() }, close: jest.fn() };
  jest.spyOn(window, 'open').mockReturnValue(pencere);
  URL.createObjectURL = jest.fn(() => 'blob:evrak');
  URL.revokeObjectURL = jest.fn();
  indirilen = [];
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { indirilen.push(this.download); });
});

afterEach(() => {
  jest.restoreAllMocks();
  URL.createObjectURL = eskiOlustur;
  URL.revokeObjectURL = eskiKaldir;
});

test('salt okunur yerli fatura kaleminin birden çok evrakı türüne göre görünür', async () => {
  api.get.mockResolvedValueOnce({ data: { data: { process: surec } } });
  kur({ duzenlenebilir: false, makine: { ...makine, process: { _id: surec._id } } });
  fireEvent.click(await screen.findByRole('cell', { name: 'F-1' }));
  const liste = within(screen.getByRole('region', { name: 'F-1 evrak listesi' }));
  expect(liste.getByText('Fatura PDF')).toBeInTheDocument();
  expect(liste.getByText('Fatura XML')).toBeInTheDocument();
  expect(liste.getByText('Yevmiye Kayıt PDF')).toBeInTheDocument();
  expect(liste.getByRole('button', { name: 'fatura.pdf aç' })).toBeInTheDocument();
  expect(liste.getByRole('button', { name: 'ikinci.pdf aç' })).toBeInTheDocument();
  expect(liste.getByRole('button', { name: 'e-fatura.xml indir' })).toBeInTheDocument();
  expect(liste.getByRole('button', { name: 'yevmiye.pdf aç' })).toBeInTheDocument();
  expect(liste.queryByText('gosterme.html')).not.toBeInTheDocument();
  expect(liste.queryByLabelText('Fatura PDF')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'F-3 evrakları' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'F-2 evrakları' }));
  expect(screen.queryByRole('region', { name: 'F-1 evrak listesi' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'baska.xml indir' })).toBeInTheDocument();
});

test.each([['local', 'Fatura No', 'Fatura PDF'], ['import', 'Beyanname No', 'Beyanname PDF']])(
  '%s kalemi danışman tarafından evraksız kaydedilebilir', async (listType, etiket, dosyaEtiketi) => {
    kur({ makine: { ...makine, listType } });
    await screen.findByRole('button', { name: 'F-3 evrakları' });
    expect(screen.getByLabelText(dosyaEtiketi)).not.toBeRequired();
    if (listType === 'import') {
      expect(screen.getByLabelText('Kalem İçeriği')).toHaveAccessibleDescription(/Eşya Tanımı.*Ticari Tanımı/);
      expect(screen.getByLabelText(/Kalem Tutarı – Mal Bedeli/)).toHaveAccessibleDescription(/ilgili kalemin mal bedeli/);
    } else {
      expect(screen.queryByText(/Beyannamedeki ilgili kalemin/)).not.toBeInTheDocument();
    }
    expect(screen.queryByText('Zorunlu Evraklar')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(etiket), { target: { value: 'EVRAKSIZ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await screen.findByText('Kalem kaydedildi');
    expect(api.post).toHaveBeenLastCalledWith('/tesvik-makine/process/surec-1/fatura-kalemleri',
      expect.objectContaining({ no: 'EVRAKSIZ', istekId: expect.any(String) }));
    expect(uploadPost).not.toHaveBeenCalled();
  }
);

test('yerli kalem için seçilen çoklu dosyalar tek istekte gider', async () => {
  const yeni = { _id: 'yeni', no: 'F-YENI', kaynak: 'personel', yevmiyeNo: '000041', yevmiyeTarihi: '2026-11-12' };
  const dosyaGruplari = [
    ['Fatura PDF', 'faturaPdf', 'fatura_pdf', ['fatura-1.pdf', 'fatura-2.pdf']],
    ['Fatura XML', 'faturaXml', 'fatura_xml', ['fatura-1.xml', 'fatura-2.xml']],
    ['Yevmiye Kayıt PDF', 'yevmiyePdf', 'yevmiye_pdf', ['yevmiye-1.pdf', 'yevmiye-2.pdf']]
  ];
  const evraklar = dosyaGruplari.flatMap(([, , tur, adlar]) => adlar.map((ad) => ({ _id: ad, tur, dosyaAdi: ad })));
  uploadPost.mockResolvedValueOnce({ data: { data: { yeniKalemId: yeni._id, faturalar: [...surec.faturalar, { ...yeni, evraklar }] } } });
  kur();
  await screen.findByRole('button', { name: 'F-3 evrakları' });
  fireEvent.change(screen.getByRole('textbox', { name: 'Fatura No' }), { target: { value: yeni.no } });
  fireEvent.change(screen.getByLabelText('Yevmiye No'), { target: { value: yeni.yevmiyeNo } });
  fireEvent.change(screen.getByLabelText('Yevmiye Tarihi'), { target: { value: yeni.yevmiyeTarihi } });
  dosyaGruplari.forEach(([etiket, , , adlar]) => {
    const input = screen.getByLabelText(etiket);
    expect(input).toHaveAttribute('multiple');
    fireEvent.change(input, { target: { files: adlar.map((ad) => new File(['sentetik'], ad)) } });
  });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  const panel = within(await screen.findByRole('region', { name: 'F-YENI evrak listesi' }));
  const [url, form] = uploadPost.mock.calls[0];
  expect(url).toBe('/tesvik-makine/process/surec-1/fatura-kalemleri');
  expect(JSON.parse(form.get('veri'))).toMatchObject({ no: 'F-YENI', yevmiyeNo: '000041', yevmiyeTarihi: '2026-11-12', istekId: expect.any(String) });
  dosyaGruplari.forEach(([, alan, , adlar]) => expect(form.getAll(alan).map((dosya) => dosya.name)).toEqual(adlar));
  expect(uploadPost).toHaveBeenCalledTimes(1);
  expect(panel.getByRole('button', { name: 'fatura-2.xml indir' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'F-YENI evrakları' })).toHaveTextContent('Evraklar (6)');
});

test('personel kayıtlı yevmiye numarası ve tarihini düzenleyip temizleyebilir', async () => {
  const ilk = { _id: 'eski', no: 'B-ESKI', tutar: 75, tutarParaBirimi: 'TRY',
    yevmiyeNo: '000012', yevmiyeTarihi: '2026-11-12T00:00:00.000Z', evraklar: ithalEkler };
  const guncel = { ...ilk, yevmiyeNo: '000013-A', yevmiyeTarihi: '2026-11-13T00:00:00.000Z' };
  api.post.mockResolvedValueOnce({ data: { data: { _id: 'surec-1', faturalar: [ilk] } } });
  api.patch
    .mockResolvedValueOnce({ data: { data: { faturalar: [guncel] } } })
    .mockResolvedValueOnce({ data: { data: { faturalar: [{ ...ilk, yevmiyeNo: '', yevmiyeTarihi: null }] } } });
  kur({ makine: { ...makine, listType: 'import' } });

  const duzenle = await screen.findByRole('button', { name: 'B-ESKI düzelt' });
  fireEvent.click(duzenle);
  const no = screen.getByLabelText('Yevmiye No');
  const tarih = screen.getByLabelText('Yevmiye Tarihi');
  expect(no).toHaveValue('000012');
  expect(tarih).toHaveValue('2026-11-12');
  fireEvent.change(no, { target: { value: '000013-A' } });
  fireEvent.change(tarih, { target: { value: '2026-11-13' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByRole('cell', { name: '000013-A' })).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: '13.11.2026' })).toBeInTheDocument();
  expect(api.patch).toHaveBeenNthCalledWith(1, '/tesvik-makine/process/surec-1/fatura-kalemleri/eski',
    expect.objectContaining({ yevmiyeNo: '000013-A', yevmiyeTarihi: '2026-11-13' }));

  fireEvent.click(duzenle);
  fireEvent.change(no, { target: { value: '' } });
  fireEvent.change(tarih, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByRole('cell', { name: '000013-A' })).not.toBeInTheDocument());
  expect(screen.queryByRole('cell', { name: '13.11.2026' })).not.toBeInTheDocument();
  expect(api.patch).toHaveBeenNthCalledWith(2, '/tesvik-makine/process/surec-1/fatura-kalemleri/eski',
    expect.objectContaining({ yevmiyeNo: '', yevmiyeTarihi: null }));
});

test('evrak yükleme yanıtıyla gelen eşzamanlı yevmiye değişikliği düzenleme penceresinden silinmez', async () => {
  const guncel = {
    ...surec.faturalar[2], yevmiyeNo: '000014', yevmiyeTarihi: '2026-11-14T00:00:00.000Z',
    evraklar: [...ekler, { _id: 'pdf-yeni', tur: 'fatura_pdf', dosyaAdi: 'yeni.pdf' }]
  };
  const faturalar = [...surec.faturalar.slice(0, 2), guncel];
  uploadPost.mockResolvedValueOnce({ data: { data: { faturalar } } });
  api.patch.mockResolvedValueOnce({ data: { data: { faturalar } } });
  kur();

  fireEvent.click(await screen.findByRole('button', { name: 'F-3 düzelt' }));
  fireEvent.click(screen.getByRole('button', { name: 'F-3 evrakları' }));
  const panel = within(screen.getByRole('region', { name: 'F-3 evrak listesi' }));
  fireEvent.change(panel.getByLabelText('Fatura PDF'), { target: { files: [new File(['%PDF-1.4'], 'yeni.pdf')] } });
  fireEvent.click(panel.getByRole('button', { name: 'Dosyaları Yükle' }));
  expect(await screen.findByRole('cell', { name: '000014' })).toBeInTheDocument();
  expect(screen.getByLabelText('Yevmiye No')).toHaveValue('');
  expect(screen.getByLabelText('Yevmiye Tarihi')).toHaveValue('');

  fireEvent.change(screen.getByLabelText('Kalem İçeriği'), { target: { value: 'Yeni açıklama' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await screen.findByText('Kalem güncellendi');
  expect(api.patch.mock.calls[0][1]).toMatchObject({ icerik: 'Yeni açıklama' });
  expect(api.patch.mock.calls[0][1]).not.toHaveProperty('yevmiyeNo');
  expect(api.patch.mock.calls[0][1]).not.toHaveProperty('yevmiyeTarihi');
});

test('PDF yalnız kimlikli blob isteği sonrası bağımsız sekmeye açılır, XML dosya olarak iner', async () => {
  let tamamla;
  api.get.mockImplementationOnce(() => new Promise((resolve) => { tamamla = resolve; }));
  api.get.mockResolvedValueOnce({ data: new Blob(['<Invoice/>'], { type: 'application/xml' }) });
  kur();
  await evraklariAc();
  const pdfDugme = screen.getByRole('button', { name: 'fatura.pdf aç' });
  fireEvent.click(pdfDugme);
  expect(window.open).toHaveBeenCalledWith('', '_blank');
  expect(pencere.opener).toBeNull();
  expect(pdfDugme).toBeDisabled();
  expect(api.get).toHaveBeenCalledWith('/tesvik-makine/process/surec-1/fatura-kalemleri/kalem-1/evrak/pdf-1',
    expect.objectContaining({ responseType: 'blob', timeout: 120000 }));
  expect(pencere.location.replace).not.toHaveBeenCalled();
  await act(async () => { tamamla({ data: pdf() }); });
  expect(pencere.location.replace).toHaveBeenCalledWith('blob:evrak');
  expect(URL.createObjectURL.mock.calls[0][0].type).toBe('application/pdf');

  fireEvent.click(screen.getByRole('button', { name: 'e-fatura.xml indir' }));
  await waitFor(() => expect(indirilen).toEqual(['e-fatura.xml']));
  expect(window.open).toHaveBeenCalledTimes(1);
  expect(URL.createObjectURL.mock.calls[1][0].type).toBe('application/octet-stream');
});

test('sekme engellenirse PDF aynı adla indirilir', async () => {
  window.open.mockReturnValueOnce(null);
  api.get.mockResolvedValueOnce({ data: pdf() });
  kur();
  await evraklariAc();
  fireEvent.click(screen.getByRole('button', { name: 'yevmiye.pdf aç' }));
  await waitFor(() => expect(indirilen).toEqual(['yevmiye.pdf']));
});

test('evrak hatası seçili kalemde görünür ve başarısız PDF sekmesi kapanır', async () => {
  api.get.mockRejectedValueOnce({ response: { data: { message: 'Bu evrak artık mevcut değil.' } } });
  kur();
  await evraklariAc();
  fireEvent.click(screen.getByRole('button', { name: 'ikinci.pdf aç' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Bu evrak artık mevcut değil.');
  expect(pencere.close).toHaveBeenCalled();
  expect(pencere.location.replace).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'ikinci.pdf aç' })).toBeEnabled();
});

test('pencere kapandığında bekleyen evrak iptal olur ve geç yanıt açılmaz', async () => {
  let tamamla;
  api.get.mockImplementationOnce(() => new Promise((resolve) => { tamamla = resolve; }));
  const { rerender } = kur();
  await evraklariAc();
  fireEvent.click(screen.getByRole('button', { name: 'fatura.pdf aç' }));
  const { signal } = api.get.mock.calls[0][1];
  rerender(<FaturaKalemleriDialog {...props} open={false} />);
  expect(signal.aborted).toBe(true);
  expect(pencere.close).toHaveBeenCalled();
  await act(async () => { tamamla({ data: pdf() }); });
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test('ithal TL kalemi üç evrak türüyle birlikte tek istekte kaydedilir', async () => {
  const eski = { _id: 'eski', no: 'B-ESKI', tutar: 75, tutarParaBirimi: 'EUR', kaynak: 'personel' , evraklar: ithalEkler };
  const yeni = { _id: 'yeni', no: 'B-YENI', tutar: 1250.25, tutarParaBirimi: 'TRY', kaynak: 'personel', evraklar: ithalEkler };
  api.post.mockResolvedValueOnce({ data: { data: { _id: 'surec-1', currency: 'EUR', faturalar: [eski] } } });
  uploadPost.mockResolvedValueOnce({ data: { data: { yeniKalemId: yeni._id, faturalar: [eski, yeni], faturaTutarToplamlari: { EUR: 75, TRY: 1250.25 } } } });
  kur({ makine: { ...makine, listType: 'import', currency: 'EUR', totalPrice: 1800, unit: '142', quantity: 4 } });
  await screen.findByRole('columnheader', { name: 'Beyanname No' });
  expect(screen.getByText('4 ADET')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Beyanname No' }), { target: { value: 'B-YENI' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Kalem Tutarı – Mal Bedeli TL' }), { target: { value: '1.250,25' } });
  for (const etiket of ['Beyanname PDF', 'Yurt Dışı Fatura PDF', 'Yevmiye Kaydı PDF']) {
    fireEvent.change(screen.getByLabelText(etiket), { target: { files: [new File(['sentetik'], `${etiket}.pdf`)] } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  const evrak = within(await screen.findByRole('region', { name: 'B-YENI evrak listesi' }));
  expect(evrak.getByRole('button', { name: 'beyanname.pdf aç' })).toBeInTheDocument();
  const [url, form] = uploadPost.mock.calls[0];
  expect(url).toBe('/tesvik-makine/process/surec-1/fatura-kalemleri');
  expect(JSON.parse(form.get('veri'))).toMatchObject({ no: 'B-YENI', tutar: 1250.25, tutarParaBirimi: 'TRY' });
  for (const alan of ['beyannamePdf', 'yurtdisiFaturaPdf', 'yevmiyePdf']) expect(form.getAll(alan)).toHaveLength(1);
});

test('salt okunur personel beyanname ekini açabilir ve yükleme alanını görmez', async () => {
  const ithal = { _id: 'surec-1', faturalar: [{
    _id: 'b1', no: 'B-1', evraklar: [{ _id: 'evrak-1', tur: 'beyanname_pdf', dosyaAdi: 'beyanname.pdf' }]
  }] };
  api.get.mockResolvedValueOnce({ data: { data: { process: ithal } } }).mockResolvedValueOnce({ data: pdf() });
  kur({ duzenlenebilir: false, makine: { ...makine, listType: 'import', process: { _id: 'surec-1' } } });
  fireEvent.click(await screen.findByRole('button', { name: 'B-1 evrakları' }));
  fireEvent.click(screen.getByRole('button', { name: 'beyanname.pdf aç' }));
  await waitFor(() => expect(pencere.location.replace).toHaveBeenCalledWith('blob:evrak'));
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Kaydet' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Beyanname PDF')).not.toBeInTheDocument();
});

test('eski dövizli beyannamenin TL karşılığı düzenlenirken özgün tutar ayrı kalır', async () => {
  const eski = { _id: 'eski', no: 'B-ESKI', tutar: 75, tutarParaBirimi: 'EUR', kaynak: 'personel' , evraklar: ithalEkler };
  const guncel = { ...eski, malBedeliTl: 2450.75 };
  api.post.mockResolvedValueOnce({ data: { data: { _id: 'surec-1', currency: 'EUR', faturalar: [eski] } } });
  api.patch
    .mockResolvedValueOnce({ data: { data: { faturalar: [guncel], faturaTutarToplamlari: { EUR: 75, TRY: 2450.75 } } } })
    .mockResolvedValueOnce({ data: { data: { faturalar: [eski], faturaTutarToplamlari: { EUR: 75 } } } });
  kur({ makine: { ...makine, listType: 'import', currency: 'EUR' } });
  fireEvent.click(await screen.findByRole('button', { name: 'B-ESKI düzelt' }));
  expect(screen.getByRole('textbox', { name: 'Kalem Tutarı – Mal Bedeli (EUR)' })).toHaveValue('75,00');
  const malBedeli = screen.getByRole('textbox', { name: 'Mal Bedeli TL' });
  fireEvent.change(malBedeli, { target: { value: '0' } });
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  fireEvent.change(malBedeli, { target: { value: '2.450,75' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));

  await screen.findByText('Kalem güncellendi');
  expect(api.patch).toHaveBeenCalledWith('/tesvik-makine/process/surec-1/fatura-kalemleri/eski', expect.objectContaining({
    tutar: 75, malBedeliTl: 2450.75
  }));
  expect(api.patch.mock.calls[0][1]).not.toHaveProperty('yevmiyeNo');
  expect(api.patch.mock.calls[0][1]).not.toHaveProperty('yevmiyeTarihi');
  const satir = within(screen.getByRole('row', { name: /B-ESKI/ }));
  expect(satir.getByText('€75,00')).toBeInTheDocument();
  expect(satir.getByText('Mal Bedeli TL ₺2.450,75')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'B-ESKI düzelt' }));
  const kayitliTutar = screen.getByRole('textbox', { name: 'Mal Bedeli TL' });
  expect(kayitliTutar).toHaveValue('2.450,75');
  fireEvent.change(kayitliTutar, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(screen.queryByText('Mal Bedeli TL ₺2.450,75')).not.toBeInTheDocument());
  expect(api.patch.mock.calls[1][1]).toMatchObject({ tutar: 75, malBedeliTl: null });
});


test('eksik eski kalem dosyasıyla düzenlenir, yükleme hatasında bilgiler ve dosya seçimi korunur', async () => {
  const eski = { _id: 'eski', no: 'F-ESKI', tutar: 50, evraklar: ekler.filter((ek) => ek.tur !== 'yevmiye_pdf') };
  api.post.mockResolvedValueOnce({ data: { data: { _id: 'surec-1', faturalar: [eski] } } });
  uploadPatch.mockRejectedValueOnce({ response: { data: { message: 'Depolama hatası' } } })
    .mockResolvedValueOnce({ data: { data: { faturalar: [{ ...eski, icerik: 'Korunacak açıklama', evraklar: ekler }] } } });
  kur();
  fireEvent.click(await screen.findByRole('button', { name: 'F-ESKI düzelt' }));
  fireEvent.change(screen.getByLabelText('Kalem İçeriği'), { target: { value: 'Korunacak açıklama' } });
  expect(screen.getByLabelText('Yevmiye Kayıt PDF')).not.toBeRequired();
  fireEvent.change(screen.getByLabelText('Yevmiye Kayıt PDF'), { target: { files: [new File(['PDF'], 'tamamla.pdf')] } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByText('Depolama hatası')).toBeInTheDocument();
  expect(screen.getByLabelText('Kalem İçeriği')).toHaveValue('Korunacak açıklama');
  expect(screen.getByText('tamamla.pdf')).toBeInTheDocument();
  const ilk = uploadPatch.mock.calls[0][1];
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await screen.findByText('Kalem güncellendi');
  const tekrar = uploadPatch.mock.calls[1][1];
  expect(JSON.parse(tekrar.get('veri')).istekId).toBe(JSON.parse(ilk.get('veri')).istekId);
  expect(tekrar.getAll('yevmiyePdf')).toHaveLength(1);
  expect(tekrar.getAll('faturaXml')).toHaveLength(0);
});

test('personel finansal kiralama onayıyla XML olmadan yerli kalem kaydeder ve düzenlemede seçim korunur', async () => {
  const kiralama = { _id: 'kiralama', no: 'FK-1', tutar: 100, finansalKiralamaMi: true, evraklar: ekler.filter(({ tur }) => tur !== 'fatura_xml' && tur !== 'bilinmeyen') };
  uploadPost.mockResolvedValueOnce({ data: { data: { faturalar: [kiralama] } } });
  kur();
  await screen.findByRole('cell', { name: 'F-1' });
  fireEvent.change(screen.getByLabelText('Fatura No'), { target: { value: 'FK-1' } });
  for (const etiket of ['Fatura PDF', 'Yevmiye Kayıt PDF']) fireEvent.change(screen.getByLabelText(etiket), { target: { files: [new File(['PDF'], 'ek.pdf')] } });
  expect(screen.getByLabelText('Fatura XML')).not.toBeRequired();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Finansal Kiralama İse' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await screen.findByRole('cell', { name: 'FK-1' });
  const [, govde] = uploadPost.mock.calls[0];
  expect(JSON.parse(govde.get('veri'))).toMatchObject({ finansalKiralamaMi: true });
  expect(govde.getAll('faturaXml')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'FK-1 düzelt' }));
  const onay = screen.getByRole('checkbox', { name: 'Finansal Kiralama İse' });
  expect(onay).toBeChecked();
  fireEvent.click(onay);
  api.patch.mockResolvedValueOnce({ data: { data: { faturalar: [{ ...kiralama, finansalKiralamaMi: false }] } } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await screen.findByText('Kalem güncellendi');
  expect(api.patch).toHaveBeenCalledWith('/tesvik-makine/process/surec-1/fatura-kalemleri/kiralama',
    expect.objectContaining({ finansalKiralamaMi: false }));
});

test.each([['ek.RAR', 'application/vnd.rar'], ['fatura.zip', 'application/zip']])('arşiv PDF sekmesi açmadan özgün uzantısıyla indirilir (%s)', async (ad, mimeType) => {
  const arsiv = { _id: 'a1', tur: 'arsiv', dosyaAdi: ad, mimeType };
  api.post.mockResolvedValueOnce({ data: { data: { ...surec, faturalar: [{ ...surec.faturalar[0], evraklar: [arsiv] }] } } });
  api.get.mockResolvedValueOnce({ data: new Blob(['arsiv'], { type: mimeType }) });
  kur();
  await evraklariAc();
  fireEvent.click(screen.getByRole('button', { name: ad + ' indir' }));
  await waitFor(() => expect(indirilen).toEqual([ad]));
  expect(window.open).not.toHaveBeenCalled();
});
