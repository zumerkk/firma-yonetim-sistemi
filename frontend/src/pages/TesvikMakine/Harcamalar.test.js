import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Harcamalar from './Harcamalar';
import svc from '../../services/tesvikMakineService';

jest.mock('../../services/tesvikMakineService', () => ({
  harcamalariGetir: jest.fn(), harcamaEkle: jest.fn(), harcamaGuncelle: jest.fn(),
  harcamaSil: jest.fn(), harcamaEvrakiYukle: jest.fn(), harcamaEvrakiIndir: jest.fn(),
  musteriHarcamalariniGetir: jest.fn(), musteriHarcamaEkle: jest.fn(), musteriHarcamaGuncelle: jest.fn(), musteriHarcamaSil: jest.fn()
}));

const kategoriler = { diger: { altKategoriler: [
  { id: 'montaj', etiket: 'Montaj Giderleri' }, { id: 'kurFarki', etiket: 'Kur Farkı Giderleri' }
] } };
const temel = { kategori: 'diger', altKategori: 'montaj', tarih: '2026-11-13T00:00:00.000Z', no: 'F-001', tutar: 1250.75, adet: 2 };
const ekler = [
  { _id: 'pdf', tur: 'fatura_pdf', dosyaAdi: 'kayitli.pdf' },
  { _id: 'xml', tur: 'fatura_xml', dosyaAdi: 'kayitli.xml' },
  { _id: 'yevmiye', tur: 'yevmiye_pdf', dosyaAdi: 'yevmiye.pdf' }
];
const ilk = { ...temel, _id: '1', evraklar: ekler };
const dosyalariSec = () => {
  for (const [etiket, uzanti] of [['Fatura PDF', 'pdf'], ['Fatura XML', 'xml'], ['Yevmiye Kayıt PDF', 'pdf']]) {
    const girdi = screen.getByLabelText(etiket);
    expect(girdi).toHaveAttribute('multiple');
    fireEvent.change(girdi, { target: { files: [1, 2].map((n) => new File(['sentetik'], `yeni-${n}.${uzanti}`)) } });
  }
};
const harcamalariAc = (duzenlenebilir = true) => render(<Harcamalar tesvikModel="Tesvik" tesvikId="belge-1" kategori="diger"
  baslik="Diğer Harcamalar" duzenlenebilir={duzenlenebilir} />);
const turSec = (ad) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Harcama Türü/ }));
  fireEvent.click(screen.getByRole('option', { name: ad }));
};

beforeEach(() => { jest.resetAllMocks(); localStorage.clear(); });

