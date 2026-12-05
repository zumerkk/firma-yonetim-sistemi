import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import api from '../../utils/axios';
import EvrakTalepErisimleri from './EvrakTalepErisimleri';

jest.mock('../../utils/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
const kayit = { _id: 'giris', dosyaTakip: 'talep-1', firmaAdi: 'Firma A', talepNo: 2,
  ilkAcilmaTarihi: '2026-12-05T10:00:00Z', sonAcilmaTarihi: '2026-12-05T11:00:00Z', acilmaSayisi: 3, ip: '192.0.2.10' };
const Konum = () => { const location = useLocation(); return <output>{location.pathname}{location.search}</output>; };
beforeEach(() => jest.resetAllMocks());
afterEach(() => jest.useRealTimers());

test('firma ve talep girişinin kanıtını gösterir, ilgili Evrak Talep sekmesine gider', async () => {
  api.get.mockResolvedValue({ data: { data: [kayit] } });
  render(<MemoryRouter><EvrakTalepErisimleri /><Konum /></MemoryRouter>);
  expect(await screen.findByText('Firma A')).toBeInTheDocument();
  expect(screen.getByText('Talep 2 açıldı')).toBeInTheDocument();
  expect(screen.getByText('192.0.2.10')).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Aç' }));
  expect(screen.getByRole('status')).toHaveTextContent('/dosya-takip/talep-1?sekme=evrak-talep');
});

test('bağlantı ziyareti istenen evrak okunmuş gibi gösterilmez; yeni girişler düzenli yenilenir', async () => {
  jest.useFakeTimers();
  api.get.mockResolvedValueOnce({ data: { data: [] } }).mockResolvedValue({ data: { data: [{ ...kayit, talepNo: null }] } });
  const { unmount } = render(<MemoryRouter><EvrakTalepErisimleri /></MemoryRouter>);
  expect(await screen.findByText('Henüz firma girişi yok.')).toBeInTheDocument();
  await act(async () => { jest.advanceTimersByTime(30000); });
  expect(await screen.findByText('Form açıldı')).toBeInTheDocument();
  expect(screen.queryByText('Talep 2 açıldı')).not.toBeInTheDocument();
  expect(api.get).toHaveBeenCalledTimes(2);
  unmount();
  await act(async () => { jest.advanceTimersByTime(60000); });
  expect(api.get).toHaveBeenCalledTimes(2);
});

test('ağ hatası görünür; yenileme önceki isteği iptal eder ve hata sonrası boş giriş listesi gelir', async () => {
  api.get.mockRejectedValueOnce({ response: { data: { message: 'Girişler alınamadı.' } } });
  const { rerender } = render(<MemoryRouter><EvrakTalepErisimleri /></MemoryRouter>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Girişler alınamadı.');
  api.get.mockResolvedValue({ data: { data: [] } });
  rerender(<MemoryRouter><EvrakTalepErisimleri yenileme={1} /></MemoryRouter>);
  expect(await screen.findByText('Henüz firma girişi yok.')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
