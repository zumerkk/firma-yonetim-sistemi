import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Liste from './IslemEvrakList';
import svc from '../../services/islemEvrakService';

jest.mock('../../components/Layout/LayoutWrapper', () => ({ children }) => <div>{children}</div>);
jest.mock('../../services/islemEvrakService', () => ({ talepler: jest.fn(), talepOlustur: jest.fn() }));
const ac = () => render(<MemoryRouter initialEntries={['/islem-evrak']}><Routes>
  <Route path="/islem-evrak" element={<Liste />} />
  <Route path="/dosya-takip/liste" element={<div>Talep Takip listesi açıldı</div>} />
  <Route path="/islem-evrak/eski1" element={<div>Eski talebin ayrıntıları açıldı</div>} />
</Routes></MemoryRouter>);
beforeEach(() => jest.clearAllMocks());

test('eski listede yeni talep açma yoktur ve Talep Takip yönlendirmesi çalışır', async () => {
  svc.talepler.mockResolvedValue({ data: [] }); ac();
  await screen.findByText('Bu alanda kayıtlı eski evrak talebi bulunmuyor.');
  expect(screen.queryByRole('button', { name: 'Yeni Talep' })).not.toBeInTheDocument();
  expect(svc.talepOlustur).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('link', { name: 'Talep Takip’e Git' }));
  expect(await screen.findByText('Talep Takip listesi açıldı')).toBeInTheDocument();
});

test('mevcut eski kayıtlar görüntülenmeye devam eder', async () => {
  svc.talepler.mockResolvedValue({ data: [{ _id: 'eski1', firmaAdi: 'Eski Firma', islemTuruAdi: 'Önceden Açılmış Talep', durum: 'taslak', gelenSayisi: 1, istenenSayisi: 2 }] });
  ac(); fireEvent.click(await screen.findByText('Eski Firma'));
  expect(await screen.findByText('Eski talebin ayrıntıları açıldı')).toBeInTheDocument();
  expect(svc.talepOlustur).not.toHaveBeenCalled();
});