test.each([
  ['diger', 'Diğer Harcamalar'],
  ['bina', 'Bina İnşaat Harcamaları'],
  ['arazi', 'Arazi-Arsa Harcamaları']
])('%s girişinde önceki firmadan kalan ortak isim gösterilmez', async (kategori, baslik) => {
  localStorage.setItem('musteriBelge.giren', 'Cahit ağar');
  localStorage.setItem('musteriBelge.giren:baska-firma', 'Başka Firma Yetkilisi');
  svc.musteriHarcamalariniGetir.mockResolvedValue({ kategoriler: { [kategori]: kategoriler.diger }, kalemler: [] });
  render(<Harcamalar musteriToken="musteri-linki" kategori={kategori} baslik={baslik} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Kalem Gir' })).toBeEnabled());
  expect(screen.queryByRole('button', { name: 'İndir (Excel ve Evraklar)' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  turSec('Montaj Giderleri');
  expect(screen.getByLabelText(/Adınız Soyadınız/)).toHaveValue('');
});

test.each([
  ['diger', 'Diğer Harcamalar'], ['bina', 'Bina İnşaat Harcamaları'], ['arazi', 'Arazi-Arsa Harcamaları']
])('%s arşiv indirmesi salt okunur danışman için görünür', async (kategori, baslik) => {
  svc.harcamalariGetir.mockResolvedValue({ kategoriler: { [kategori]: kategoriler.diger }, kalemler: [] });
  render(<Harcamalar tesvikModel="YeniTesvik" tesvikId="belge" kategori={kategori} baslik={baslik} duzenlenebilir={false} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'İndir (Excel ve Evraklar)' })).toBeEnabled());
  expect(screen.queryByRole('button', { name: 'Kalem Gir' })).not.toBeInTheDocument();
});

test('alt başlıklara ayrılan harcamaların sıra numarası giriş sırasını ve indirme klasörünü korur', async () => {
  svc.harcamalariGetir.mockResolvedValue({ kategoriler, kalemler: [
    { ...ilk, _id: 'once', altKategori: 'kurFarki', no: 'ÖNCE', tarih: '2026-12-01' },
    { ...ilk, _id: 'sonra', altKategori: 'montaj', no: 'SONRA', tarih: '2026-01-01' }
  ] });
  harcamalariAc(false);
  await screen.findByText('ÖNCE');
  const once = within(screen.getByRole('row', { name: /ÖNCE/ })).getAllByRole('cell');
  const sonra = within(screen.getByRole('row', { name: /SONRA/ })).getAllByRole('cell');
  expect(once[0]).toHaveTextContent(/^1$/);
  expect(sonra[0]).toHaveTextContent(/^2$/);
});

test('kalem ile üç türde çoklu evrak tek istekte kaydedilir ve kendi grubunun toplamına eklenir', async () => {
  const yeni = { ...temel, _id: '2', no: 'F-002', altKategori: 'kurFarki', tutar: 246.25, evraklar: ekler,
    yevmiyeNo: '00042', yevmiyeTarihi: '2026-11-17T00:00:00.000Z' };
  svc.harcamalariGetir.mockResolvedValue({ kategoriler, kalemler: [ilk] });
  svc.harcamaEkle.mockResolvedValue(yeni);
  harcamalariAc();
  expect(await screen.findByText('F-001')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  expect(screen.queryByLabelText(/Fatura Tarihi/)).toBeNull();
  turSec('Kur Farkı Giderleri');
  fireEvent.change(screen.getByLabelText(/Fatura Tarihi/), { target: { value: '2026-11-13' } });
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: 'F-002' } });
  fireEvent.change(screen.getByLabelText('Yevmiye No'), { target: { value: ' 00042 ' } });
  fireEvent.change(screen.getByLabelText('Yevmiye Tarihi'), { target: { value: '2026-11-17' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '246,25' } });
  expect(screen.getByLabelText('Fatura PDF')).not.toBeRequired();
  dosyalariSec();
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  const ekPenceresi = within(await screen.findByRole('dialog', { name: 'F-002 Evrakları' }));
  const [model, belgeId, govde] = svc.harcamaEkle.mock.calls[0];
  expect([model, belgeId]).toEqual(['Tesvik', 'belge-1']);
  expect(JSON.parse(govde.get('veri'))).toMatchObject({ kategori: 'diger', altKategori: 'kurFarki', tutar: 246.25,
    istekId: expect.any(String), yevmiyeNo: '00042', yevmiyeTarihi: '2026-11-17' });
  for (const alan of ['faturaPdf', 'faturaXml', 'yevmiyePdf']) expect(govde.getAll(alan)).toHaveLength(2);
  expect(svc.harcamaEvrakiYukle).not.toHaveBeenCalled();
  fireEvent.click(ekPenceresi.getByRole('button', { name: 'Kapat' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('row', { name: /Genel Toplam/ })).toHaveTextContent('₺1.497,00');
  const grup = screen.getAllByRole('rowgroup').find((grup) => within(grup).queryByRole('rowheader', { name: 'Kur Farkı Giderleri' }));
  expect(within(grup).getByText('F-002')).toBeInTheDocument();
  expect(within(grup).getByText('00042')).toBeInTheDocument();
});

test.each([true, false])('personel düzenlemesinde sadece değiştirilen yevmiye alanları gönderilir (temizle: %s)', async (temizle) => {
  svc.harcamalariGetir.mockResolvedValue({ kategoriler, kalemler: [
    { ...ilk, yevmiyeNo: '00042', yevmiyeTarihi: '2026-11-17T00:00:00.000Z' }
  ] });
  svc.harcamaGuncelle.mockResolvedValue(ilk);
  harcamalariAc();
  fireEvent.click(await screen.findByRole('button', { name: 'F-001 düzenle' }));
  const no = screen.getByLabelText('Yevmiye No');
  const tarih = screen.getByLabelText('Yevmiye Tarihi');
  expect(no).toHaveValue('00042');
  expect(tarih).toHaveValue('2026-11-17');
  if (temizle) {
    fireEvent.change(no, { target: { value: '' } });
    fireEvent.change(tarih, { target: { value: '' } });
  } else {
    fireEvent.change(screen.getByLabelText('Kalem İçeriği'), { target: { value: 'Güncel açıklama' } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByRole('dialog', { name: 'F-001 Evrakları' })).toBeInTheDocument();
  const [model, belge, id, govde] = svc.harcamaGuncelle.mock.calls[0];
  expect([model, belge, id]).toEqual(['Tesvik', 'belge-1', '1']);
  const yevmiyeAlanlari = Object.fromEntries(Object.entries(govde).filter(([alan]) => alan.startsWith('yevmiye')));
  expect(yevmiyeAlanlari).toEqual(temizle ? { yevmiyeNo: '', yevmiyeTarihi: '' } : {});
});

test('müşteri yevmiye bilgisiyle harcama ekler ve kaydı düzenleyebilir', async () => {
  svc.musteriHarcamalariniGetir.mockResolvedValue({ kategoriler, kalemler: [] });
  svc.musteriHarcamaEkle.mockResolvedValue({
    ...ilk, yevmiyeNo: '00042', yevmiyeTarihi: '2026-11-17T00:00:00.000Z', evrakEklenebilir: true, duzenlenebilir: true
  });
  render(<Harcamalar musteriToken="musteri-linki" kategori="diger" baslik="Diğer Harcamalar" />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Kalem Gir' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  turSec('Montaj Giderleri');
  fireEvent.change(screen.getByLabelText(/Fatura Tarihi/), { target: { value: '2026-11-13' } });
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: 'F-001' } });
  fireEvent.change(screen.getByLabelText('Yevmiye No'), { target: { value: '00042' } });
  fireEvent.change(screen.getByLabelText('Yevmiye Tarihi'), { target: { value: '2026-11-17' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '1250,75' } });
  fireEvent.change(screen.getByLabelText(/Adınız Soyadınız/), { target: { value: 'Test Kullanıcısı' } });
  expect(screen.getByLabelText('Fatura PDF')).toBeRequired();
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Eksik evraklar: Fatura PDF, Fatura XML, Yevmiye Kayıt PDF');
  expect(svc.musteriHarcamaEkle).not.toHaveBeenCalled();
  dosyalariSec();
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  const ekPenceresi = within(await screen.findByRole('dialog', { name: 'F-001 Evrakları' }));
  expect(localStorage.getItem('musteriBelge.giren:musteri-linki')).toBe('Test Kullanıcısı');
  expect(localStorage.getItem('musteriBelge.giren')).toBeNull();
  expect(svc.musteriHarcamaEkle).toHaveBeenCalledWith('musteri-linki', expect.any(FormData), expect.objectContaining({ signal: expect.anything() }));
  expect(JSON.parse(svc.musteriHarcamaEkle.mock.calls[0][1].get('veri'))).toMatchObject({ yevmiyeNo: '00042', yevmiyeTarihi: '2026-11-17' });
  fireEvent.click(ekPenceresi.getByRole('button', { name: 'Kapat' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('00042')).toBeInTheDocument();
  expect(screen.getByText('17.11.2026')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'F-001 düzenle' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'F-001 sil' })).toBeInTheDocument();
});

test.each([
  ['diger', 'montaj', 'Diğer Harcamalar', 'firma'],
  ['diger', 'montaj', 'Diğer Harcamalar', 'personel'],
  ['bina', 'anaBina', 'Bina İnşaat Harcamaları', 'firma'],
  ['bina', 'anaBina', 'Bina İnşaat Harcamaları', 'personel'],
  ['arazi', 'arazi', 'Arazi-Arsa Harcamaları', 'firma'],
  ['arazi', 'arazi', 'Arazi-Arsa Harcamaları', 'personel']
])('müşteri %s harcamasındaki %s alt türünü %s ekranında %s kaynağıyla düzenler', async (kategori, altKategori, baslik, kaynak) => {
  localStorage.setItem('musteriBelge.giren:musteri-linki', 'Test Kullanıcısı');
  const kayit = {
    ...ilk, kategori, altKategori, kaynak, icerik: 'İlk fatura açıklaması',
    yevmiyeNo: '00042', yevmiyeTarihi: '2026-11-17T00:00:00.000Z',
    duzenlenebilir: true, evrakEklenebilir: kaynak === 'firma'
  };
  const sonuc = { ...kayit, no: 'F-003', tutar: 1500.5, yevmiyeNo: '00043' };
  svc.musteriHarcamalariniGetir.mockResolvedValue({
    kategoriler: { [kategori]: { altKategoriler: [{ id: altKategori, etiket: 'Harcama Alt Türü' }] } },
    kalemler: [kayit]
  });
  svc.musteriHarcamaGuncelle.mockResolvedValue(sonuc);
  render(<Harcamalar musteriToken="musteri-linki" kategori={kategori} baslik={baslik} />);
  fireEvent.click(await screen.findByRole('button', { name: 'F-001 düzenle' }));
  expect(screen.getByLabelText('Kalem İçeriği')).toHaveValue('İlk fatura açıklaması');
  expect(screen.getByLabelText('Yevmiye No')).toHaveValue('00042');
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: 'F-003' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '1.500,50' } });
  fireEvent.change(screen.getByLabelText('Yevmiye No'), { target: { value: '00043' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(svc.musteriHarcamaGuncelle).toHaveBeenCalledWith(
    'musteri-linki', '1', { no: 'F-003', tutar: 1500.5, yevmiyeNo: '00043', giren: 'Test Kullanıcısı' },
    expect.objectContaining({ signal: expect.anything() })
  ));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Harcama Kalemini Düzenle' })).toBeNull());
  const acikPencere = screen.queryByRole('dialog');
  if (acikPencere) fireEvent.click(within(acikPencere).getByRole('button', { name: 'Kapat' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('F-003')).toBeInTheDocument();
  expect(screen.queryByText('F-001')).toBeNull();
  expect(screen.getByText('00043')).toBeInTheDocument();
  expect(await screen.findByRole('row', { name: /Genel Toplam/ })).toHaveTextContent('₺1.500,50');
  expect(svc.musteriHarcamaEkle).not.toHaveBeenCalled();
});

test('salt okunur kullanıcı kayıtlı evrakları görür, ekleme ve düzenleme yapamaz', async () => {
  const ek = { _id: 'ek-1', dosyaAdi: 'fatura.pdf', tur: 'fatura_pdf' };
  svc.harcamalariGetir.mockResolvedValue({ kategoriler, kalemler: [{ ...ilk, evraklar: [ek] }] });
  harcamalariAc(false);
  fireEvent.click(await screen.findByRole('button', { name: 'F-001 evrakları' }));
  expect(screen.getByRole('button', { name: 'fatura.pdf' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Fatura PDF')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Kalem Gir' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'F-001 düzenle' })).toBeNull();
});


test('eski eksik kalem yalnız eksik evrakla tamamlanır, başarısız istekte bilgi ve seçim korunur', async () => {
  svc.harcamalariGetir.mockResolvedValue({ kategoriler, kalemler: [{ ...ilk, evraklar: ekler.slice(0, 2) }] });
  svc.harcamaGuncelle.mockRejectedValueOnce({ response: { data: { message: 'Yükleme tamamlanamadı.' } } }).mockResolvedValue(ilk);
  harcamalariAc();
  fireEvent.click(await screen.findByRole('button', { name: 'F-001 düzenle' }));
  fireEvent.change(screen.getByLabelText('Kalem İçeriği'), { target: { value: 'Korunan açıklama' } });
  expect(screen.getByLabelText('Yevmiye Kayıt PDF')).not.toBeRequired();
  fireEvent.change(screen.getByLabelText('Yevmiye Kayıt PDF'), { target: { files: [new File(['PDF'], 'eksik.pdf')] } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByText('Yükleme tamamlanamadı.')).toBeInTheDocument();
  expect(screen.getByLabelText('Kalem İçeriği')).toHaveValue('Korunan açıklama');
  expect(screen.getByText('eksik.pdf')).toBeInTheDocument();
  const ilkIstek = svc.harcamaGuncelle.mock.calls[0][3];
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await screen.findByRole('dialog', { name: 'F-001 Evrakları' });
  const tekrar = svc.harcamaGuncelle.mock.calls[1][3];
  expect(JSON.parse(tekrar.get('veri')).istekId).toBe(JSON.parse(ilkIstek.get('veri')).istekId);
  expect(tekrar.getAll('yevmiyePdf')).toHaveLength(1);
  expect(tekrar.getAll('faturaPdf')).toHaveLength(0);
});

test.each(['firma', 'personel'])('müşteri %s kaynağından görünen harcamayı silebilir; hata satırı korur', async (kaynak) => {
  svc.musteriHarcamalariniGetir.mockResolvedValue({ kategoriler, kalemler: [{ ...ilk, kaynak, silinebilir: true }] });
  svc.musteriHarcamaSil.mockRejectedValueOnce(new Error('Silme başarısız')).mockResolvedValue({ _id: ilk._id });
  render(<Harcamalar musteriToken="musteri-linki" kategori="diger" baslik="Diğer Harcamalar" />);
  fireEvent.click(await screen.findByRole('button', { name: 'F-001 sil' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
  expect(await screen.findByText('Silme başarısız')).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: 'F-001', hidden: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
  await waitFor(() => expect(screen.queryByRole('cell', { name: 'F-001' })).toBeNull());
  expect(svc.musteriHarcamaSil).toHaveBeenLastCalledWith('musteri-linki', '1', expect.objectContaining({ signal: expect.anything() }));
});

test.each(['arazi', 'bina', 'diger'])('danışman %s giderini dosya seçmeden kaydeder', async (kategori) => {
  const kayit = { ...ilk, kategori, evraklar: [] };
  svc.harcamalariGetir.mockResolvedValue({ kategoriler: { [kategori]: kategoriler.diger }, kalemler: [] });
  svc.harcamaEkle.mockResolvedValue(kayit);
  render(<Harcamalar tesvikModel="Tesvik" tesvikId="belge-1" kategori={kategori} baslik="Harcamalar" duzenlenebilir />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Kalem Gir' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  turSec('Montaj Giderleri');
  fireEvent.change(screen.getByLabelText(/Fatura Tarihi/), { target: { value: '2026-11-13' } });
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: kayit.no } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '1250,75' } });
  expect(screen.getByLabelText('Fatura PDF')).not.toBeRequired();
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await screen.findByRole('button', { name: 'F-001 evrakları' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(svc.harcamaEkle.mock.calls[0][2]).toMatchObject({ kategori, no: 'F-001', istekId: expect.any(String) });
});

test('kaldırılan gider türü mevcut faturalarda okunur ama yeni girişte seçilemez', async () => {
  const eski = { id: 'harcamaBelgesi', etiket: 'Harcama Belgesi Giderleri (eski kayıt)' };
  svc.harcamalariGetir.mockResolvedValue({
    kategoriler: { diger: { ...kategoriler.diger, eskiAltKategoriler: [eski] } },
    kalemler: [{ ...ilk, altKategori: eski.id }]
  });
  harcamalariAc();
  expect(await screen.findByText(eski.etiket)).toBeInTheDocument();
  expect(screen.getByText('F-001')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Harcama Türü/ }));
  expect(screen.queryByRole('option', { name: eski.etiket })).not.toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Kur Farkı Giderleri' })).toBeInTheDocument();
});
