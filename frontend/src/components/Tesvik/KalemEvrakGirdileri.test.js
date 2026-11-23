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
