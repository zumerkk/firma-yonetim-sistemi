import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MusteriBelgeSayfasi from './MusteriBelgeSayfasi';
import api, { uploadPost, uploadPatch } from '../../utils/axios';

jest.mock('../../utils/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() }, uploadPost: jest.fn(), uploadPatch: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
});

afterEach(() => jest.restoreAllMocks());

const yanit = (data) => ({ data: { data } });
const makine = (rowId, listType, kalemler = []) => ({
  rowId, listType, siraNo: 1, adi: `Makine ${rowId}`, miktar: 1, birim: 'ADET',
  kalemler, faturaToplami: kalemler.length * 100, faturaAdedi: kalemler.length
});
const kalem = (_id, no, kaynak = 'firma', evraklar = []) => ({
  _id, no, kaynak, duzenlenebilir: true, evraklar, tarih: '2026-11-05', tutar: 100
});
const dosya = (ad, tur = 'application/pdf') => new File(['örnek'], ad, { type: tur });
const para = (tutar, currency = 'TRY') => tutar.toLocaleString('tr-TR', { style: 'currency', currency, maximumFractionDigits: 2 });
const belgeyiAc = (makineler, makineListeleri = { yerli: [], ithal: [] }) => {
  api.get.mockResolvedValue(yanit({ tur: 'eski', belge: { yatirimciUnvan: 'TEST FİRMA', belgeYonetimi: { belgeNo: '123' }, makineListeleri }, etiketler: {}, makineler }));
  return render(<MemoryRouter initialEntries={['/belge/test-token']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes>
    <Route path="/belge/:token" element={<MusteriBelgeSayfasi />} />
  </Routes></MemoryRouter>);
};
const dosyaSec = (etiket, files) => fireEvent.change(screen.getAllByLabelText(etiket)[0], { target: { files } });
const tamEvraklar = (ithal = false) => (ithal ? ['beyanname_pdf', 'yurtdisi_fatura_pdf', 'yevmiye_pdf'] : ['fatura_pdf', 'fatura_xml', 'yevmiye_pdf'])
  .map((tur, i) => ({ _id: `evrak-${i}`, tur, dosyaAdi: `${tur}.${tur === 'fatura_xml' ? 'xml' : 'pdf'}` }));

test.each([['Gerçekleşen Yerli Liste', 'yerli', 'local', 'Fatura'], ['Gerçekleşen İthal Liste', 'ithal', 'import', 'Beyanname']])(
  '%s müşteri tablosunda FK şirketi Fatura/Beyanname sonrasındaki isimsiz sütunda görünür', async (tab, list, type, header) => {
    belgeyiAc({ yerli: [], ithal: [], [list]: [
      { ...makine('FK1', type), finansalKiralamaSirket: 'Deneme Leasing AŞ' }, makine('FK2', type)
    ] });
    fireEvent.click(await screen.findByRole('tab', { name: tab }));
    const headers = screen.getAllByRole('columnheader');
    expect(headers.slice(-2).map((h) => h.textContent)).toEqual([header, '']);
    const row = screen.getByRole('row', { name: /Deneme Leasing AŞ/ });
    expect(within(row).getAllByRole('cell').at(-1)).toHaveTextContent('Deneme Leasing AŞ');
    expect(within(screen.getByRole('row', { name: /Makine FK2/ })).getAllByRole('cell').at(-1)).toBeEmptyDOMElement();
  }
);

test.each([
  ['Gerçekleşen Yerli Liste', 'yerli', 'local'],
  ['Gerçekleşen İthal Liste', 'ithal', 'import']
])('%s yeni kaleminde önceki firmadan kalan ortak isim gösterilmez', async (sekme, liste, tur) => {
  localStorage.setItem('musteriBelge.giren', 'Cahit ağar');
  localStorage.setItem('musteriBelge.giren:baska-firma', 'Başka Firma Yetkilisi');
  belgeyiAc({ yerli: [], ithal: [], [liste]: [makine('M1', tur)] });
  fireEvent.click(await screen.findByRole('tab', { name: sekme }));
  fireEvent.click(screen.getByText('Makine M1'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'İndir (Excel ve Evraklar)' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  expect(screen.getByLabelText(/Adınız Soyadınız/)).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
});

test('finansman sekmesi müşteri bağlantısındaki belgenin kayıtlarını açar', async () => {
  belgeyiAc({ yerli: [], ithal: [] });
  await screen.findByRole('tab', { name: 'Finansman Takip' });
  api.get.mockResolvedValueOnce(yanit({ kalemler: [{
    _id: 'finansman-1', krediTuru: 'kredi', bankaAdi: 'Finansman Bankası', kullanimTarihi: '2026-11-30',
    kullanimMiktariTl: 10000, dovizCinsi: null, dovizTutari: null, krediKaynagi: 'ic', evraklar: [], duzenlenebilir: true, silinebilir: true
  }] }));
  fireEvent.click(screen.getByRole('tab', { name: 'Finansman Takip' }));
  expect(await screen.findByText('Finansman Bankası')).toBeInTheDocument();
  expect(api.get).toHaveBeenLastCalledWith('/musteri-belge/test-token/finansman', { signal: expect.anything() });
  expect(screen.getByRole('button', { name: 'Finansman Ekle' })).toBeEnabled();
});

test('müşteri KDV istisna yazılarını açabilir ve ekleyebilir, bilgilendirme PDF’ini değiştiremez', async () => {
  belgeyiAc({ yerli: [], ithal: [] });
  const sekme = await screen.findByRole('tab', { name: 'KDV İstisna Yazısı' });
  api.get.mockResolvedValueOnce(yanit({
    yazilar: [], bilgiler: [{ kategori: 'bildirim', dosyaAdi: 'bilgi.pdf' }], yazabilir: true, bilgiYukleyebilir: false
  }));
  fireEvent.click(sekme);
  expect(await screen.findByText('Bilgilendirme için tıklayınız')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Yazı Ekle' })).toHaveLength(4);
  expect(screen.queryByText(/PDF’i değiştir|Bilgilendirme PDF’i yükle|Eski KDV arşivini/)).not.toBeInTheDocument();
  expect(api.get).toHaveBeenLastCalledWith('/musteri-belge/test-token/kdv-istisna', { signal: expect.anything() });
});

test('müşteri belge düzenindeki onaylı listeleri salt okunur, gerçekleşen listeleri ayrı görür', async () => {
  belgeyiAc({ yerli: [makine('Y1', 'local')], ithal: [makine('I1', 'import', [kalem('b1', 'BEYAN-1')])] }, {
    yerli: [{ rowId: 'Y1', siraNo: 1, makineId: 'MAK-1', adiVeOzelligi: 'Onaylı Yerli Makine', miktar: 2, birim: '142', birimFiyatiTl: 123.45, toplamTutariTl: 246.9 }],
    ithal: [{ rowId: 'I1', siraNo: 1, makineId: 'MAK-2', adiVeOzelligi: 'Onaylı İthal Makine', miktar: 1, birim: '142', gtipKodu: '8477.80', birimFiyatiFob: 180, gumrukDovizKodu: 'EUR', toplamTutarFobUsd: 200, kullanilmisMakine: '3' }]
  });
  const tabs = await screen.findAllByRole('tab');
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    'Belge Künye Bilgileri', 'Yatırım Cinsi', 'Ürün Bilgileri', 'Onaylı Yerli Liste (1)', 'Onaylı İthal Liste (1)',
    'Finansal Bilgiler', 'Özel Şartlar', 'Destek Unsurları', 'Gerçekleşen Yerli Liste', 'Gerçekleşen İthal Liste',
    'Diğer Harcamalar', 'Bina İnşaat Harcamaları', 'Arazi-Arsa Harcamaları', 'Gerçekleşme Özeti', 'Finansman Takip', 'KDV İstisna Yazısı'
  ]);

  fireEvent.click(screen.getByRole('tab', { name: 'Onaylı Yerli Liste (1)' }));
  expect(screen.getByRole('columnheader', { name: 'Birim' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /MAK-1 Onaylı Yerli Makine.*ADET.*123,45 TL.*246,9 TL/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Kalem Gir|Gör \/ Ekle/ })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Onaylı İthal Liste (1)' }));
  expect(screen.getByRole('columnheader', { name: 'Kullanılmış' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /8477.80 Onaylı İthal Makine.*180 EUR.*200 USD.*KULLANILMIŞ MÜNFERİT/ })).toBeInTheDocument();
  expect(screen.queryByText('BEYAN-1')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Kalem Gir|Gör \/ Ekle/ })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Gerçekleşen İthal Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  const pencere = within(screen.getByRole('dialog', { name: 'Beyanname Kalemleri' }));
  expect(pencere.getByLabelText('Kalem İçeriği')).toHaveAccessibleDescription(/Eşya Tanımı.*Ticari Tanımı/);
  expect(pencere.getByLabelText(/Kalem Tutarı – Mal Bedeli/)).toHaveAccessibleDescription(/ilgili kalemin mal bedeli/);
  expect(pencere.getByText('BEYAN-1')).toBeInTheDocument();
  expect(pencere.getByRole('button', { name: 'BEYAN-1 düzenle' })).toBeEnabled();
  expect(pencere.queryByText(/düzeltilemez veya silinemez/)).not.toBeInTheDocument();
  expect(pencere.queryByRole('button', { name: / sil$/i })).not.toBeInTheDocument();
  expect(api.get).toHaveBeenCalledTimes(1);
});

test('müşteri üç harcama sekmesinden kayıt ve evrak ekler, özet güncel TL toplamını gösterir', async () => {
  const kategoriler = {
    diger: { altKategoriler: [{ id: 'montaj', etiket: 'Montaj Giderleri' }] },
    bina: { altKategoriler: [{ id: 'anaBina', etiket: 'Ana Bina' }] },
    arazi: { altKategoriler: [{ id: 'arazi', etiket: 'Arazi' }] }
  };
  const personel = { ...kalem('personel-1', 'PERSONEL-1', 'personel'), kategori: 'diger', altKategori: 'montaj', evrakEklenebilir: false };
  const yeni = { ...kalem('yeni-1', 'GIDER-1', 'firma', tamEvraklar()), kategori: 'diger', altKategori: 'montaj', tutar: 1200.25, evrakEklenebilir: true };
  uploadPost.mockResolvedValueOnce(yanit(yeni));

  belgeyiAc({ yerli: [], ithal: [] });
  const sekmeAdlari = ['Diğer Harcamalar', 'Bina İnşaat Harcamaları', 'Arazi-Arsa Harcamaları', 'Gerçekleşme Özeti'];
  const sekmeler = await screen.findAllByRole('tab');
  const sirasi = sekmeler.findIndex((sekme) => sekme.textContent === 'Özel Şartlar');
  expect(sekmeler.slice(sirasi + 1).map((sekme) => sekme.textContent)).toEqual([
    'Destek Unsurları', 'Gerçekleşen Yerli Liste', 'Gerçekleşen İthal Liste', ...sekmeAdlari, 'Finansman Takip', 'KDV İstisna Yazısı'
  ]);
  for (const ad of sekmeAdlari.slice(0, 3).reverse()) {
    api.get.mockResolvedValueOnce(yanit({ kategoriler, kalemler: [personel] }));
    fireEvent.click(screen.getByRole('tab', { name: ad }));
    expect(await screen.findByRole('region', { name: ad })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Kalem Gir' })).toBeEnabled());
  }
  const liste = screen.getByRole('region', { name: 'Diğer Harcamalar' });
  expect(screen.getByText('PERSONEL-1')).toBeInTheDocument();
  expect(within(liste).getByRole('button', { name: 'PERSONEL-1 düzenle' })).toBeEnabled();
  expect(within(liste).getByRole('button', { name: 'PERSONEL-1 sil' })).toBeEnabled();
  expect(within(liste).queryByRole('button', { name: 'PERSONEL-1 evrakları' })).toBeNull();

  fireEvent.click(within(liste).getByRole('button', { name: 'Kalem Gir' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Harcama Türü/ }));
  fireEvent.click(screen.getByRole('option', { name: 'Montaj Giderleri' }));
  fireEvent.change(screen.getByLabelText(/Fatura Tarihi/), { target: { value: '2026-11-05' } });
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: 'GIDER-1' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '1.200,25' } });
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Adınız Soyadınız/), { target: { value: 'Test Yetkili' } });
  dosyaSec('Fatura PDF', [dosya('gider.pdf'), dosya('ikinci.pdf')]);
  dosyaSec('Fatura XML', [dosya('gider.xml', 'application/xml')]);
  dosyaSec('Yevmiye Kayıt PDF', [dosya('yevmiye.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  const evrak = within(await screen.findByRole('dialog', { name: 'GIDER-1 Evrakları' }));
  expect(api.post).not.toHaveBeenCalled();
  const [yol, govde] = uploadPost.mock.calls[0];
  expect(yol).toBe('/musteri-belge/test-token/harcamalar');
  expect(JSON.parse(govde.get('veri'))).toMatchObject({
    kategori: 'diger', altKategori: 'montaj', tutar: 1200.25, giren: 'Test Yetkili', istekId: expect.any(String)
  });
  expect(govde.getAll('faturaPdf')).toHaveLength(2);
  expect(govde.get('faturaXml').name).toBe('gider.xml');
  expect(govde.get('yevmiyePdf').name).toBe('yevmiye.pdf');
  expect(evrak.queryByRole('button', { name: /gider\.pdf indir/ })).toBeNull();
  fireEvent.click(evrak.getByRole('button', { name: 'Kapat' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(within(liste).getByRole('button', { name: 'GIDER-1 düzenle' })).toBeEnabled();
  expect(within(liste).getByRole('button', { name: 'GIDER-1 sil' })).toBeEnabled();

  api.get.mockResolvedValueOnce(yanit({ gruplar: [], yerli: 100, ithal: 150, kurFarki: 0, toplam: 1450.25 }));
  fireEvent.click(screen.getByRole('tab', { name: 'Gerçekleşme Özeti' }));
  const ozet = await screen.findByRole('table', { name: 'Gerçekleşme özeti' });
  expect(within(ozet).getByText(para(1450.25))).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Tüm Gerçekleşme Listesi' })).toBeEnabled();
  expect(api.get).toHaveBeenLastCalledWith('/musteri-belge/test-token/gerceklesme', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(api.get.mock.calls.every(([adres]) => adres.startsWith('/musteri-belge/test-token'))).toBe(true);
});

test('müşteri ithal makinede birim etiketini, EUR birim fiyatını ve USD FOB toplamını görür', async () => {
  belgeyiAc({ yerli: [], ithal: [{
    ...makine('I1', 'import'), birim: '142', birimFiyat: 165000, birimParaBirimi: 'EUR', toplam: 179000, paraBirimi: 'USD'
  }] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen İthal Liste' }));
  expect(screen.getByText('1 ADET')).toBeInTheDocument();
  expect(screen.getByText(para(165000, 'EUR'))).toBeInTheDocument();
  expect(screen.getByText(para(179000, 'USD'))).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  expect(within(screen.getByRole('dialog')).getByText(`1 ADET · Birim: ${para(165000, 'EUR')} · FOB Toplam: ${para(179000, 'USD')}`)).toBeInTheDocument();
});

test('ithal beyanname toplamı sıfır olduğunda TL gösterilir', async () => {
  const kayit = { ...kalem('b1', 'BY-001', 'personel'), tutar: 0, tutarParaBirimi: 'TRY' };
  belgeyiAc({ yerli: [], ithal: [{ ...makine('I1', 'import', [kayit]), faturaToplami: 0, faturaTutarToplamlari: {} }] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen İthal Liste' }));
  expect(screen.getByText(`1 kalem · ${para(0)}`)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  expect(within(screen.getByRole('row', { name: /Toplam/ })).getByText(para(0))).toBeInTheDocument();
});

test('yerli fatura zorunlu üç tür evrakla tek istekte kaydedilir ve eksik türler açıkça gösterilir', async () => {
  const ilkMakine = makine('Y1', 'local');
  const yeniKalem = { ...kalem('hedef', 'FT-001', 'firma', tamEvraklar()), yevmiyeNo: '000032', yevmiyeTarihi: '2026-11-12T00:00:00.000Z' };
  uploadPost.mockResolvedValueOnce(yanit({ ...ilkMakine, kalemler: [yeniKalem], yeniKalemId: 'hedef' }));
  const onay = jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [ilkMakine], ithal: [] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  expect(screen.getByLabelText('Fatura PDF')).toHaveAttribute('multiple');
  fireEvent.change(screen.getByLabelText(/Fatura Tarihi/), { target: { value: '2026-11-05' } });
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: 'FT-001' } });
  const yevmiyeNo = screen.getByLabelText('Yevmiye No');
  expect(yevmiyeNo).toHaveAttribute('maxlength', '100');
  expect(yevmiyeNo).not.toBeRequired();
  fireEvent.change(yevmiyeNo, { target: { value: '000032' } });
  fireEvent.change(screen.getByLabelText('Yevmiye Tarihi'), { target: { value: '2026-11-12' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText(/Adınız Soyadınız/), { target: { value: 'Test Yetkili' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(api.post).not.toHaveBeenCalled();
  expect(uploadPost).not.toHaveBeenCalled();
  expect(onay).not.toHaveBeenCalled();
  expect(localStorage.getItem('musteriBelge.giren:test-token')).toBeNull();
  expect(screen.getAllByText('Eksik evraklar: Fatura PDF, Fatura XML, Yevmiye Kayıt PDF yükleyin.').length).toBeGreaterThan(0);
  dosyaSec('Fatura PDF', [dosya('bir.pdf'), dosya('iki.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(screen.getAllByText('Eksik evraklar: Fatura XML, Yevmiye Kayıt PDF yükleyin.').length).toBeGreaterThan(0);
  expect(uploadPost).not.toHaveBeenCalled();
  dosyaSec('Fatura XML', [dosya('fatura.xml', 'application/xml')]);
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(screen.getAllByText('Eksik evraklar: Yevmiye Kayıt PDF yükleyin.').length).toBeGreaterThan(0);
  expect(uploadPost).not.toHaveBeenCalled();
  dosyaSec('Yevmiye Kayıt PDF', [dosya('yevmiye.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByText('Kalem kaydedildi. Teşekkür ederiz.')).toBeInTheDocument();
  expect(localStorage.getItem('musteriBelge.giren:test-token')).toBe('Test Yetkili');
  expect(localStorage.getItem('musteriBelge.giren')).toBeNull();
  expect(onay).toHaveBeenCalledWith(expect.stringContaining('Yevmiye No: 000032\nYevmiye Tarihi: 12.11.2026'));
  expect(api.post).not.toHaveBeenCalled();
  expect(uploadPost).toHaveBeenCalledTimes(1);
  const [url, form, options] = uploadPost.mock.calls[0];
  expect(url).toBe('/musteri-belge/test-token/fatura-kalemi');
  expect(JSON.parse(form.get('veri'))).toMatchObject({ no: 'FT-001', rowId: 'Y1', listType: 'local', yevmiyeNo: '000032', yevmiyeTarihi: '2026-11-12', istekId: expect.any(String) });
  expect(options.signal).toBeInstanceOf(AbortSignal);
  expect(form.getAll('faturaPdf').map((f) => f.name)).toEqual(['bir.pdf', 'iki.pdf']);
  expect(form.get('faturaXml').name).toBe('fatura.xml');
  expect(form.get('yevmiyePdf').name).toBe('yevmiye.pdf');
  const satir = within(screen.getByRole('row', { name: /FT-001 000032/ }));
  expect(satir.getByRole('cell', { name: '000032' })).toBeInTheDocument();
  expect(satir.getByRole('cell', { name: '12.11.2026' })).toBeInTheDocument();
});

test('var olan yerli faturada yükleme sınırları uygulanır ve bağlantı hatası sonrası aynı istek yinelenir', async () => {
  const ilkKalem = kalem('k1', 'FT-001');
  const ilkMakine = makine('Y1', 'local', [ilkKalem, kalem('p1', 'DANIŞMAN-001', 'personel')]);
  const guncel = { ...ilkMakine, kalemler: [
    { ...ilkKalem, evraklar: [{ _id: 'd1', tur: 'fatura_pdf', dosyaAdi: 'yeniden.pdf' }] }, ilkMakine.kalemler[1]
  ] };
  let tamamla;
  uploadPost.mockRejectedValueOnce(new Error('Bağlantı kesildi'));
  uploadPost.mockImplementationOnce(() => new Promise((resolve) => { tamamla = resolve; }));
  belgeyiAc({ yerli: [ilkMakine], ithal: [] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  expect(screen.getAllByRole('button', { name: 'Evrak Yükle' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Evrak Yükle' }));

  dosyaSec('Fatura PDF', Array.from({ length: 7 }, (_, i) => dosya(`${i}.pdf`)));
  expect(screen.getByText(/en fazla 6 dosya yükleyebilirsiniz/)).toBeInTheDocument();
  const buyuk = dosya('buyuk.pdf');
  Object.defineProperty(buyuk, 'size', { value: 10 * 1024 * 1024 + 1 });
  dosyaSec('Fatura PDF', [buyuk]);
  expect(screen.getByText(/10 MB sınırını aşıyor/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Dosyaları Yükle' })).toBeDisabled();
  expect(uploadPost).not.toHaveBeenCalled();

  dosyaSec('Fatura PDF', [dosya('yeniden.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Dosyaları Yükle' }));
  expect(await screen.findByText('Bağlantı kesildi')).toBeInTheDocument();
  const ilkIstek = uploadPost.mock.calls[0][1].get('istekId');
  expect(ilkIstek).toBeTruthy();
  const yukle = screen.getByRole('button', { name: 'Dosyaları Yükle' });
  fireEvent.click(yukle);
  fireEvent.click(yukle);
  expect(yukle).toBeDisabled();
  expect(screen.getAllByRole('button', { name: 'Kapat' }).every((b) => b.disabled)).toBe(true);
  expect(uploadPost).toHaveBeenCalledTimes(2);
  expect(uploadPost.mock.calls[1][1].get('istekId')).toBe(ilkIstek);
  await act(async () => { tamamla(yanit(guncel)); });
  expect(await screen.findByText('Evraklar yüklendi.')).toBeInTheDocument();
  expect(screen.getByText('yeniden.pdf')).toBeInTheDocument();

  const ekYuklemeYaniti = yanit({ ...guncel, kalemler: [{ ...guncel.kalemler[0], evraklar: [
    ...guncel.kalemler[0].evraklar, { _id: 'd2', tur: 'fatura_pdf', dosyaAdi: 'ek.pdf' }
  ] }, guncel.kalemler[1]] });
  let ekiTamamla;
  uploadPost.mockImplementationOnce(() => new Promise((resolve) => { ekiTamamla = resolve; }));
  dosyaSec('Fatura PDF', [dosya('ek.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Dosyaları Yükle' }));
  await act(async () => { ekiTamamla(ekYuklemeYaniti); });
  expect(screen.getByRole('button', { name: 'Evraklar (2)' })).toBeInTheDocument();
  expect(uploadPost.mock.calls[2][1].get('istekId')).not.toBe(ilkIstek);
  expect(screen.getByText('yeniden.pdf')).toBeInTheDocument();
  expect(screen.getByText('ek.pdf')).toBeInTheDocument();
});

test('bekleyen dosya başka makineye taşınmaz', async () => {
  belgeyiAc({
    yerli: [makine('Y1', 'local', [kalem('k1', 'FT-001')]), makine('Y2', 'local', [kalem('k2', 'FT-002')])],
    ithal: []
  });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(within(screen.getByRole('row', { name: /Makine Y1/ })).getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Evrak Yükle' }));
  dosyaSec('Fatura PDF', [dosya('bekleyen.pdf')]);
  expect(screen.getByText('bekleyen.pdf')).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1));
  fireEvent.click(within(screen.getByRole('row', { name: /Makine Y2/ })).getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Evrak Yükle' }));
  expect(screen.queryByText('bekleyen.pdf')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Dosyaları Yükle' })).toBeDisabled();
});

test.each(['firma', 'personel'])('%s kaynaklı yerli faturanın değerleri ve yevmiyesi müşteri linkinden düzeltilir', async (kaynak) => {
  const ilk = { ...kalem('k1', 'FT-001', kaynak, tamEvraklar()), yevmiyeNo: '000032', yevmiyeTarihi: '2026-11-12' };
  const yeni = {
    ...ilk, no: 'FT-002', tarih: '2026-11-06', yevmiyeNo: '', yevmiyeTarihi: null,
    tutar: 1250.75, adet: 3, icerik: kaynak === 'firma' ? 'Yeni içerik' : ''
  };
  const ilkMakine = makine('Y1', 'local', [ilk]);
  const guncelMakine = { ...ilkMakine, kalemler: [yeni], faturaToplami: yeni.tutar, faturaAdedi: yeni.adet,
    faturaTutarToplamlari: { TRY: yeni.tutar } };
  api.patch.mockResolvedValueOnce(yanit(guncelMakine));
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [ilkMakine], ithal: [] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'FT-001 düzenle' }));
  expect(screen.getByRole('button', { name: 'Güncelle' })).toBeDisabled();
  expect(screen.getByLabelText('Yevmiye No')).toHaveValue('000032');
  expect(screen.getByLabelText('Yevmiye Tarihi')).toHaveValue('2026-11-12');
  expect(screen.getByLabelText(/Adınız Soyadınız/)).not.toBeRequired();
  fireEvent.change(screen.getByLabelText(/Fatura Tarihi/), { target: { value: yeni.tarih } });
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: yeni.no } });
  fireEvent.change(screen.getByLabelText('Yevmiye No'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Yevmiye Tarihi'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '1.250,75' } });
  fireEvent.change(screen.getByLabelText('Adet'), { target: { value: '3' } });
  if (kaynak === 'firma') fireEvent.change(screen.getByLabelText('Kalem İçeriği'), { target: { value: yeni.icerik } });
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));

  expect(await screen.findByText('Kalem güncellendi.')).toBeInTheDocument();
  const govde = api.patch.mock.calls[0][1];
  expect(api.patch).toHaveBeenCalledWith('/musteri-belge/test-token/fatura-kalemi/k1', expect.objectContaining({
    rowId: 'Y1', listType: 'local', tarih: yeni.tarih, no: yeni.no, yevmiyeNo: '', yevmiyeTarihi: null,
    tutar: 1250.75, adet: 3
  }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(govde).not.toHaveProperty('tutarParaBirimi');
  expect(govde.icerik).toBe(kaynak === 'personel' ? undefined : 'Yeni içerik');
  expect(within(screen.getByRole('row', { name: /FT-002/ })).getByText(para(1250.75))).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: / sil$/ })).not.toBeInTheDocument();

  fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1));
  expect(screen.getByText(`1 kalem · ${para(1250.75)}`)).toBeInTheDocument();
  api.get.mockResolvedValueOnce(yanit({ gruplar: [], yerli: 1250.75, ithal: 0, kurFarki: 0, toplam: 1250.75 }));
  fireEvent.click(screen.getByRole('tab', { name: 'Gerçekleşme Özeti' }));
  expect(await screen.findByRole('table', { name: 'Gerçekleşme özeti' })).toHaveTextContent(para(1250.75));
  expect(api.get).toHaveBeenLastCalledWith('/musteri-belge/test-token/gerceklesme', expect.any(Object));
});

test('eski dövizli beyanname aynı dövizle düzenlenir ve TL karşılığı ayrıca girilip temizlenebilir', async () => {
  const ilk = { ...kalem('i1', 'BEYAN-1', 'personel', tamEvraklar(true)), tutar: 100, tutarParaBirimi: 'EUR' };
  const ilkMakine = makine('I1', 'import', [ilk]);
  const guncel = { ...ilk, tutar: 110, malBedeliTl: 4500.25 };
  api.patch
    .mockResolvedValueOnce(yanit({ ...ilkMakine, kalemler: [guncel], faturaTutarToplamlari: { EUR: 110, TRY: 4500.25 } }))
    .mockResolvedValueOnce(yanit({ ...ilkMakine, kalemler: [{ ...guncel, malBedeliTl: null }], faturaTutarToplamlari: { EUR: 110 } }));
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [], ithal: [ilkMakine] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen İthal Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'BEYAN-1 düzenle' }));
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı – Mal Bedeli \(EUR\)/), { target: { value: '110' } });
  fireEvent.change(screen.getByLabelText('Mal Bedeli TL'), { target: { value: '4.500,25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(await screen.findByText('Mal Bedeli TL ' + para(4500.25))).toBeInTheDocument();
  expect(api.patch.mock.calls[0][1]).toMatchObject({ rowId: 'I1', listType: 'import', tutar: 110, malBedeliTl: 4500.25 });
  expect(api.patch.mock.calls[0][1]).not.toHaveProperty('tutarParaBirimi');

  fireEvent.click(screen.getByRole('button', { name: 'BEYAN-1 düzenle' }));
  fireEvent.change(screen.getByLabelText('Mal Bedeli TL'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  await waitFor(() => expect(screen.queryByText('Mal Bedeli TL ' + para(4500.25))).not.toBeInTheDocument());
  expect(api.patch.mock.calls[1][1]).toMatchObject({ rowId: 'I1', listType: 'import', malBedeliTl: null });
  expect(api.patch.mock.calls[1][1]).not.toHaveProperty('tutar');
  expect(within(screen.getByRole('row', { name: /BEYAN-1/ })).getByText(para(110, 'EUR'))).toBeInTheDocument();
});

test('eksik eski personel kaydının yalnız açıklaması düzeltilebilir ve vazgeçmek kayıt yapmaz', async () => {
  const ilk = { ...kalem('k1', 'ESKI', 'personel', tamEvraklar()), tarih: null, tutar: 0 };
  const ilkMakine = makine('Y1', 'local', [ilk]);
  api.patch.mockResolvedValueOnce(yanit({ ...ilkMakine, kalemler: [{ ...ilk, icerik: 'Düzeltilen içerik' }] }));
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [ilkMakine], ithal: [] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'ESKI düzenle' }));
  fireEvent.change(screen.getByLabelText('Kalem İçeriği'), { target: { value: 'Vazgeçilen içerik' } });
  fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
  expect(api.patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'ESKI düzenle' }));
  expect(screen.getByLabelText('Kalem İçeriği')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Kalem İçeriği'), { target: { value: 'Düzeltilen içerik' } });
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(await screen.findByText('Kalem güncellendi.')).toBeInTheDocument();
  expect(api.patch.mock.calls[0][1]).toEqual({
    listType: 'local', rowId: 'Y1', giren: '', icerik: 'Düzeltilen içerik'
  });
});

test('başarısız müşteri düzeltmesi girişleri korur ve eşzamanlı evrak yanıtındaki yevmiyeyi geri yazmaz', async () => {
  const ilk = kalem('k1', 'FT-001', 'firma', tamEvraklar());
  const ilkMakine = makine('Y1', 'local', [ilk]);
  const evrakli = { ...ilk, yevmiyeNo: '000055', yevmiyeTarihi: '2026-11-15',
    evraklar: [...ilk.evraklar, { _id: 'ek1', tur: 'fatura_pdf', dosyaAdi: 'fatura.pdf' }] };
  const guncelMakine = { ...ilkMakine, kalemler: [evrakli] };
  uploadPost.mockResolvedValueOnce(yanit(guncelMakine));
  let reddet;
  api.patch.mockImplementationOnce(() => new Promise((resolve, reject) => { reddet = reject; }));
  api.patch.mockResolvedValueOnce(yanit({ ...guncelMakine, kalemler: [{ ...evrakli, tutar: 250 }] }));
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [ilkMakine], ithal: [] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'FT-001 düzenle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Evraklar (3)' }));
  dosyaSec('Fatura PDF', [dosya('fatura.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Dosyaları Yükle' }));
  expect(await screen.findByRole('cell', { name: '000055' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '250' } });
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(screen.getByRole('button', { name: 'Güncelle' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'FT-001 düzenle' })).toBeDisabled();
  expect(screen.getByLabelText(/Kalem Tutarı/)).toBeDisabled();
  await act(async () => { reddet(new Error('Bağlantı kesildi')); });
  expect(await screen.findByText('Bağlantı kesildi')).toBeInTheDocument();
  expect(screen.getByLabelText(/Kalem Tutarı/)).toHaveValue('250');
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(await screen.findByText('Kalem güncellendi.')).toBeInTheDocument();
  expect(api.patch.mock.calls[0][1]).toMatchObject({ tutar: 250 });
  expect(api.patch.mock.calls[0][1]).not.toHaveProperty('yevmiyeNo');
  expect(api.patch.mock.calls[0][1]).not.toHaveProperty('yevmiyeTarihi');
  expect(api.patch.mock.calls[1][1]).toEqual(api.patch.mock.calls[0][1]);
  expect(screen.getByRole('cell', { name: '000055' })).toBeInTheDocument();
});

test('yeni beyanname TL mal bedeli ve ithal üç tür evrakla aynı formdan kaydedilir', async () => {
  const eskiKalem = { ...kalem('eski', 'BY-ESKI'), tutarParaBirimi: 'EUR' };
  const yeniKalem = { ...kalem('yeni', 'BY-YENI', 'firma', tamEvraklar(true)), tutar: 1250.75, tutarParaBirimi: 'TRY', yevmiyeNo: '000055' };
  const ilkMakine = { ...makine('I1', 'import', [eskiKalem]), faturaTutarToplamlari: { EUR: 100 } };
  uploadPost.mockResolvedValueOnce(yanit({ ...ilkMakine, kalemler: [eskiKalem, yeniKalem], yeniKalemId: 'yeni', faturaTutarToplamlari: { EUR: 100, TRY: 1250.75 } }));
  const onay = jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [], ithal: [ilkMakine] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen İthal Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  expect(screen.getByLabelText('Beyanname PDF')).toHaveAttribute('multiple');
  expect(screen.getByLabelText('Yurt Dışı Fatura PDF')).toHaveAttribute('multiple');
  expect(screen.getByLabelText('Yevmiye Kaydı PDF')).toHaveAttribute('multiple');
  expect(screen.queryByLabelText('Fatura PDF')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Beyanname Tarihi/), { target: { value: '2026-11-05' } });
  fireEvent.change(screen.getByLabelText(/Beyanname No/), { target: { value: 'BY-YENI' } });
  fireEvent.change(screen.getByLabelText('Yevmiye No'), { target: { value: '000055' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı – Mal Bedeli TL/), { target: { value: '1.250,75' } });
  fireEvent.change(screen.getByLabelText(/Adınız Soyadınız/), { target: { value: 'Test Yetkili' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(uploadPost).not.toHaveBeenCalled();
  dosyaSec('Beyanname PDF', [dosya('beyanname-1.pdf'), dosya('beyanname-2.pdf')]);
  dosyaSec('Yurt Dışı Fatura PDF', [dosya('yurt-disi.pdf')]);
  dosyaSec('Yevmiye Kaydı PDF', [dosya('yevmiye.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(await screen.findByText('Kalem kaydedildi. Teşekkür ederiz.')).toBeInTheDocument();
  expect(onay).toHaveBeenCalledWith(expect.stringContaining(`Mal Bedeli TL: ${para(1250.75)}`));
  expect(localStorage.getItem('musteriBelge.giren:test-token')).toBe('Test Yetkili');
  expect(api.post).not.toHaveBeenCalled();
  const [url, form] = uploadPost.mock.calls[0];
  expect(url).toBe('/musteri-belge/test-token/fatura-kalemi');
  expect(JSON.parse(form.get('veri'))).toMatchObject({ listType: 'import', rowId: 'I1', no: 'BY-YENI', tutar: 1250.75, tutarParaBirimi: 'TRY', yevmiyeNo: '000055', yevmiyeTarihi: null });
  expect(form.getAll('beyannamePdf').map((f) => f.name)).toEqual(['beyanname-1.pdf', 'beyanname-2.pdf']);
  expect(form.get('yurtdisiFaturaPdf').name).toBe('yurt-disi.pdf');
  expect(form.get('yevmiyePdf').name).toBe('yevmiye.pdf');
  expect(within(screen.getByRole('row', { name: /BY-YENI .*Firma/ })).getByText(para(1250.75))).toBeInTheDocument();
});

test('eksik eski personel kaydı aynı düzenleme formunda tamamlanır ve başarısız atomik istek aynı kimlikle yinelenir', async () => {
  const ilk = { ...kalem('eski', 'ESKI', 'personel', [tamEvraklar()[0]]), silinebilir: true };
  const ilkMakine = makine('Y1', 'local', [ilk]);
  const guncel = { ...ilkMakine, kalemler: [{ ...ilk, evraklar: tamEvraklar() }] };
  uploadPatch.mockRejectedValueOnce(new Error('Bağlantı kesildi')).mockResolvedValueOnce(yanit(guncel));
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [ilkMakine], ithal: [] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'ESKI düzenle' }));
  expect(screen.getByText('1 kayıtlı')).toBeInTheDocument();
  dosyaSec('Fatura XML', [dosya('eksik.xml', 'application/xml')]);
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(uploadPatch).not.toHaveBeenCalled();
  expect(screen.getByText('Eksik evraklar: Yevmiye Kayıt PDF yükleyin.')).toBeInTheDocument();
  dosyaSec('Yevmiye Kayıt PDF', [dosya('eksik.pdf')]);
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(await screen.findByText('Bağlantı kesildi')).toBeInTheDocument();
  expect(screen.getByText('eksik.xml')).toBeInTheDocument();
  const [url, ilkForm] = uploadPatch.mock.calls[0];
  expect(url).toBe('/musteri-belge/test-token/fatura-kalemi/eski');
  expect(JSON.parse(ilkForm.get('veri'))).toEqual({ rowId: 'Y1', listType: 'local', giren: '', istekId: expect.any(String) });
  expect(ilkForm.getAll('faturaPdf')).toHaveLength(0);
  expect(ilkForm.get('faturaXml').name).toBe('eksik.xml');
  expect(ilkForm.get('yevmiyePdf').name).toBe('eksik.pdf');
  expect(api.patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(await screen.findByText('Kalem güncellendi.')).toBeInTheDocument();
  expect(uploadPatch.mock.calls[1][1].get('veri')).toBe(ilkForm.get('veri'));
});

test.each([
  ['local', 'firma'], ['local', 'personel'], ['import', 'firma'], ['import', 'personel']
])('%s %s kaynaklı kalem yalnız seçili satır kapsamında silinir ve toplam yenilenir', async (listType, kaynak) => {
  const ithal = listType === 'import';
  const kayit = { ...kalem('ortak-id', 'SILINECEK', kaynak, tamEvraklar(ithal)), silinebilir: true };
  const ilkMakine = { ...makine('HEDEF', listType, [kayit]), faturaTutarToplamlari: { TRY: 100 } };
  const guncel = { ...ilkMakine, kalemler: [], faturaToplami: 0, faturaAdedi: 0, faturaTutarToplamlari: {} };
  api.delete.mockResolvedValueOnce(yanit(guncel));
  const onay = jest.spyOn(window, 'confirm').mockReturnValue(false);
  belgeyiAc({ yerli: ithal ? [] : [ilkMakine], ithal: ithal ? [ilkMakine] : [] });
  fireEvent.click(await screen.findByRole('tab', { name: ithal ? 'Gerçekleşen İthal Liste' : 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Gör / Ekle' }));
  fireEvent.click(screen.getByRole('button', { name: 'SILINECEK sil' }));
  expect(api.delete).not.toHaveBeenCalled();
  expect(screen.getByText('SILINECEK')).toBeInTheDocument();
  onay.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'SILINECEK düzenle' }));
  fireEvent.click(screen.getByRole('button', { name: 'SILINECEK sil' }));
  expect(await screen.findByText('Kalem silindi.')).toBeInTheDocument();
  expect(api.delete).toHaveBeenCalledWith('/musteri-belge/test-token/fatura-kalemi/ortak-id', {
    data: { rowId: 'HEDEF', listType }, signal: expect.any(AbortSignal)
  });
  expect(screen.queryByRole('button', { name: 'SILINECEK düzenle' })).not.toBeInTheDocument();
  expect(screen.getByText('Henüz kalem girilmedi.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
});

test('müşteri yerli finansal kiralama kaleminde XML ekini atlar ve kayıtlı seçimi düzenleyebilir', async () => {
  const ilkMakine = makine('Y1', 'local');
  const yeni = { ...kalem('kiralama', 'FK-1', 'firma', tamEvraklar().filter(({ tur }) => tur !== 'fatura_xml')), finansalKiralamaMi: true };
  uploadPost.mockResolvedValueOnce(yanit({ ...ilkMakine, kalemler: [yeni] }));
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  belgeyiAc({ yerli: [ilkMakine], ithal: [] });
  fireEvent.click(await screen.findByRole('tab', { name: 'Gerçekleşen Yerli Liste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kalem Gir' }));
  fireEvent.change(screen.getByLabelText(/Fatura Tarihi/), { target: { value: '2026-11-05' } });
  fireEvent.change(screen.getByLabelText(/Fatura No/), { target: { value: 'FK-1' } });
  fireEvent.change(screen.getByLabelText(/Kalem Tutarı/), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText(/Adınız Soyadınız/), { target: { value: 'Firma Yetkilisi' } });
  dosyaSec('Fatura PDF', [dosya('fatura.pdf')]);
  dosyaSec('Yevmiye Kayıt PDF', [dosya('yevmiye.pdf')]);
  expect(screen.getByText('Eksik evraklar: Fatura XML yükleyin.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Finansal Kiralama İse' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await screen.findByText('Kalem kaydedildi. Teşekkür ederiz.');
  expect(JSON.parse(uploadPost.mock.calls[0][1].get('veri'))).toMatchObject({ finansalKiralamaMi: true });
  expect(uploadPost.mock.calls[0][1].getAll('faturaXml')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'FK-1 düzenle' }));
  const kutu = screen.getByRole('checkbox', { name: 'Finansal Kiralama İse' });
  expect(kutu).toBeChecked();
  fireEvent.click(kutu);
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle' }));
  expect(screen.getByText('Eksik evraklar: Fatura XML yükleyin.')).toBeInTheDocument();
  expect(uploadPatch).not.toHaveBeenCalled();
});
