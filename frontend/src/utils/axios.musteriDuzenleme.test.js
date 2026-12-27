import { AxiosError } from 'axios';
import api, { clearConnectionIssues, uploadPatch, UPLOAD_TIMEOUT } from './axios';
import { saveActivity, SESSION_EVENT } from './authSession';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('token', 'test-personel-oturumu');
  saveActivity();
  clearConnectionIssues();
});

test.each([
  ['patch', '/musteri-belge/test-baglantisi/fatura-kalemi/kalem-1'],
  ['patch', '/musteri-belge/test-baglantisi/harcamalar/kalem-1'],
  ['delete', '/musteri-belge/test-baglantisi/fatura-kalemi/kalem-1'],
  ['delete', '/musteri-belge/test-baglantisi/harcamalar/kalem-1'],
  ['patch', '/musteri-belge/test-baglantisi/finansman/kalem-1'],
  ['delete', '/musteri-belge/test-baglantisi/finansman/kalem-1'],
  ['delete', '/musteri-belge/test-baglantisi/kdv-istisna/yazi/y1'],
  ['post', '/musteri-belge/test-baglantisi/kdv-istisna/yazi']
])('müşteri %s isteği personel oturumunu taşımaz ve ret yanıtı oturumu kapatmaz (%s)', async (method, url) => {
  const oturumOlayi = jest.fn();
  window.addEventListener(SESSION_EVENT, oturumOlayi);
  const adapter = jest.fn(async (config) => {
    expect(config.headers.has('Authorization')).toBe(false);
    const response = { status: 401, statusText: 'Unauthorized', data: { message: 'Bağlantı geçersiz.' }, config };
    throw new AxiosError('Bağlantı geçersiz.', 'ERR_BAD_REQUEST', config, {}, response);
  });
  try {
    const options = { adapter, headers: { Authorization: 'Bearer test-personel-oturumu' } };
    const request = api.request({ ...options, method, url, data: { rowId: 'R1' } });
    await expect(request).rejects.toMatchObject({ response: { status: 401 } });
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(oturumOlayi).not.toHaveBeenCalled();
    expect(localStorage.getItem('token')).toBe('test-personel-oturumu');
  } finally {
    window.removeEventListener(SESSION_EVENT, oturumOlayi);
  }
});

test.each([
  '/musteri-belge/test-baglantisi/finansman',
  '/musteri-belge/test-baglantisi/finansman/kalem-1/evrak/evrak-1',
  '/musteri-belge/test-baglantisi/kdv-istisna',
  '/musteri-belge/test-baglantisi/kdv-istisna/dosya/d1',
  '/musteri-belge/test-baglantisi/kdv-istisna/bilgi/bildirim'
])('müşteri bağlantısında liste ve dosya istekleri personel oturumundan bağımsızdır (%s)', async (url) => {
  const oturumOlayi = jest.fn();
  window.addEventListener(SESSION_EVENT, oturumOlayi);
  try {
    await expect(api.get(url, { headers: { Authorization: 'Bearer test-personel-oturumu' }, adapter: async (config) => {
      expect(config.headers.has('Authorization')).toBe(false);
      throw new AxiosError('Bağlantı geçersiz.', 'ERR_BAD_REQUEST', config, {}, { status: 401, data: {}, config });
    } })).rejects.toMatchObject({ response: { status: 401 } });
    expect(oturumOlayi).not.toHaveBeenCalled();
    expect(localStorage.getItem('token')).toBe('test-personel-oturumu');
  } finally { window.removeEventListener(SESSION_EVENT, oturumOlayi); }
});

test.each([
  ['get', '/evrak-talep/public/anahtar'],
  ['post', '/evrak-talep/public/anahtar/talepler/talep/ac']
])('evrak talep public %s personel oturumunu taşımaz veya bağlantı reddinde kapatmaz', async (method, url) => {
  const olay = jest.fn(); window.addEventListener(SESSION_EVENT, olay);
  const options = { headers: { Authorization: 'Bearer test-personel-oturumu' }, adapter: async (config) => {
    expect(config.headers.has('Authorization')).toBe(false);
    throw new AxiosError('Bağlantı kapalı.', 'ERR_BAD_REQUEST', config, {}, { status: 401, data: {}, config });
  } };
  try {
    await expect(method === 'get' ? api.get(url, options) : api.post(url, {}, options)).rejects.toMatchObject({ response: { status: 401 } });
    expect(olay).not.toHaveBeenCalled(); expect(localStorage.getItem('token')).toBe('test-personel-oturumu');
  } finally { window.removeEventListener(SESSION_EVENT, olay); }
});

test('atomik multipart düzeltme uzun yükleme süresini ve iptal sinyalini korur', async () => {
  const oncekiAdapter = api.defaults.adapter;
  const denetim = new AbortController();
  const ilerleme = jest.fn();
  const form = new FormData();
  form.append('veri', JSON.stringify({ rowId: 'R1' }));
  form.append('faturaPdf', new File(['pdf'], 'fatura.pdf', { type: 'application/pdf' }));
  api.defaults.adapter = async (config) => {
    expect(config.method).toBe('patch');
    expect(config.data).toBe(form);
    expect(config.timeout).toBe(UPLOAD_TIMEOUT);
    expect(config.signal).toBe(denetim.signal);
    expect(config.headers.get('Content-Type')).toBe('multipart/form-data');
    expect(config.headers.has('Authorization')).toBe(false);
    config.onUploadProgress({ loaded: 50, total: 100 });
    return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true } };
  };
  try {
    await uploadPatch('/musteri-belge/test-baglantisi/fatura-kalemi/kalem-1', form, { signal: denetim.signal, onProgress: ilerleme });
    expect(ilerleme).toHaveBeenCalledWith({ pct: 50, loaded: 50, total: 100 });
  } finally { api.defaults.adapter = oncekiAdapter; }
});

test('personel belge yönetimi yetkilendirilmiş oturumla devam eder', async () => {
  const response = await api.post('/musteri-belge/yonetim/Tesvik/belge-1', {}, {
    adapter: async (config) => ({
      status: 200, statusText: 'OK', headers: {}, config,
      data: { authorization: config.headers.get('Authorization') }
    })
  });
  expect(response.data.authorization).toBe('Bearer test-personel-oturumu');
});
