import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import svc from '../../services/tesvikMakineService';
import { saveBlobResponse } from './helpers';
import GerceklesenIndir from './GerceklesenIndir';

jest.mock('../../services/tesvikMakineService', () => ({ gerceklesenIndir: jest.fn() }));
jest.mock('./helpers', () => ({ saveBlobResponse: jest.fn() }));
const props = { tesvikModel: 'Tesvik', tesvikId: 'belge', liste: 'local' };
beforeEach(() => jest.resetAllMocks());

test.each(['local', 'import', 'diger', 'bina', 'arazi'])('%s listesinin Excel ve evraklarını tek dosya indirir', async (liste) => {
  const response = { data: new Blob(['zip']), headers: { 'content-disposition': `attachment; filename="gerceklesen-${liste}-576169.zip"` } };
  svc.gerceklesenIndir.mockResolvedValue(response);
  render(<GerceklesenIndir {...props} liste={liste} />);
  fireEvent.click(screen.getByRole('button', { name: 'İndir (Excel ve Evraklar)' }));
  await waitFor(() => expect(saveBlobResponse).toHaveBeenCalledWith(response, `gerceklesen-${liste}-576169.zip`));
  expect(svc.gerceklesenIndir).toHaveBeenCalledWith('Tesvik', 'belge', liste, { signal: expect.any(AbortSignal) });
});

test('çift tıklama ikinci arşiv isteği başlatmaz; sunucu hatası gösterilir ve tekrar denenebilir', async () => {
  let reddet;
  svc.gerceklesenIndir.mockImplementationOnce(() => new Promise((resolve, reject) => { reddet = reject; }));
  render(<GerceklesenIndir {...props} />);
  const dugme = screen.getByRole('button', { name: 'İndir (Excel ve Evraklar)' });
  fireEvent.click(dugme); fireEvent.click(dugme);
  expect(svc.gerceklesenIndir).toHaveBeenCalledTimes(1);
  expect(dugme).toBeDisabled();
  await act(async () => reddet({ response: { data: { message: 'Beyanname PDF okunamadı.' } } }));
  expect(screen.getByRole('alert')).toHaveTextContent('Beyanname PDF okunamadı.');
  expect(saveBlobResponse).not.toHaveBeenCalled();
  expect(dugme).toBeEnabled();
  svc.gerceklesenIndir.mockResolvedValue({ data: new Blob(['zip']) });
  fireEvent.click(dugme);
  await waitFor(() => expect(saveBlobResponse).toHaveBeenCalledTimes(1));
});

test('firma veya liste değişince önceki indirme iptal edilir; eski yanıt dosya başlatmaz', async () => {
  let tamamla;
  svc.gerceklesenIndir.mockImplementationOnce(() => new Promise((resolve) => { tamamla = resolve; }));
  const { rerender } = render(<GerceklesenIndir {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'İndir (Excel ve Evraklar)' }));
  const { signal } = svc.gerceklesenIndir.mock.calls[0][3];
  rerender(<GerceklesenIndir {...props} tesvikId="baska-belge" liste="import" />);
  expect(signal.aborted).toBe(true);
  expect(screen.getByRole('button', { name: 'İndir (Excel ve Evraklar)' })).toBeEnabled();
  await act(async () => tamamla({ data: new Blob(['eski zip']) }));
  expect(saveBlobResponse).not.toHaveBeenCalled();
});
