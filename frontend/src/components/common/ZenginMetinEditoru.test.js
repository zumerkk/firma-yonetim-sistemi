/* eslint-disable testing-library/no-node-access -- contentEditable input, DOM identity and caret behavior require direct DOM access. */
import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ZenginMetinEditoru from './ZenginMetinEditoru';

const metin = (html) => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.replace(/\u00a0/g, ' ');
const satirliMetin = (html) => {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return doc.body.textContent.replace(/\u00a0/g, ' ');
};

function YankiliEditor({ baslangic = '', anlik = true, onAnlik = () => {}, onKayit = () => {} }) {
  const [value, setValue] = useState(baslangic);
  return <ZenginMetinEditoru etiket="Metin" value={value}
    onDuzenleme={anlik ? (html) => { onAnlik(html); setValue(html); } : undefined}
    onChange={(html) => { onKayit(html); setValue(html); }} />;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => { act(() => jest.runOnlyPendingTimers()); jest.useRealTimers(); });

test('anlık değer geri döndüğünde boşluk ve ampersand kaçışları çoğalmaz; DOM ve imleç korunur', () => {
  const onAnlik = jest.fn(); const onKayit = jest.fn();
  render(<YankiliEditor onAnlik={onAnlik} onKayit={onKayit} />);
  const editor = screen.getByRole('textbox', { name: 'Metin' });
  editor.innerHTML = 'A&nbsp;B &amp; C';
  const yazilanDugum = editor.firstChild;
  const range = document.createRange(); range.setStart(yazilanDugum, 2); range.collapse(true);
  const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  fireEvent.input(editor);
  expect(editor.firstChild).toBe(yazilanDugum);
  expect(selection.anchorNode).toBe(yazilanDugum); expect(selection.anchorOffset).toBe(2);
  expect(editor).toHaveTextContent('A B & C');
  expect(metin(onAnlik.mock.calls[0][0])).toBe('A B & C');
  expect(onKayit).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(250));
  expect(onKayit).toHaveBeenCalledTimes(1);
  expect(metin(onKayit.mock.calls[0][0])).toBe('A B & C');
  expect(editor.firstChild).toBe(yazilanDugum);
});

test('arka arkaya yazarken yalnız son içerik gecikmeli iletilir ve blur kaydı bekletmez', () => {
  const onKayit = jest.fn(); const onAnlik = jest.fn();
  render(<YankiliEditor onKayit={onKayit} onAnlik={onAnlik} />);
  const editor = screen.getByRole('textbox', { name: 'Metin' });
  editor.innerHTML = 'A&nbsp;'; fireEvent.input(editor);
  act(() => jest.advanceTimersByTime(100));
  editor.innerHTML = 'A&nbsp;&amp;&nbsp;B'; fireEvent.input(editor);
  act(() => jest.advanceTimersByTime(100)); expect(onKayit).not.toHaveBeenCalled();
  fireEvent.blur(editor);
  expect(onKayit).toHaveBeenCalledTimes(1); expect(metin(onKayit.mock.calls[0][0])).toBe('A & B');
  act(() => jest.advanceTimersByTime(500)); expect(onKayit).toHaveBeenCalledTimes(1);
  expect(onAnlik).toHaveBeenCalledTimes(2);
});

test('etiketsiz editör çıktısı kaydedilip yeniden açıldığında karakterler ve düz etiket yazısı korunur', () => {
  const onKayit = jest.fn();
  const { unmount } = render(<YankiliEditor anlik={false} onKayit={onKayit} />);
  const editor = screen.getByRole('textbox', { name: 'Metin' });
  editor.textContent = 'A <img src=x onerror=calis()> & B'; fireEvent.input(editor);
  act(() => jest.advanceTimersByTime(250));
  const kaydedilen = onKayit.mock.calls[0][0];
  expect(metin(kaydedilen)).toBe('A <img src=x onerror=calis()> & B');
  unmount();
  render(<ZenginMetinEditoru etiket="Yeniden açılan metin" value={kaydedilen} onChange={() => {}} />);
  const yeniden = screen.getByRole('textbox', { name: 'Yeniden açılan metin' });
  expect(yeniden).toHaveTextContent('A <img src=x onerror=calis()> & B');
  expect(yeniden.querySelector('img, script, [onerror]')).toBeNull();
});

test('gerçek dış şablon değişikliği uygulanır; biçim korunur ve tehlikeli HTML temizlenir', () => {
  const onChange = jest.fn();
  const { rerender } = render(<ZenginMetinEditoru etiket="Metin" value="Önceki metin" onChange={onChange} />);
  const editor = screen.getByRole('textbox', { name: 'Metin' });
  rerender(<ZenginMetinEditoru etiket="Metin" value={'<p>Yeni <b>şablon</b> &amp; ek</p><script>calis()</script><img src=x onerror=calis()>'} onChange={onChange} />);
  expect(editor).toHaveTextContent('Yeni şablon & ek'); expect(editor).toContainHTML('<b>şablon</b>');
  expect(editor.querySelector('script, img, [onerror]')).toBeNull();
  act(() => jest.advanceTimersByTime(500)); expect(onChange).not.toHaveBeenCalled();
});

