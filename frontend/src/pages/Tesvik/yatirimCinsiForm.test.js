import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TesvikForm from './TesvikForm';
import YeniTesvikForm from '../YeniTesvik/YeniTesvikForm';
import api from '../../utils/axios';

jest.mock('../../utils/axios', () => ({ __esModule: true, default: { get: jest.fn(), put: jest.fn(), post: jest.fn() } }));
jest.mock('../../components/Layout/Header', () => () => null);
jest.mock('../../components/Layout/Sidebar', () => () => null);
jest.mock('../../components/EnhancedCitySelector.tsx', () => () => null);
jest.mock('../../components/NaceSuperSearch', () => () => null);
jest.mock('../../components/US97SuperSearch', () => () => null);
jest.mock('../../components/RevisionTimeline', () => () => <div>QA kayıtlı revizyon geçmişi</div>);

const firma = { _id: 'firma-1', firmaId: 'A000001', tamUnvan: 'Yatırım Cinsi Test Firması' };
const tipler = [
  { value: 'tevsi', label: 'Tevsi' }, { value: 'modernizasyon', label: 'Modernizasyon' },
  { value: 'komple_yeni', label: 'Komple Yeni Yatırım' }, { value: 'diger', label: 'Diğer' }
];
const sablon = { firmalar: [firma], yatirimTipleri: tipler, nextGmId: 'GM000001', nextTesvikId: 'YTB000001',
  u97Kodlari: [{ kod: '35.12', aciklama: 'QA Üretim' }] };
const kayit = () => ({
  _id: 'belge-1', gmId: 'GM000001', tesvikId: 'YTB000001', firma, yatirimciUnvan: firma.tamUnvan,
  belgeYonetimi: { belgeNo: '568289', belgeDurumu: 'onaylandi' }, kunyeBilgileri: {},
  yatirimBilgileri: { sCinsi1: 'tevsi', tCinsi2: 'modernizasyon', uCinsi3: 'tevsi', vCinsi4: 'Arşivdeki özel yatırım cinsi' },
  maliHesaplamalar: {}, istihdam: { mevcutKisi: 0, ilaveKisi: 0, toplamKisi: 0 },
  durumBilgileri: { genelDurum: 'onaylandi' }, destekUnsurlari: [], ozelSartlar: [],
  makineListeleri: { yerli: [], ithal: [] },
  urunler: [{ u97Kodu: '35.12', urunAdi: 'QA Üretim', mevcutKapasite: 0.25, ilaveKapasite: 1.5, toplamKapasite: 1.75, kapasiteBirimi: 'MW' }]
});
const yanit = (data) => ({ data: { success: true, data } });
const zamanlayiciKur = global.setTimeout;
let zamanlayicilar;
beforeEach(() => {
  jest.clearAllMocks(); zamanlayicilar = [];
  global.setTimeout = (fn, delay, ...args) => { const t = zamanlayiciKur(fn, delay, ...args); zamanlayicilar.push(t); return t; };
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  api.get.mockImplementation((url) => {
    if (url.endsWith('/templates')) return Promise.resolve(yanit(sablon));
    if (url.startsWith('/lookup/')) return Promise.resolve(yanit([]));
    if (url.endsWith('/belge-1')) return Promise.resolve(yanit(kayit()));
    return Promise.reject(new Error(`Beklenmeyen GET: ${url}`));
  });
  api.post.mockResolvedValue(yanit({ _id: 'belge-1' }));
  api.put.mockResolvedValue(yanit({ _id: 'belge-1' }));
});
afterEach(() => { cleanup(); zamanlayicilar.forEach(clearTimeout); global.setTimeout = zamanlayiciKur; jest.restoreAllMocks(); });

