import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Page from './EvrakTalepSistemi';
import svc from '../../services/evrakTalepService';
import { useAuth } from '../../contexts/AuthContext';

jest.mock('../../components/Layout/LayoutWrapper', () => ({ children }) => children);
jest.mock('../../contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../components/common/ZenginMetinEditoru', () => ({ value, onChange, etiket, disabled }) => <textarea aria-label={etiket} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />);
jest.mock('../../services/evrakTalepService', () => ({ metinler: jest.fn(), listeler: jest.fn(), metinKaydet: jest.fn(), listeKaydet: jest.fn(), metinSil: jest.fn(), listeSil: jest.fn() }));
beforeEach(() => {
  jest.clearAllMocks(); useAuth.mockReturnValue({ user: { rol: 'kullanici' } });
  svc.metinler.mockResolvedValue([]); svc.listeler.mockResolvedValue([]);
});

test('isimlendirilmiş matbu metin kaydedilir', async () => {
  svc.metinKaydet.mockImplementation(async (body) => ({ ...body, _id: 'm1' }));
  render(<Page />); await waitFor(() => expect(screen.getByRole('button', { name: 'Yeni Metin' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText(/Metin adı/), { target: { value: 'Yeni Belge Metni' } });
  fireEvent.change(screen.getByLabelText('Matbu metin'), { target: { value: '<p>Sayın Yetkili</p>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(svc.metinKaydet).toHaveBeenCalledWith({ ad: 'Yeni Belge Metni', metin: '<p>Sayın Yetkili</p>' }));
  expect(await screen.findByText('Metin kaydedildi.')).toBeInTheDocument();
});

test('yeni evrak öbeği adlandırılıp satır eklenir ve sırası değiştirilir', async () => {
  svc.listeKaydet.mockImplementation(async (body) => ({ ...body, _id: 'g1' }));
  render(<Page />); await waitFor(() => expect(screen.getByRole('button', { name: 'Yeni Metin' })).toBeEnabled());
  fireEvent.click(screen.getByRole('tab', { name: 'Evrak Listeleri' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Yeni Evrak Listesi' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText(/Evrak listesi adı/), { target: { value: 'Yatırım Evrakları' } });
  fireEvent.click(screen.getByRole('button', { name: 'Satır Ekle' })); fireEvent.change(screen.getByLabelText('1. Evrak adı'), { target: { value: 'Birinci' } });
  fireEvent.click(screen.getByRole('button', { name: 'Satır Ekle' })); fireEvent.change(screen.getByLabelText('2. Evrak adı'), { target: { value: 'İkinci' } });
  fireEvent.click(screen.getByRole('button', { name: '2. evrakı yukarı taşı' }));
  expect(screen.getByLabelText('1. Evrak adı')).toHaveValue('İkinci');
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() => expect(svc.listeKaydet).toHaveBeenCalledWith(expect.objectContaining({ ad: 'Yatırım Evrakları', istenenEvraklar: [expect.objectContaining({ ad: 'İkinci' }), expect.objectContaining({ ad: 'Birinci' })] })));
});

test('salt okunur rol kayıtları görür ve düzenleme yapamaz', async () => {
  useAuth.mockReturnValue({ user: { rol: 'readonly' } }); svc.metinler.mockResolvedValue([{ _id: 'm1', ad: 'Kayıtlı metin', metin: 'İçerik' }]);
  render(<Page />); fireEvent.click(await screen.findByRole('button', { name: 'Kayıtlı metin' }));
  expect(screen.getByLabelText('Matbu metin')).toHaveValue('İçerik'); expect(screen.getByLabelText('Matbu metin')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Kaydet' })).not.toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Yeni Metin' })).not.toBeInTheDocument();
});
