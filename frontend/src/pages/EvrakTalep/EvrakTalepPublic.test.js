import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Public from './EvrakTalepPublic';
import svc from '../../services/evrakTalepService';
import eskiSvc from '../../services/islemEvrakService';

jest.mock('../../services/evrakTalepService', () => ({ publicListe: jest.fn(), publicAc: jest.fn() }));
jest.mock('../../services/islemEvrakService', () => ({ publicBilgi: jest.fn(), publicYukle: jest.fn(), publicNedenKaydet: jest.fn(), publicMailEkiIndir: jest.fn(), publicOrnekIndir: jest.fn(), publicEkBelgeEkle: jest.fn(), publicEkBelgeSil: jest.fn() }));
const index = { firmaAdi: 'Firma A', takipId: 'TT-1', talepler: [
  { _id: 't1', talepNo: 1, talepTarihi: '2026-12-05T12:00:00Z', yeni: true, metin: 'İndekste olsa da gizli içerik' },
  { _id: 't2', talepNo: 2, talepTarihi: '2026-12-05T13:00:00Z', yeni: true }
] };
const detay = { uploadToken: 'child-1', metin: '<p>Sayın <b>Yetkili</b></p><script>kotu()</script>', ekler: [{ id: 'ek1', dosyaAdi: 'talimat.pdf', aciklama: 'İmzalı gönderin.', mimeType: 'application/pdf' }],
  firmaAdi: 'Firma A', istenenEvraklar: [{ id: 'e1', ad: 'Vergi Levhası' }], maxUploadMB: 100 };
const ac = () => render(<MemoryRouter initialEntries={['/evrak-talep/group-token']}><Routes><Route path="/evrak-talep/:token" element={<Public />} /></Routes></MemoryRouter>);
beforeEach(() => {
  jest.clearAllMocks(); svc.publicListe.mockResolvedValue(index); svc.publicAc.mockResolvedValue(detay); eskiSvc.publicBilgi.mockResolvedValue(detay);
});

test('başlangıçta yalnız numaralı tarihli talepler görünür; içerik ve yükleme açılmadan istenmez', async () => {
  ac(); await screen.findByText('Firma A');
  expect(screen.getAllByText('Yeni')).toHaveLength(2);
  expect(screen.queryByText(/İndekste olsa/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Vergi Levhası yükle')).not.toBeInTheDocument();
  expect(svc.publicAc).not.toHaveBeenCalled(); expect(eskiSvc.publicBilgi).not.toHaveBeenCalled();
  expect(screen.getByRole('img', { name: 'GM Planlama amblemi' })).toHaveAttribute('src', '/brandmark-20261123.png');
});

test('talep açılışı kaydedilir; yalnız o talebin Yeni işareti söner, metin ve ekler açılır', async () => {
  ac(); const dugme = await screen.findByRole('button', { name: /Talep No: 1/ }); fireEvent.click(dugme);
  const metin = await screen.findByRole('region', { name: 'Talep 1 metni' });
  expect(metin).toContainHTML('<b>Yetkili</b>'); expect(metin).not.toHaveTextContent('kotu()');
  expect(screen.queryByText('Gönderilen mail')).not.toBeInTheDocument();
  expect(svc.publicAc).toHaveBeenCalledWith('group-token', 't1', { signal: expect.any(AbortSignal) });
  expect(screen.getAllByText('Yeni')).toHaveLength(1);
  expect(await screen.findByLabelText('Vergi Levhası yükle')).toBeInTheDocument();
  expect(eskiSvc.publicBilgi).toHaveBeenCalledWith('child-1');
  expect(screen.getByText('İmzalı gönderin.')).toBeInTheDocument();
  fireEvent.click(dugme); await waitFor(() => expect(screen.queryByRole('region', { name: 'Talep 1 metni' })).not.toBeInTheDocument());
});

test('yeni görünüm bilgi notunu tek satırda ve dosyayı açılan talebin anahtarıyla gönderir', async () => {
  eskiSvc.publicNedenKaydet.mockResolvedValue({ message: 'Not kaydedildi.' }); eskiSvc.publicYukle.mockResolvedValue({ message: 'Yüklendi.' });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  const not = await screen.findByLabelText('Vergi Levhası bilgi notu');
  expect(not.tagName).toBe('INPUT'); expect(screen.queryByRole('button', { name: 'Yükleyemiyorum' })).not.toBeInTheDocument();
  fireEvent.change(not, { target: { value: 'Belge yarın eklenecek.' } }); fireEvent.click(screen.getByRole('button', { name: 'Notu Kaydet' }));
  await waitFor(() => expect(eskiSvc.publicNedenKaydet).toHaveBeenCalledWith('child-1', { istenenEvrakId: 'e1', neden: 'Belge yarın eklenecek.' }));
  await screen.findByText('Not kaydedildi.');
  fireEvent.change(screen.getByLabelText('Vergi Levhası yükle'), { target: { files: [new File(['pdf'], 'vergi.pdf')] } });
  await waitFor(() => expect(eskiSvc.publicYukle).toHaveBeenCalled());
  expect(eskiSvc.publicYukle.mock.calls[0][0]).toBe('child-1');
  expect(eskiSvc.publicYukle.mock.calls[0][1].get('istenenEvrakId')).toBe('e1');
});

test('açılmayan veya yetkisi kapanan talepte metin ve dosya alanları açılmaz', async () => {
  svc.publicAc.mockRejectedValue({ response: { data: { message: 'Bağlantı kapatılmış.' } } });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 2/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Bağlantı kapatılmış.');
  expect(screen.queryByLabelText('Vergi Levhası yükle')).not.toBeInTheDocument();
  expect(eskiSvc.publicBilgi).not.toHaveBeenCalled();
});

test('ek indirmesi açılan talebin dosya kimliği ve çocuk anahtarıyla yapılır', async () => {
  eskiSvc.publicMailEkiIndir.mockResolvedValue({ data: new Blob(['pdf']) });
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:ek'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
    const ekler = within(await screen.findByRole('region', { name: 'Talep 1 ekleri' }));
    fireEvent.click(ekler.getByRole('button', { name: 'İndir', exact: true }));
    await waitFor(() => expect(eskiSvc.publicMailEkiIndir).toHaveBeenCalledWith('child-1', 'ek1'));
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:ek'));
  } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; click.mockRestore(); }
});