test('eski yalnız onChange kullanan tüketici düz metin, gerçek biçim ve literal entity yazısını saklar', () => {
  const onKayit = jest.fn();
  render(<YankiliEditor anlik={false} onKayit={onKayit} />);
  const editor = screen.getByRole('textbox', { name: 'Metin' });
  editor.innerHTML = '<p>Sayın <b>Yetkili</b> &amp; ortak</p>'; fireEvent.input(editor);
  act(() => jest.advanceTimersByTime(250));
  expect(editor).toContainHTML('<b>Yetkili</b>'); expect(metin(onKayit.mock.calls[0][0])).toBe('Sayın Yetkili & ortak');
  editor.textContent = 'Kullanıcının yazdığı &nbsp; ve <örnek>'; fireEvent.input(editor);
  act(() => jest.advanceTimersByTime(250));
  expect(metin(onKayit.mock.calls[1][0])).toBe('Kullanıcının yazdığı &nbsp; ve <örnek>');
  expect(editor).toHaveTextContent('Kullanıcının yazdığı &nbsp; ve <örnek>');
});

test('düz metin yapıştırmada boşluklar, satırlar ve literal işaretler kayıt ve yeniden açmada korunur', () => {
  const onKayit = jest.fn(); const execCommand = document.execCommand;
  const { unmount } = render(<YankiliEditor onKayit={onKayit} />);
  const editor = screen.getByRole('textbox', { name: 'Metin' });
  document.execCommand = jest.fn((komut, _goster, html) => {
    if (komut === 'insertHTML') editor.insertAdjacentHTML('beforeend', html);
    return true;
  });
  const duz = '  Başlık & Ortak <örnek> &nbsp;  \n\tİkinci  satır  ';
  const beklenen = '  Başlık & Ortak <örnek> &nbsp;  \n    İkinci  satır  ';
  try {
    fireEvent.paste(editor, { clipboardData: { getData: (tur) => tur === 'text/plain' ? duz : '' } });
    expect(document.execCommand).toHaveBeenCalledTimes(1);
    expect(satirliMetin(editor.innerHTML)).toBe(beklenen);
    expect(onKayit).toHaveBeenCalledTimes(1);
    const kaydedilen = onKayit.mock.calls[0][0];
    expect(satirliMetin(kaydedilen)).toBe(beklenen);
    expect(editor.querySelector('img, script, [onerror]')).toBeNull();
    act(() => jest.advanceTimersByTime(250)); expect(onKayit).toHaveBeenCalledTimes(1);
    unmount();
    render(<ZenginMetinEditoru etiket="Yapıştırılan kayıt" value={kaydedilen} onChange={() => {}} />);
    expect(satirliMetin(screen.getByRole('textbox', { name: 'Yapıştırılan kayıt' }).innerHTML)).toBe(beklenen);
  } finally { document.execCommand = execCommand; }
});

test('biçimli HTML yapıştırmada kalın metin korunur, etkin içerik ve tehlikeli bağlantılar temizlenir', () => {
  const onKayit = jest.fn(); const execCommand = document.execCommand;
  render(<YankiliEditor onKayit={onKayit} />);
  const editor = screen.getByRole('textbox', { name: 'Metin' });
  document.execCommand = jest.fn((komut, _goster, html) => {
    if (komut === 'insertHTML') editor.insertAdjacentHTML('beforeend', html);
    return true;
  });
  const html = '<p>Sayın <b>Yetkili</b> &amp; ortak</p><script>calis()</script><img src=x onerror="calis()"><a href="javascript:calis()" onclick="calis()">Bağlantı</a>';
  try {
    fireEvent.paste(editor, { clipboardData: { getData: (tur) => tur === 'text/html' ? html : 'İkincil düz metin' } });
    expect(editor).toContainHTML('<b>Yetkili</b>'); expect(editor).toHaveTextContent('Sayın Yetkili & ortak');
    expect(editor.querySelector('script, img, [onerror], [onclick], [href^="javascript:"]')).toBeNull();
    expect(onKayit).toHaveBeenCalledTimes(1);
    const doc = new DOMParser().parseFromString(onKayit.mock.calls[0][0], 'text/html');
    expect(doc.querySelector('script, img, [onerror], [onclick], [href^="javascript:"]')).toBeNull();
    expect(metin(onKayit.mock.calls[0][0])).toBe('Sayın Yetkili & ortakBağlantı');
  } finally { document.execCommand = execCommand; }
});