const formlar = [
  { ad: 'eski', endpoint: '/tesvik', Form: TesvikForm, ekle: /J-CNS Ekle/, konu: 'YATIRIMIN KONUSU (US97/NACE)' },
  { ad: 'yeni', endpoint: '/yeni-tesvik', Form: YeniTesvikForm, ekle: /CİNS Ekle/, konu: 'Yatırımın Konusu (Nace):' }
];
const sekmeler = ['KÜNYE VE YATIRIM BİLGİLERİ', 'YATIRIM CİNSİ', 'ÜRÜN BİLGİLERİ', 'FİNANSAL BİLGİLER', 'ÖZEL ŞARTLAR', 'DESTEK UNSURLARI', 'REVİZYON GEÇMİŞİ'];
function ac({ endpoint, Form }, edit = false) {
  render(<MemoryRouter initialEntries={[edit ? `${endpoint}/belge-1/duzenle` : `${endpoint}/yeni`]}><Routes>
    <Route path={`${endpoint}/yeni`} element={<Form />} />
    <Route path={`${endpoint}/:id/duzenle`} element={<Form />} />
  </Routes></MemoryRouter>);
}
const sekme = (name) => fireEvent.click(screen.getByRole('tab', { name, exact: true }));
const cinsBolumu = () => screen.getByRole('region', { name: 'Yatırım Cinsi', exact: true });
function sec(i, label) {
  fireEvent.mouseDown(within(cinsBolumu()).getAllByRole('combobox')[i]);
  fireEvent.click(screen.getByRole('option', { name: label, exact: true }));
}
function sonucBekle(endpoint, method, fields) {
  return waitFor(() => expect(api[method]).toHaveBeenCalledWith(endpoint, expect.objectContaining({ yatirimBilgileri: expect.objectContaining(fields) })));
}

test.each(formlar)('$ad teşvik eklerken cins sekmesi ayrı ve sıralıdır; en fazla dört alan ile ürün verisi kayıtta korunur', async (config) => {
  ac(config);
  await screen.findByRole('tab', { name: 'YATIRIM CİNSİ', exact: true });
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(sekmeler);
  expect(screen.queryByRole('region', { name: 'Yatırım Cinsi' })).not.toBeInTheDocument();
  expect(screen.getAllByText(config.konu, { exact: true }).length).toBeGreaterThan(0);
  expect(api.post).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'İleri', exact: true }));
  expect(screen.getByRole('tab', { name: 'YATIRIM CİNSİ', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect(within(cinsBolumu()).getAllByRole('combobox')).toHaveLength(1);
  sec(0, 'Tevsi');
  for (const [index, label] of [[1, 'Modernizasyon'], [2, 'Komple Yeni Yatırım'], [3, 'Diğer']]) {
    fireEvent.click(within(cinsBolumu()).getByRole('button', { name: config.ekle })); sec(index, label);
  }
  expect(within(cinsBolumu()).getAllByRole('combobox')).toHaveLength(4);
  expect(within(cinsBolumu()).queryByRole('button', { name: config.ekle })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '4. yatırım cinsini kaldır', exact: true }));
  expect(within(cinsBolumu()).getAllByRole('combobox')).toHaveLength(3);
  fireEvent.click(within(cinsBolumu()).getByRole('button', { name: config.ekle }));
  expect(within(cinsBolumu()).getAllByRole('combobox')[3]).not.toHaveTextContent('Diğer');
  sec(3, 'Diğer');

  fireEvent.click(screen.getByRole('button', { name: 'İleri', exact: true }));
  expect(screen.getByRole('tab', { name: 'ÜRÜN BİLGİLERİ', exact: true })).toHaveAttribute('aria-selected', 'true');
  fireEvent.change(screen.getByLabelText('Mevcut kapasite 1'), { target: { value: '0,125' } });
  fireEvent.blur(screen.getByLabelText('Mevcut kapasite 1'));
  fireEvent.change(screen.getByLabelText('İlave kapasite 1'), { target: { value: '4,5' } });
  fireEvent.blur(screen.getByLabelText('İlave kapasite 1'));
  fireEvent.click(screen.getByRole('button', { name: 'Geri', exact: true }));
  expect(within(cinsBolumu()).getAllByRole('combobox')[0]).toHaveTextContent('Tevsi');
  fireEvent.click(screen.getByRole('button', { name: 'Geri', exact: true }));
  expect(screen.queryByRole('region', { name: 'Yatırım Cinsi' })).not.toBeInTheDocument();
  sekme('ÜRÜN BİLGİLERİ');
  expect(screen.getByLabelText('Mevcut kapasite 1')).toHaveValue('0,125');
  expect(screen.getByLabelText('Toplam kapasite 1')).toHaveValue('4,625');
  for (const [tab, heading] of [['FİNANSAL BİLGİLER', /^Finansal Bilgiler/], ['ÖZEL ŞARTLAR', /^Özel Şartlar/], ['DESTEK UNSURLARI', /^Destek Unsurları/]]) {
    sekme(tab); expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
  }
  sekme('REVİZYON GEÇMİŞİ');
  expect(screen.getByText('Revizyon geçmişi sadece kaydedilmiş teşvikler için görüntülenebilir.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet', exact: true }));
  await sonucBekle(config.endpoint, 'post', { sCinsi1: 'tevsi', tCinsi2: 'modernizasyon', uCinsi3: 'komple_yeni', vCinsi4: 'diger' });
  expect(api.post.mock.calls[0][1].urunler[0]).toEqual(expect.objectContaining({ mevcutKapasite: 0.125, ilaveKapasite: 4.5, toplamKapasite: 4.625 }));
}, 20000);

