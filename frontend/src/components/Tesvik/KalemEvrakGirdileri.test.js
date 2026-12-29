import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import KalemEvrakGirdileri, { eksikEvrakMesaji, evrakliFormData } from './KalemEvrakGirdileri';

test('zorunlu türler yeni dosyalarla ve kayıtlı evraklarla birlikte tamamlanır', () => {
  expect(eksikEvrakMesaji()).toBe('Eksik evraklar: Fatura PDF, Fatura XML, Yevmiye Kayıt PDF yükleyin.');
  expect(eksikEvrakMesaji({ evraklar: [{ tur: 'fatura_pdf' }, { tur: 'fatura_xml' }] }))
    .toBe('Eksik evraklar: Yevmiye Kayıt PDF yükleyin.');
  expect(eksikEvrakMesaji({ evraklar: [{ tur: 'fatura_pdf' }, { tur: 'fatura_xml' }], dosyalar: { yevmiyePdf: [new File(['PDF'], 'y.pdf')] } })).toBe('');
  expect(eksikEvrakMesaji({ ithal: true, evraklar: [{ tur: 'beyanname_pdf' }, { tur: 'yevmiye_pdf' }] }))
    .toBe('Eksik evraklar: Yurt Dışı Fatura PDF yükleyin.');
});

test('yanlış uzantı, aşırı boyut ve dosya sınırı önceki geçerli seçimi korur', () => {
  function Form() {
    const [dosyalar, onChange] = useState({ faturaPdf: [new File(['PDF'], 'korunan.pdf')] });
    return <KalemEvrakGirdileri dosyalar={dosyalar} onChange={onChange} />;
  }
  render(<Form />);
  fireEvent.change(screen.getByLabelText('Fatura XML'), { target: { files: [new File(['PDF'], 'yanlis.pdf')] } });
  expect(screen.getByRole('alert')).toHaveTextContent('Fatura XML için .XML dosyası seçin.');
  const buyuk = new File(['PDF'], 'buyuk.pdf');
  Object.defineProperty(buyuk, 'size', { value: 10 * 1024 * 1024 + 1 });
  fireEvent.change(screen.getByLabelText('Fatura PDF'), { target: { files: [buyuk] } });
  expect(screen.getByRole('alert')).toHaveTextContent('buyuk.pdf 10 MB sınırını aşıyor.');
  fireEvent.change(screen.getByLabelText('Fatura PDF'), { target: { files: Array.from({ length: 6 }, (_, n) => new File(['PDF'], `${n}.pdf`)) } });
  expect(screen.getByRole('alert')).toHaveTextContent('Bir seferde en fazla 6 dosya');
  expect(screen.getByText('korunan.pdf')).toBeInTheDocument();
  expect(screen.queryByText('yanlis.pdf')).toBeNull();
  expect(screen.queryByText('buyuk.pdf')).toBeNull();
});

test('tek multipart gövdesi yevmiye başındaki sıfırları ve her türde çoklu dosyayı korur', () => {
  const pdfler = [new File(['PDF'], 'bir.pdf'), new File(['PDF'], 'iki.pdf')];
  const form = evrakliFormData({ no: 'F-1', tutar: 1500.5, yevmiyeNo: '00043', yevmiyeTarihi: null }, {
    faturaPdf: pdfler, faturaXml: [new File(['XML'], 'fatura.xml')], yevmiyePdf: pdfler
  });
  expect(JSON.parse(form.get('veri'))).toEqual({ no: 'F-1', tutar: 1500.5, yevmiyeNo: '00043', yevmiyeTarihi: null });
  expect(form.getAll('faturaPdf').map(({ name }) => name)).toEqual(['bir.pdf', 'iki.pdf']);
  expect(form.getAll('yevmiyePdf')).toHaveLength(2);
  expect(form.getAll('faturaXml')).toHaveLength(1);
});

test('finansal kiralama yalnız yerli XML zorunluluğunu kaldırır ve onay kaldırılınca geri getirir', () => {
  const ekler = [{ tur: 'fatura_pdf' }, { tur: 'yevmiye_pdf' }];
  expect(eksikEvrakMesaji({ evraklar: ekler, finansalKiralamaMi: true })).toBe('');
  expect(eksikEvrakMesaji({ evraklar: ekler })).toContain('Fatura XML');
  expect(eksikEvrakMesaji({ finansalKiralamaMi: true })).toBe('Eksik evraklar: Fatura PDF, Yevmiye Kayıt PDF yükleyin.');
  expect(eksikEvrakMesaji({ ithal: true, finansalKiralamaMi: true })).toContain('Beyanname PDF, Yurt Dışı Fatura PDF, Yevmiye Kaydı PDF');
  function Form() {
    const [finansalKiralamaMi, onFinansalKiralamaChange] = useState(false);
    return <KalemEvrakGirdileri finansalKiralamaMi={finansalKiralamaMi} onFinansalKiralamaChange={onFinansalKiralamaChange} />;
  }
  render(<Form />);
  const kutu = screen.getByRole('checkbox', { name: 'Finansal Kiralama İse' });
  expect(screen.getByLabelText('Fatura XML')).toHaveAttribute('aria-required', 'true');
  fireEvent.click(kutu);
  expect(screen.getByLabelText('Fatura XML')).toHaveAttribute('aria-required', 'false');
  expect(screen.getAllByText('İsteğe bağlı')).toHaveLength(2);
  expect(screen.getByLabelText('Fatura PDF')).toHaveAttribute('aria-required', 'true');
  expect(screen.getByLabelText('Yevmiye Kayıt PDF')).toHaveAttribute('aria-required', 'true');
  fireEvent.click(kutu);
  expect(screen.getByLabelText('Fatura XML')).toHaveAttribute('aria-required', 'true');
});

test.each([true, false])('ZIP/RAR ekleri isteğe bağlıdır ve zorunlu evrakların yerini tutmaz (ithal=%s)', ithal => {
  const onChange = jest.fn();
  render(<KalemEvrakGirdileri ithal={ithal} onChange={onChange} />);
  const girdi = screen.getByLabelText('Ek arşiv (ZIP/RAR)');
  expect(girdi).toHaveAttribute('aria-required', 'false');
  expect(girdi).toHaveAttribute('accept', '.zip,.rar');
  fireEvent.change(girdi, { target: { files: [new File(['x'], 'teklif.zip.exe')] } });
  expect(onChange).not.toHaveBeenCalled();
  const arsiv = [new File(['x'], 'Ek.ZIP'), new File(['x'], 'faturalar.Rar', { type: 'application/x-rar-compressed' })];
  fireEvent.change(girdi, { target: { files: arsiv } });
  expect(onChange).toHaveBeenCalledWith({ arsiv });
  expect(eksikEvrakMesaji({ ithal, dosyalar: { arsiv } })).toBe(eksikEvrakMesaji({ ithal }));
  expect(evrakliFormData({}, { arsiv }).getAll('arsiv').map(f => f.name)).toEqual(['Ek.ZIP', 'faturalar.Rar']);
});
