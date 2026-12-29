import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FileUpload from './FileUpload';
import api from '../../utils/axios';

jest.mock('../../utils/axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

test('dosya yöneticisi arşivleri tarayıcının bildirdiği içerik türünden bağımsız seçip gönderir', async () => {
  api.post.mockResolvedValue({ data: { success: false } });
  render(<FileUpload open onClose={jest.fn()} />);
  const girdi = screen.getByLabelText('Yüklenecek dosyaları seçin');
  expect(girdi.accept).toContain('.zip');
  expect(girdi.accept).toContain('.rar');
  const files = [
    new File(['x'], 'Evrak.ZIP', { type: 'application/x-zip-compressed' }),
    new File(['y'], 'arşiv.rar', { type: 'application/octet-stream' }),
    new File(['z'], 'Ek.Rar', { type: 'application/rar' })
  ];
  fireEvent.change(girdi, { target: { files } });
  fireEvent.click(await screen.findByRole('button', { name: '3 Dosya Yükle' }));
  expect(api.post.mock.calls[0][0]).toBe('/files/upload');
  expect(api.post.mock.calls[0][1].getAll('files').map(f => f.name)).toEqual(files.map(f => f.name));
  expect(await screen.findByRole('button', { name: '3 Dosya Yükle' })).toBeEnabled();
});