test.each(formlar)('$ad teşvik düzenlenirken kayıtlı dört cins ve seçenek dışı arşiv değeri kaybolmaz', async (config) => {
  ac(config, true);
  await screen.findByRole('tab', { name: 'YATIRIM CİNSİ', exact: true }); sekme('YATIRIM CİNSİ');
  await waitFor(() => expect(within(cinsBolumu()).getAllByRole('combobox')).toHaveLength(4));
  const alanlar = within(cinsBolumu()).getAllByRole('combobox');
  expect(alanlar[0]).toHaveTextContent('Tevsi'); expect(alanlar[1]).toHaveTextContent('Modernizasyon');
  expect(alanlar[2]).toHaveTextContent('Tevsi'); expect(alanlar[3]).toHaveTextContent('Arşivdeki özel yatırım cinsi');
  sec(0, 'Komple Yeni Yatırım');
  sekme('ÜRÜN BİLGİLERİ'); expect(screen.getByLabelText('Toplam kapasite 1')).toHaveValue('1,75');
  sekme('REVİZYON GEÇMİŞİ'); expect(screen.getByText('QA kayıtlı revizyon geçmişi')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Güncelle', exact: true }));
  await sonucBekle(`${config.endpoint}/belge-1`, 'put', { sCinsi1: 'komple_yeni', tCinsi2: 'modernizasyon', uCinsi3: 'tevsi', vCinsi4: 'Arşivdeki özel yatırım cinsi' });
}, 15000);

test.each(formlar)('$ad teşvik kaydındaki doğrulama hatası gösterilir ve cins/ürün verisi yeniden denemede korunur', async (config) => {
  api.put.mockRejectedValueOnce({ response: { data: { errors: [{ msg: 'Yatırım cinsi kontrol edilmelidir' }] } } });
  ac(config, true);
  await screen.findByRole('tab', { name: 'YATIRIM CİNSİ', exact: true }); sekme('YATIRIM CİNSİ');
  await waitFor(() => expect(within(cinsBolumu()).getAllByRole('combobox')).toHaveLength(4));
  sec(0, 'Diğer');
  sekme('ÜRÜN BİLGİLERİ'); fireEvent.change(screen.getByLabelText('İlave kapasite 1'), { target: { value: '2,5' } }); fireEvent.blur(screen.getByLabelText('İlave kapasite 1'));
  sekme('REVİZYON GEÇMİŞİ'); fireEvent.click(screen.getByRole('button', { name: 'Güncelle', exact: true }));
  expect(await screen.findByText(/Yatırım cinsi kontrol edilmelidir/)).toBeInTheDocument();
  sekme('YATIRIM CİNSİ'); expect(within(cinsBolumu()).getAllByRole('combobox')[0]).toHaveTextContent('Diğer');
  expect(within(cinsBolumu()).getAllByRole('combobox')[3]).toHaveTextContent('Arşivdeki özel yatırım cinsi');
  sekme('ÜRÜN BİLGİLERİ'); expect(screen.getByLabelText('İlave kapasite 1')).toHaveValue('2,5');
  sekme('REVİZYON GEÇMİŞİ'); fireEvent.click(screen.getByRole('button', { name: 'Güncelle', exact: true }));
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
  expect(api.put.mock.calls[1][1].yatirimBilgileri).toEqual(expect.objectContaining({ sCinsi1: 'diger', vCinsi4: 'Arşivdeki özel yatırım cinsi' }));
  expect(api.put.mock.calls[1][1].urunler[0]).toEqual(expect.objectContaining({ mevcutKapasite: 0.25, ilaveKapasite: 2.5, toplamKapasite: 2.75 }));
}, 15000);
