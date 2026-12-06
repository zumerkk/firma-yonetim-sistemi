/* eslint-disable testing-library/no-node-access -- This sanitizer unit test inspects inert DOM attributes and forbidden elements. */
import { waitFor } from '@testing-library/react';
import { officeHtmlTemizle, officeOnizlemeHazirla } from './officeOnizleme';
import { officeWorkerOlustur } from './officeOnizlemeWorkerFactory';
import { OFFICE_DOSYA_SINIRI, OFFICE_SURE_SINIRI } from './officeOnizlemeSinirlari';

jest.mock('./officeOnizlemeWorkerFactory', () => ({ officeWorkerOlustur: jest.fn() }));
let worker;
beforeEach(() => {
  jest.clearAllMocks();
  worker = { postMessage: jest.fn(), terminate: jest.fn() };
  officeWorkerOlustur.mockReturnValue(worker);
});
afterEach(() => jest.restoreAllMocks());

test('Word HTML sınırı yalnız metin, biçim ve sınırlı tablo hücrelerini bırakır', () => {
  const html = officeHtmlTemizle('<p id="x" style="color:red" onclick="calis()">Başlık <strong>Kalın</strong></p><table><tr><td colspan="999" rowspan="999">Hücre</td></tr></table><a href="javascript:calis()">Bağlantı metni</a><img src="https://example.test/izle"><iframe src="https://example.test/"></iframe><script>calis()</script><svg onload="calis()"></svg>');
  const kutu = document.createElement('template'); kutu.innerHTML = html;
  expect(kutu.content.textContent).toBe('Başlık KalınHücreBağlantı metni');
  expect(kutu.content.querySelector('strong')).not.toBeNull(); expect(kutu.content.querySelector('table')).not.toBeNull();
  expect(kutu.content.querySelector('td').getAttribute('colspan')).toBe('40');
  expect(kutu.content.querySelector('td').getAttribute('rowspan')).toBe('200');
  expect(kutu.content.querySelector('script, iframe, img, svg, a, [style], [onclick], [id], [src], [href]')).toBeNull();
});

test('worker çıktısı temizlenir; tamamlanınca worker sonlandırılır', async () => {
  const sonuc = officeOnizlemeHazirla(new Blob(['word']), 'docx');
  await waitFor(() => expect(worker.postMessage).toHaveBeenCalled());
  worker.onmessage({ data: { sonuc: { tur: 'docx', html: '<p>Yerel <b>belge</b></p><a href="https://example.test/">metni</a>' } } });
  await expect(sonuc).resolves.toEqual({ tur: 'docx', html: '<p>Yerel <b>belge</b></p>metni' });
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

test('kapatma çözümleyen workerı iptal eder; geç gelen sonuç kullanılmaz', async () => {
  const controller = new AbortController();
  const sonuc = officeOnizlemeHazirla(new Blob(['word']), 'docx', { signal: controller.signal });
  await waitFor(() => expect(worker.postMessage).toHaveBeenCalled());
  controller.abort(); await expect(sonuc).rejects.toMatchObject({ name: 'AbortError' });
  worker.onmessage({ data: { sonuc: { tur: 'docx', html: '<p>Eski veri</p>' } } });
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

test('15 saniyelik zaman aşımı workerı sonlandırır ve indirme yönlendirmesi verir', async () => {
  let basladi;
  const baslangic = new Promise((resolve) => { basladi = resolve; });
  worker.postMessage.mockImplementation(() => basladi());
  const timer = jest.spyOn(global, 'setTimeout');
  const sonuc = officeOnizlemeHazirla(new Blob(['word']), 'docx');
  await baslangic;
  const zamanAsimi = timer.mock.calls.find(([, sure]) => sure === OFFICE_SURE_SINIRI)[0];
  zamanAsimi(); await expect(sonuc).rejects.toThrow(/zaman aşımına uğradı/);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

test('büyük giriş veya aşırı büyük worker çıktısı önizlemeye alınmaz', async () => {
  await expect(officeOnizlemeHazirla({ size: OFFICE_DOSYA_SINIRI + 1 }, 'docx')).rejects.toThrow(/10 MB/);
  expect(officeWorkerOlustur).not.toHaveBeenCalled();
  const sonuc = officeOnizlemeHazirla(new Blob(['excel']), 'excel');
  await waitFor(() => expect(worker.postMessage).toHaveBeenCalled());
  worker.onmessage({ data: { sonuc: { tur: 'excel', sayfalar: Array.from({ length: 21 }, () => ({ ad: 'Sheet', sutunlar: [], satirlar: [] })) } } });
  await expect(sonuc).rejects.toThrow(/önizleme sınırını/); expect(worker.terminate).toHaveBeenCalledTimes(1);
});
