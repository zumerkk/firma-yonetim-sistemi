import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import BelgeTakipEvrakTalepleri from './BelgeTakipEvrakTalepleri';
import svc from '../../services/islemEvrakService';
import { useAuth } from '../../contexts/AuthContext';
import { MemoryRouter } from 'react-router-dom';
import YeniEvrakTalebiDialog from './YeniEvrakTalebiDialog';

jest.mock('../../contexts/AuthContext', () => ({ useAuth: jest.fn() }));

jest.mock('../../services/islemEvrakService', () => ({
  __esModule: true, default: { talepler: jest.fn(), turler: jest.fn(), talepOlustur: jest.fn(), talepSil: jest.fn() }
}));
// Talep ekranının kendisi bu testin konusu değil; hangi talebin açıldığını göstermesi yeter
jest.mock('./IslemEvrakTalepPaneli', () => ({ talepId, onKaldirildi }) => <div>Talep ekranı {talepId}<button onClick={() => onKaldirildi(talepId)}>Ayrıntıdan kaldırıldı</button></div>);

const firma = { _id: 'f1', tamUnvan: 'ÇINAR GIDA A.Ş.' };
const ac = (props = {}) => render(<MemoryRouter><BelgeTakipEvrakTalepleri dosyaTakipId="dt1" firma={firma} {...props} /></MemoryRouter>);

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.mockReturnValue({ user: { rol: 'kullanici' } });
  svc.talepler.mockResolvedValue({ data: [] });
});

test('bağlı eski talep kaldırma onayı listeden kaldırır ve salt okunur kullanıcıya sunulmaz', async () => {
  const kayit = { _id: 'it1', islemTuruAdi: 'İptal edilecek eski talep', durum: 'taslak', istenenSayisi: 1, gelenSayisi: 0 };
  let kayitlar = [kayit];
  svc.talepler.mockImplementation(async () => ({ data: kayitlar }));
  svc.talepSil.mockImplementation(async () => { kayitlar = []; });
  const { unmount } = ac();
  fireEvent.click(await screen.findByRole('button', { name: 'Talebi sil' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Evrak Talebini Kaldır' })).getByRole('button', { name: 'Vazgeç' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()); expect(svc.talepSil).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Talebi sil' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Evrak Talebini Kaldır' })).getByRole('button', { name: 'Talebi Kaldır' }));
  await screen.findByText('Bu talepten açılmış evrak talebi yok.'); expect(svc.talepSil).toHaveBeenCalledWith('it1');
  unmount(); kayitlar = [kayit]; useAuth.mockReturnValue({ user: { rol: 'readonly' } });
  ac();
  await screen.findByText('İptal edilecek eski talep'); expect(screen.queryByRole('button', { name: 'Talebi sil' })).not.toBeInTheDocument();
});

test('eski ayrıntıdan kaldırılan talep penceresi kapanır ve bağlı liste yenilenir', async () => {
  const kayit = { _id: 'it1', islemTuruAdi: 'Ayrıntıda kaldırılacak', durum: 'taslak', istenenSayisi: 1, gelenSayisi: 0 };
  svc.talepler.mockResolvedValueOnce({ data: [kayit] }).mockResolvedValue({ data: [] });
  ac();
  fireEvent.click(await screen.findByRole('button', { name: /Ayrıntıda kaldırılacak/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ayrıntıdan kaldırıldı' }));
  await screen.findByText('Bu talepten açılmış evrak talebi yok.');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('Firma Maili yeni kayıt açmaz; aynı talebin yeni Evrak Talep sekmesine yönlendirir', async () => {
  ac();
  expect(await screen.findByText('Bu talepten açılmış evrak talebi yok.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yeni Evrak Talebi' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Bu Talebin Evrak Talep Sekmesini Aç' })).toHaveAttribute('href', '/dosya-takip/dt1?sekme=evrak-talep');
  expect(svc.talepOlustur).not.toHaveBeenCalled();
  expect(svc.turler).not.toHaveBeenCalled();
});

test('eski oluşturma penceresi doğrudan açılsa bile kayıt veya arama yapmaz', () => {
  const onClose = jest.fn(); const onOlustu = jest.fn();
  render(<MemoryRouter><YeniEvrakTalebiDialog open onClose={onClose} onOlustu={onOlustu} dosyaTakipId="dt/özel" /></MemoryRouter>);
  expect(screen.queryByRole('button', { name: 'Talebi Oluştur' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Bu Talebin Evrak Talep Sekmesini Aç' })).toHaveAttribute('href', '/dosya-takip/dt%2F%C3%B6zel?sekme=evrak-talep');
  fireEvent.click(screen.getByRole('button', { name: 'Kapat' })); expect(onClose).toHaveBeenCalledTimes(1);
  expect(svc.talepOlustur).not.toHaveBeenCalled();
  expect(svc.turler).not.toHaveBeenCalled(); expect(onOlustu).not.toHaveBeenCalled();
});

test('firmasız eski bölüm de yeni talep penceresi açmak yerine doğru sekmeye yönlendirir', async () => {
  ac({ firma: null }); await screen.findByText('Bu talepten açılmış evrak talebi yok.');
  expect(screen.getByRole('link', { name: 'Bu Talebin Evrak Talep Sekmesini Aç' })).toHaveAttribute('href', '/dosya-takip/dt1?sekme=evrak-talep');
  expect(screen.queryByRole('button', { name: 'Yeni Evrak Talebi' })).not.toBeInTheDocument();
});
