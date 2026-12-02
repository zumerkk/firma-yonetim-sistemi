import svc from './tesvikMakineService';
import api, { uploadPost, uploadPatch } from '../utils/axios';

jest.mock('../utils/axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() },
  uploadPost: jest.fn(), uploadPatch: jest.fn()
}));

beforeEach(() => jest.clearAllMocks());
const yanit = { data: { data: { ok: true } } };

test('gerçekleşen arşiv indirmesi personel yolunu, blob yanıtını ve iptal sinyalini korur', async () => {
  const response = { data: new Blob(['zip']) };
  api.get.mockResolvedValue(response);
  const signal = new AbortController().signal;
  expect(await svc.gerceklesenIndir('YeniTesvik', 'belge', 'import', { signal })).toBe(response);
  expect(api.get).toHaveBeenCalledWith('/tesvik-makine/certificates/YeniTesvik/belge/gerceklesen-indir/import',
    { signal, responseType: 'blob', timeout: 10 * 60 * 1000 });
});

test.each([
  ['faturaKalemiEkle', ['process1'], '/tesvik-makine/process/process1/fatura-kalemleri', 'post'],
  ['faturaKalemiGuncelle', ['process1', 'kalem1'], '/tesvik-makine/process/process1/fatura-kalemleri/kalem1', 'patch'],
  ['harcamaEkle', ['Tesvik', 'belge1'], '/tesvik-makine/certificates/Tesvik/belge1/harcamalar', 'post'],
  ['harcamaGuncelle', ['Tesvik', 'belge1', 'kalem1'], '/tesvik-makine/certificates/Tesvik/belge1/harcamalar/kalem1', 'patch'],
  ['musteriFaturaKalemiEkle', ['anahtar'], '/musteri-belge/anahtar/fatura-kalemi', 'post'],
  ['musteriFaturaKalemiGuncelle', ['anahtar', 'kalem1'], '/musteri-belge/anahtar/fatura-kalemi/kalem1', 'patch'],
  ['musteriHarcamaEkle', ['anahtar'], '/musteri-belge/anahtar/harcamalar', 'post'],
  ['musteriHarcamaGuncelle', ['anahtar', 'kalem1'], '/musteri-belge/anahtar/harcamalar/kalem1', 'patch'],
  ['finansmanEkle', ['Tesvik', 'belge1'], '/tesvik-makine/certificates/Tesvik/belge1/finansman', 'post'],
  ['finansmanGuncelle', ['YeniTesvik', 'belge1', 'kalem1'], '/tesvik-makine/certificates/YeniTesvik/belge1/finansman/kalem1', 'patch'],
  ['musteriFinansmanEkle', ['anahtar'], '/musteri-belge/anahtar/finansman', 'post'],
  ['musteriFinansmanGuncelle', ['anahtar', 'kalem1'], '/musteri-belge/anahtar/finansman/kalem1', 'patch']
])('%s FormData ile tek uzun süreli yükleme kullanır; mevcut JSON çağrısını korur', async (method, args, url, verb) => {
  const upload = verb === 'post' ? uploadPost : uploadPatch;
  upload.mockResolvedValueOnce(yanit);
  const form = new FormData();
  const options = { signal: new AbortController().signal };
  expect(await svc[method](...args, form, options)).toEqual({ ok: true });
  expect(upload).toHaveBeenCalledWith(url, form, options);
  expect(api[verb]).not.toHaveBeenCalled();
  api[verb].mockResolvedValueOnce(yanit);
  expect(await svc[method](...args, { no: 'F-1' })).toEqual({ ok: true });
  expect(api[verb]).toHaveBeenCalledWith(url, { no: 'F-1' });
});

test('müşteri silme servisleri yetki anahtarını ve kalem kimliğini URL bileşeni olarak kodlar', async () => {
  api.delete.mockResolvedValue(yanit);
  const options = { signal: new AbortController().signal };
  await svc.musteriFaturaKalemiSil('a/b', 'k/1', { rowId: 'R1', listType: 'import' }, options);
  expect(api.delete).toHaveBeenLastCalledWith('/musteri-belge/a%2Fb/fatura-kalemi/k%2F1', { ...options, data: { rowId: 'R1', listType: 'import' } });
  await svc.musteriHarcamaSil('a/b', 'k/1', options);
  expect(api.delete).toHaveBeenLastCalledWith('/musteri-belge/a%2Fb/harcamalar/k%2F1', options);
});
