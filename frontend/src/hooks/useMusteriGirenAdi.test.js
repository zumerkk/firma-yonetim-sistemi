import React from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import useMusteriGirenAdi from './useMusteriGirenAdi';

const IsimAlani = ({ token }) => {
  const [giren, setGiren, gireniKaydet] = useMusteriGirenAdi(token);
  return <>
    <label>Adınız Soyadınız<input value={giren} onChange={(e) => setGiren(e.target.value)} /></label>
    <button onClick={gireniKaydet}>Başarılı kaydı hatırla</button>
  </>;
};

const adiGir = (ad) => fireEvent.change(screen.getByLabelText('Adınız Soyadınız'), { target: { value: ad } });

beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

test('başarılı kaydın adı aynı müşteri bağlantısında hatırlanır, başka firmaya aktarılmaz', () => {
  localStorage.setItem('musteriBelge.giren', 'Cahit ağar');
  const { unmount: ilkiniKapat } = render(<IsimAlani token="firma/a?müşteri" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('');
  adiGir('Birinci Firma Yetkilisi');
  fireEvent.click(screen.getByRole('button', { name: 'Başarılı kaydı hatırla' }));
  ilkiniKapat();

  const { unmount: ayniFirmayiKapat } = render(<IsimAlani token="firma/a?müşteri" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('Birinci Firma Yetkilisi');
  ayniFirmayiKapat();

  const { unmount: baskaFirmayiKapat } = render(<IsimAlani token="firma-b" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('');
  adiGir('İkinci Firma Yetkilisi');
  fireEvent.click(screen.getByRole('button', { name: 'Başarılı kaydı hatırla' }));
  baskaFirmayiKapat();

  render(<IsimAlani token="firma/a?müşteri" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('Birinci Firma Yetkilisi');
});

test('kaydedilmeyen taslak yeni açılışa ve doğrudan değişen müşteri bağlantısına taşınmaz', () => {
  const { rerender, unmount } = render(<IsimAlani token="firma-a" />);
  adiGir('Kaydedilmeyen Yetkili');
  rerender(<IsimAlani token="firma-b" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('');
  unmount();

  render(<IsimAlani token="firma-a" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('');
});

test('bağlantı değiştiğinde önceki kayıt yanıtı yalnız önceki firmanın adını hatırlar', () => {
  const { result, rerender, unmount } = renderHook(({ token }) => useMusteriGirenAdi(token), {
    initialProps: { token: 'firma-a' }
  });
  act(() => result.current[1]('Birinci Firma Yetkilisi'));
  const oncekiKaydiHatirla = result.current[2];
  rerender({ token: 'firma-b' });
  act(() => result.current[1]('İkinci Firma Taslağı'));
  act(() => oncekiKaydiHatirla());
  expect(result.current[0]).toBe('İkinci Firma Taslağı');
  unmount();

  const { unmount: baskaFirmayiKapat } = render(<IsimAlani token="firma-b" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('');
  baskaFirmayiKapat();
  render(<IsimAlani token="firma-a" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('Birinci Firma Yetkilisi');
});

test('tarayıcı depolaması kapalıyken isim girilir ve başarılı kayıt akışı hata vermez', () => {
  for (const metod of ['getItem', 'setItem', 'removeItem']) {
    jest.spyOn(Storage.prototype, metod).mockImplementation(() => { throw new Error('Depolama kapalı'); });
  }
  render(<IsimAlani token="firma-a" />);
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('');
  adiGir('Yeni Yetkili');
  fireEvent.click(screen.getByRole('button', { name: 'Başarılı kaydı hatırla' }));
  expect(screen.getByLabelText('Adınız Soyadınız')).toHaveValue('Yeni Yetkili');
});

test.each([undefined, null, '', '   '])('müşteri bağlantısı yokken (%s) ortak veya belirsiz kapsamda isim saklanmaz', (token) => {
  const oku = jest.spyOn(Storage.prototype, 'getItem');
  const kaydet = jest.spyOn(Storage.prototype, 'setItem');
  render(<IsimAlani token={token} />);
  adiGir('Personel');
  fireEvent.click(screen.getByRole('button', { name: 'Başarılı kaydı hatırla' }));
  expect(oku).not.toHaveBeenCalled();
  expect(kaydet).not.toHaveBeenCalled();
});
