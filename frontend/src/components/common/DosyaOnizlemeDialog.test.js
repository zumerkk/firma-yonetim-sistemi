/* eslint-disable testing-library/no-node-access -- Security assertions inspect forbidden active elements with no accessible role. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useMediaQuery } from '@mui/material';
import DosyaOnizlemeDialog, { onizlemeTuru } from './DosyaOnizlemeDialog';
import { blobVerisi, pdfKutuphaneAl } from '../../utils/pdfOnizleme';
import { officeOnizlemeHazirla } from '../../utils/officeOnizleme';

jest.mock('@mui/material', () => ({ ...jest.requireActual('@mui/material'), useMediaQuery: jest.fn() }));
jest.mock('../../utils/pdfOnizleme', () => ({
  pdfVarlikYolu: '/pdfjs/test/',
  pdfKutuphaneAl: jest.fn(),
  blobVerisi: jest.fn(async () => new Uint8Array([37, 80, 68, 70]))
}));
jest.mock('../../utils/officeOnizleme', () => ({ officeOnizlemeHazirla: jest.fn() }));

const createObjectURL = URL.createObjectURL;
const revokeObjectURL = URL.revokeObjectURL;
let sayfa;
let destroy;
let getDocument;
let anchorClick;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  useMediaQuery.mockReturnValue(false);
  URL.createObjectURL = jest.fn(() => 'blob:yerel-evrak');
  URL.revokeObjectURL = jest.fn();
  anchorClick = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({});
  sayfa = {
    getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }),
    render: jest.fn(() => ({ promise: Promise.resolve(), cancel: jest.fn() }))
  };
  destroy = jest.fn(async () => {});
  getDocument = jest.fn(() => ({
    promise: Promise.resolve({ numPages: 2, getPage: jest.fn(async () => sayfa) }), destroy
  }));
  pdfKutuphaneAl.mockResolvedValue({ getDocument });
  blobVerisi.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
});

afterEach(() => {
  jest.restoreAllMocks();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});

test('PDF yetkili yükleyiciden alınır, canvas sayfaları gezinilir ve kapatılınca kaynaklar bırakılır', async () => {
  const dosya = { ad: 'Başvuru.pdf', mimeType: 'application/pdf', yukle: jest.fn(async () => ({ data: new Blob(['%PDF'], { type: 'application/pdf' }) })) };
  const { rerender } = render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  expect(await screen.findByText('Sayfa 1 / 2')).toBeInTheDocument();
  await waitFor(() => expect(sayfa.render).toHaveBeenCalled());
  expect(dosya.yukle).toHaveBeenCalledWith(expect.any(AbortSignal), false);
  expect(getDocument).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.any(Uint8Array), isEvalSupported: false,
    cMapUrl: '/pdfjs/test/cmaps/', standardFontDataUrl: '/pdfjs/test/standard_fonts/'
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Sonraki' }));
  expect(await screen.findByText('Sayfa 2 / 2')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sonraki' })).toBeDisabled();
  rerender(<DosyaOnizlemeDialog dosya={null} onClose={() => {}} />);
  await waitFor(() => expect(destroy).toHaveBeenCalled());
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:yerel-evrak');
  expect(dosya.yukle.mock.calls[0][0].aborted).toBe(true);
});

test('PDF sayfaları alt alta çizilir; en alta kaydırınca sayaç son sayfayı gösterir', async () => {
  const getPage = jest.fn(async () => sayfa);
  getDocument.mockImplementation(() => ({ promise: Promise.resolve({ numPages: 3, getPage }), destroy }));
  const dosya = { ad: 'Uzun.pdf', mimeType: 'application/pdf', yukle: jest.fn(async () => new Blob(['%PDF'], { type: 'application/pdf' })) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  expect(await screen.findByText('Sayfa 1 / 3')).toBeInTheDocument();
  expect(await screen.findAllByRole('img', { name: /^PDF sayfa \d$/ })).toHaveLength(3);
  await waitFor(() => expect(sayfa.render).toHaveBeenCalledTimes(3));
  [1, 2, 3].forEach((no) => expect(getPage).toHaveBeenCalledWith(no));
  expect(screen.getByText('2. sayfa')).toBeInTheDocument();
  expect(screen.getByText('Belgenin sonu · 3 sayfa')).toBeInTheDocument();
  expect(screen.getByText('Sonraki sayfalar için aşağı kaydırın')).toBeInTheDocument();

  const alan = screen.getByRole('region', { name: 'PDF sayfaları' });
  Object.defineProperty(alan, 'clientHeight', { configurable: true, value: 500 });
  Object.defineProperty(alan, 'scrollHeight', { configurable: true, value: 1500 });
  alan.scrollTop = 1000;
  fireEvent.scroll(alan);
  expect(await screen.findByText('Sayfa 3 / 3')).toBeInTheDocument();
  expect(screen.queryByText('Sonraki sayfalar için aşağı kaydırın')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sonraki' })).toBeDisabled();
});

test('görsel mobilde tam ekran diyalogda gösterilir; indirme kendiliğinden başlamaz', async () => {
  useMediaQuery.mockReturnValue(true);
  const dosya = { ad: 'Fatura.png', mimeType: 'image/png', yukle: jest.fn(async () => ({ data: new Blob(['png'], { type: 'image/png' }) })) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  const img = await screen.findByRole('img', { name: 'Fatura.png' });
  expect(img).toHaveAttribute('src', 'blob:yerel-evrak');
  expect(screen.getByRole('dialog')).toHaveClass('MuiDialog-paperFullScreen');
  expect(anchorClick).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'İndir' }));
  expect(anchorClick).toHaveBeenCalledTimes(1);
  expect(dosya.yukle).toHaveBeenCalledTimes(1);
});

test('eski DOC dış sağlayıcıya gönderilmez; sadece açık İndir eylemi dosyayı alır', async () => {
  const dosya = { ad: 'Eski belge.doc', mimeType: 'application/msword', yukle: jest.fn(async () => new Blob(['doc'])) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  expect(await screen.findByText(/Bu dosya türü uygulama içinde görüntülenemiyor/)).toBeInTheDocument();
  expect(dosya.yukle).not.toHaveBeenCalled();
  expect(pdfKutuphaneAl).not.toHaveBeenCalled();
  expect(document.querySelector('iframe')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'İndir' }));
  await waitFor(() => expect(anchorClick).toHaveBeenCalledTimes(1));
  expect(dosya.yukle).toHaveBeenCalledWith(expect.any(AbortSignal), true);
});

test('DOCX metni ve tabloları aynı diyalogda açılır, özgün dosya önizleme verisinden indirilir', async () => {
  const blob = new Blob(['docx'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  officeOnizlemeHazirla.mockResolvedValue({ tur: 'docx', html: '<p><strong>Proje Künyesi</strong></p><table><tr><td>Köprülü Vinç</td><td>4</td></tr></table>' });
  const dosya = { ad: 'Proje_Künyesi.docx', mimeType: blob.type, yukle: jest.fn(async () => blob) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  const icerik = await screen.findByRole('region', { name: 'Word belgesi' });
  expect(icerik).toHaveTextContent('Proje Künyesi'); expect(icerik).toHaveTextContent('Köprülü Vinç');
  expect(screen.getByRole('table')).toBeInTheDocument();
  expect(officeOnizlemeHazirla).toHaveBeenCalledWith(blob, 'docx', { signal: expect.any(AbortSignal) });
  expect(document.querySelector('iframe')).toBeNull(); expect(anchorClick).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'İndir' }));
  expect(anchorClick.mock.instances[0].download).toBe('Proje_Künyesi.docx');
  expect(dosya.yukle).toHaveBeenCalledTimes(1);
});

test.each([
  ['Makine.xls', 'application/vnd.ms-excel'],
  ['Makine.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
])('%s hücreleri metin olarak gösterilir ve çalışma sayfaları değiştirilebilir', async (ad, mimeType) => {
  const blob = new Blob(['excel'], { type: mimeType });
  officeOnizlemeHazirla.mockResolvedValue({ tur: 'excel', sinirli: true, sayfalar: [
    { ad: 'Finansman', sutunlar: ['A', 'B'], satirlar: [{ no: 1, degerler: ['Köprülü Vinç', '1.234.567,00'] }, { no: 2, degerler: ['<img src=x onerror=calis()>', 'https://example.test/'] }] },
    { ad: 'İkinci Sayfa', sutunlar: ['A'], satirlar: [{ no: 1, degerler: ['İkinci sayfa içeriği'] }] }
  ] });
  render(<DosyaOnizlemeDialog dosya={{ ad, mimeType, yukle: jest.fn(async () => blob) }} onClose={() => {}} />);
  const tablo = await screen.findByRole('table', { name: 'Finansman Excel önizlemesi' });
  expect(tablo).toHaveTextContent('Köprülü Vinç'); expect(tablo).toHaveTextContent('1.234.567,00');
  expect(tablo).toHaveTextContent('<img src=x onerror=calis()>');
  expect(document.querySelector('img, iframe, a')).toBeNull();
  expect(screen.getByText(/Önizleme en fazla 20 çalışma sayfası/)).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Çalışma Sayfası' }));
  fireEvent.click(screen.getByRole('option', { name: 'İkinci Sayfa' }));
  expect(screen.getByRole('table', { name: 'İkinci Sayfa Excel önizlemesi' })).toHaveTextContent('İkinci sayfa içeriği');
  expect(screen.queryByRole('table', { name: 'Finansman Excel önizlemesi' })).not.toBeInTheDocument();
  expect(anchorClick).not.toHaveBeenCalled();
});

test('Office önizlemesi çözümlenemese de alınan özgün dosya indirme için kalır', async () => {
  officeOnizlemeHazirla.mockRejectedValue(new Error('Belge parola korumalı olabilir.'));
  const dosya = { ad: 'Korumalı.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', yukle: jest.fn(async () => new Blob(['excel'])) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  await screen.findByText('Belge parola korumalı olabilir.');
  fireEvent.click(screen.getByRole('button', { name: 'İndir' }));
  expect(anchorClick).toHaveBeenCalledTimes(1); expect(dosya.yukle).toHaveBeenCalledTimes(1);
});

test('eski Office çözümlemesi geç biterse yeni dosyanın önizlemesini değiştirmez', async () => {
  let bitir;
  officeOnizlemeHazirla.mockImplementation(() => new Promise((resolve) => { bitir = resolve; }));
  const eski = { ad: 'Eski.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', yukle: jest.fn(async () => new Blob(['word'])) };
  const yeni = { ad: 'Yeni.png', mimeType: 'image/png', yukle: jest.fn(async () => new Blob(['png'], { type: 'image/png' })) };
  const { rerender } = render(<DosyaOnizlemeDialog dosya={eski} onClose={() => {}} />);
  await waitFor(() => expect(officeOnizlemeHazirla).toHaveBeenCalled());
  const signal = officeOnizlemeHazirla.mock.calls[0][2].signal;
  rerender(<DosyaOnizlemeDialog dosya={yeni} onClose={() => {}} />);
  expect(await screen.findByRole('img', { name: 'Yeni.png' })).toBeInTheDocument();
  bitir({ tur: 'docx', html: '<p>Geç gelen eski içerik</p>' });
  await waitFor(() => expect(signal.aborted).toBe(true));
  expect(screen.queryByText('Geç gelen eski içerik')).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Word belgesi' })).not.toBeInTheDocument();
});

test('başarısız dosya isteği görünür hata ve yeniden deneme sunar', async () => {
  const dosya = { ad: 'Belge.png', mimeType: 'image/png', yukle: jest.fn().mockRejectedValueOnce(new Error('401')).mockResolvedValueOnce(new Blob(['png'], { type: 'image/png' })) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  expect(await screen.findByText(/Dosya alınamadı/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
  expect(await screen.findByRole('img', { name: 'Belge.png' })).toBeInTheDocument();
});

test('parolalı PDF için anlaşılır mesaj ve indirerek açma seçeneği kalır', async () => {
  getDocument.mockImplementation(() => ({ promise: Promise.reject({ name: 'PasswordException' }), destroy }));
  const dosya = { ad: 'Korumalı.pdf', mimeType: 'application/pdf', yukle: jest.fn(async () => new Blob(['pdf'], { type: 'application/pdf' })) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  expect(await screen.findByText(/Bu PDF parola korumalı/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'İndir' }));
  expect(anchorClick).toHaveBeenCalledTimes(1);
});

test('geç dönen yanıt kapatılan dosyayı yeniden açmaz veya blob kaynağı oluşturmaz', async () => {
  let bitir;
  const dosya = { ad: 'Belge.png', mimeType: 'image/png', yukle: jest.fn(() => new Promise((resolve) => { bitir = resolve; })) };
  const { rerender } = render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  rerender(<DosyaOnizlemeDialog dosya={null} onClose={() => {}} />);
  bitir(new Blob(['png'], { type: 'image/png' }));
  await waitFor(() => expect(dosya.yukle.mock.calls[0][0].aborted).toBe(true));
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test('SVG ve HTML görüntülenmez; genel MIME kayıtlı PDF türünü kaybettirmez', () => {
  expect(onizlemeTuru({ ad: 'foto.svg', mimeType: 'image/svg+xml' })).toBe('');
  expect(onizlemeTuru({ ad: 'belge.pdf', mimeType: 'text/html' })).toBe('');
  expect(onizlemeTuru({ ad: 'Belge 17.10.2026', mimeType: 'application/pdf' }, new Blob(['pdf']))).toBe('pdf');
  expect(onizlemeTuru({ ad: 'belge.pdf' })).toBe('pdf');
  expect(onizlemeTuru({ ad: 'makine.xls', mimeType: 'application/octet-stream' })).toBe('excel');
  expect(onizlemeTuru({ ad: 'makine.xlsx' })).toBe('excel');
  expect(onizlemeTuru({ ad: 'proje.docx' })).toBe('docx');
  expect(onizlemeTuru({ ad: 'proje.docx' }, new Blob(['html'], { type: 'text/html' }))).toBe('');
});

test.each([['Ek.RAR', 'application/vnd.rar'], ['Plan.zip', 'application/pdf']])('arşiv önizlenmez, kullanıcının isteğiyle özgün adıyla indirilir (%s)', async (ad, mimeType) => {
  const dosya = { ad, mimeType, yukle: jest.fn(async () => new Blob(['test'])) };
  render(<DosyaOnizlemeDialog dosya={dosya} onClose={() => {}} />);
  expect(await screen.findByText(/Arşivi açmak için/)).toBeInTheDocument();
  expect(dosya.yukle).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'İndir' }));
  await waitFor(() => expect(anchorClick).toHaveBeenCalledTimes(1));
  expect(anchorClick.mock.instances[0].download).toBe(ad);
});
