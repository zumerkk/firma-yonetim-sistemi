import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Upload from './IslemEvrakPublicUpload';
import svc from '../../services/islemEvrakService';
import DosyaOnizlemeDialog from '../../components/common/DosyaOnizlemeDialog';
jest.mock('../../services/islemEvrakService', () => ({ __esModule: true, default: { publicBilgi: jest.fn(), publicYukle: jest.fn(), publicNedenKaydet: jest.fn(), publicOrnekIndir: jest.fn(), publicMailEkiIndir: jest.fn(), publicEkBelgeSil: jest.fn(), publicEkBelgeEkle: jest.fn() } }));
jest.mock('../../components/common/DosyaOnizlemeDialog', () => ({ __esModule: true, default: jest.fn(({ dosya, onClose }) => dosya ? <div role="dialog" aria-label="Örnek önizlemesi"><span>{dosya.ad}</span><button onClick={onClose}>Önizlemeyi kapat</button></div> : null) }));
const bilgi = { firmaAdi: 'Test Firma', islemAdi: 'Yeni Belge', maxUploadMB: 100, istenenEvraklar: [{ id: 'a', ad: 'Vergi Levhası' }, { id: 'b', ad: 'İmza Sirküleri' }] };
const ac = (props = {}) => render(<MemoryRouter initialEntries={['/evrak/token1']}><Routes><Route path="/evrak/:token" element={<Upload {...props} />} /></Routes></MemoryRouter>);
beforeEach(() => {
  jest.clearAllMocks(); svc.publicBilgi.mockResolvedValue(bilgi);
  DosyaOnizlemeDialog.mockImplementation(({ dosya, onClose }) => dosya ? <div role="dialog" aria-label="Örnek önizlemesi"><span>{dosya.ad}</span><button onClick={onClose}>Önizlemeyi kapat</button></div> : null);
});
test('satırdaki dosya doğrudan o evrakla gönderilir', async () => {
  svc.publicYukle.mockResolvedValue({ message: 'Dosyanız yüklendi.' });
  ac();
  const input = await screen.findByLabelText('İmza Sirküleri yükle');
  const file = new File(['icerik'], 'imza.pdf', { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(svc.publicYukle).toHaveBeenCalled());
  const [token, form] = svc.publicYukle.mock.calls[0];
  expect(token).toBe('token1');
  expect(form.get('istenenEvrakId')).toBe('b');
  expect(form.get('dosyalar').name).toBe('imza.pdf');
  await screen.findByText('Dosyanız yüklendi.');
});
test('neden girildiğinde sunucuya kaydedilir ve durum yenilenir', async () => {
  svc.publicNedenKaydet.mockResolvedValue({ message: 'Neden kaydedildi.' });
  ac();
  const buttons = await screen.findAllByRole('button', { name: 'Yükleyemiyorum' });
  fireEvent.click(buttons[0]);
  fireEvent.change(screen.getByLabelText('Vergi Levhası yüklenememe nedeni'), { target: { value: 'Belge henüz düzenlenmedi' } });
  fireEvent.click(screen.getByRole('button', { name: 'Nedeni kaydet' }));
  await waitFor(() => expect(svc.publicNedenKaydet).toHaveBeenCalledWith('token1', { istenenEvrakId: 'a', neden: 'Belge henüz düzenlenmedi' }));
  await screen.findByText('Neden kaydedildi.');
  expect(svc.publicBilgi).toHaveBeenCalledTimes(2);
});
// Müşteri (09.10.2026): eksik / hatalı gelen evrak aynı bağlantıdan yeniden istenir — firma notu görür
test('tekrar istenen evrak kırmızı notla gösterilir', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, istenenEvraklar: [
    { id: 'a', ad: 'Vergi Levhası', geldiMi: true },
    { id: 'b', ad: 'İmza Sirküleri', geldiMi: false, tekrarIstendi: true, tekrarIstemeNotu: 'Noter onaylı olmalı' }
  ] });
  ac();
  expect(await screen.findByText('Eksik / hatalı iletildi, lütfen tekrar yükleyin: Noter onaylı olmalı')).toBeInTheDocument();
  expect(screen.getByText('Tekrar yükleyin')).toBeInTheDocument();
});


test('gönderilen mailin konusu ve biçimi görünür; etkin HTML ve tehlikeli bağlantılar temizlenir', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, gonderilenMail: {
    konu: 'Revize evrak talebi', govde: '<p>Sayın <b>Yetkili</b></p><script>kotu()</script><img src=x onerror="kotu()"><a href="javascript:alert(1)" onclick="kotu()">Tıkla</a><iframe src="https://kotu.test"></iframe>'
  } });
  ac();
  const bolum = await screen.findByRole('region', { name: 'Gönderilen mail' });
  expect(bolum).toHaveTextContent('Revize evrak talebi');
  expect(bolum).toContainHTML('<b>Yetkili</b>');
  // Güvenlik kontrolü, çalıştırılabilir HTML düğüm ve özniteliklerinin yokluğunu sınar.
  // eslint-disable-next-line testing-library/no-node-access
  expect(bolum.querySelector('script, img, iframe, [onclick], [onerror]')).toBeNull();
  // eslint-disable-next-line testing-library/no-node-access
  expect(bolum.querySelector('a')).not.toHaveAttribute('href');
});

test('aynı evrakın birden fazla örneği kendi indeksiyle indirilir', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, istenenEvraklar: [{ id: 'a', ad: 'Taahhütname', ornekDosyalar: [
    { indeks: 0, dosyaAdi: 'Şahıs.docx' }, { indeks: 1, dosyaAdi: 'Şirket.docx' }
  ] }] });
  svc.publicOrnekIndir.mockResolvedValue({ data: new Blob(['ornek']) });
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:ornek'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Şirket.docx' }));
    await waitFor(() => expect(svc.publicOrnekIndir).toHaveBeenCalledWith('token1', 'a', 1));
    expect(screen.getByRole('button', { name: 'Şahıs.docx' })).toBeInTheDocument();
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:ornek'));
  } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; click.mockRestore(); }
});

// Müşteri (23.10.2026): önceki mailler kapalı, en yenisi açık; maile özel ekler linkte indirilebilir
test('gönderilen mailler: en yeni açık, öncekiler kapalı; ekler kendi mailinin altında', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, gonderilenMailler: [
    { konu: 'Eksik evraklar', tur: 'devam', tarih: '2026-10-22T09:00:00Z', govde: '<p>İkinci mail</p>', ekler: [] },
    { konu: 'Evrak talebi', tur: 'ilk', tarih: '2026-10-20T09:00:00Z', govde: '<p>Birinci mail</p>', ekler: [{ id: 'e1', dosyaAdi: 'Vekaletname.pdf' }] }
  ] });
  svc.publicMailEkiIndir.mockResolvedValue({ data: new Blob(['x']) });
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:ek'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    ac();
    const bolum = await screen.findByRole('region', { name: 'Gönderilen mail' });
    expect(bolum).toHaveTextContent('Gönderilen mailler (2)');
    expect(screen.getByText('İkinci mail')).toBeVisible();
    const eski = screen.getByRole('button', { name: /İlk talep · 20\.10\.2026 · Evrak talebi/ });
    expect(eski).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(eski);
    await waitFor(() => expect(eski).toHaveAttribute('aria-expanded', 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'Vekaletname.pdf' }));
    await waitFor(() => expect(svc.publicMailEkiIndir).toHaveBeenCalledWith('token1', 'e1'));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; click.mockRestore(); }
});

test('firmanın eklediği belge onayla listeden kaldırılır', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, ekBelgeler: [{ id: 'k1', ad: 'Test belgesi', geldiMi: true }] });
  svc.publicEkBelgeSil.mockResolvedValue({ message: 'Belge listeden kaldırıldı.' });
  const onay = jest.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Test belgesi kaldır' }));
    await waitFor(() => expect(svc.publicEkBelgeSil).toHaveBeenCalledWith('token1', 'k1'));
    expect(onay.mock.calls[0][0]).toContain('danışmanınızda kalır');
    await screen.findByText('Belge listeden kaldırıldı.');
  } finally { onay.mockRestore(); }
});

test('müşteri talebindeki örnek adı aynı sayfa önizlemesini açar ve iptal sinyali yetkili yükleyiciye gider', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, istenenEvraklar: [{ id: 'a', ad: 'Taahhütname', ornekDosyalar: [
    { indeks: 0, dosyaAdi: 'Şahıs.docx' }, { indeks: 1, dosyaAdi: 'Şirket.xlsx' }
  ] }] });
  svc.publicOrnekIndir.mockResolvedValue({ data: new Blob(['ornek']) });
  const popup = jest.spyOn(window, 'open').mockImplementation(() => null);
  try {
    ac({ gomulu: true, bilgiNotu: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Şirket.xlsx', exact: true }));
    expect(screen.getByRole('dialog', { name: 'Örnek önizlemesi' })).toHaveTextContent('Şirket.xlsx');
    expect(svc.publicOrnekIndir).not.toHaveBeenCalled();
    const secili = DosyaOnizlemeDialog.mock.calls.at(-1)[0].dosya;
    const controller = new AbortController();
    await secili.yukle(controller.signal);
    expect(svc.publicOrnekIndir).toHaveBeenCalledWith('token1', 'a', 1, { signal: controller.signal });
    expect(popup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Önizlemeyi kapat' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Şirket.xlsx indir', exact: true })).toBeInTheDocument();
  } finally { popup.mockRestore(); }
});

test('müşteri örneğinin açık İndir işlemi orijinal adı ve sunucudan gelen byte içeriğini korur', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, istenenEvraklar: [{ id: 'a', ad: 'Taahhütname', ornekDosyalar: [{ indeks: 2, dosyaAdi: 'Özgün Örnek.docx' }] }] });
  const icerik = new Blob(['orijinal-byte-verisi']);
  svc.publicOrnekIndir.mockResolvedValue({ data: icerik });
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:ornek'); URL.revokeObjectURL = jest.fn();
  let indirilenAd;
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { indirilenAd = this.download; });
  try {
    ac({ gomulu: true, bilgiNotu: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Özgün Örnek.docx indir', exact: true }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(svc.publicOrnekIndir).toHaveBeenCalledWith('token1', 'a', 2);
    expect(indirilenAd).toBe('Özgün Örnek.docx');
    expect(URL.createObjectURL.mock.calls[0][0].size).toBe(icerik.size);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:ornek');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; click.mockRestore(); }
});

test('üst bileşene ilk bilgi ve tüm başarılı değişikliklerden sonraki güncel bilgi bildirilir', async () => {
  const onBilgi = jest.fn(); const onIslemDurumu = jest.fn();
  svc.publicYukle.mockResolvedValue({ message: 'Dosyanız yüklendi.' });
  svc.publicNedenKaydet.mockResolvedValue({ message: 'Not kaydedildi.' });
  svc.publicEkBelgeEkle.mockResolvedValue({ message: 'Ek belge kaydedildi.' });
  ac({ gomulu: true, bilgiNotu: true, onBilgi, onIslemDurumu });
  const input = await screen.findByLabelText('Vergi Levhası yükle');
  expect(onBilgi).toHaveBeenCalledWith(bilgi);
  await waitFor(() => expect(onIslemDurumu).toHaveBeenLastCalledWith(false));
  fireEvent.change(input, { target: { files: [new File(['pdf'], 'test.pdf', { type: 'application/pdf' })] } });
  await waitFor(() => expect(onBilgi).toHaveBeenCalledTimes(2));
  fireEvent.change(screen.getByLabelText('Vergi Levhası bilgi notu'), { target: { value: 'Hazırlanıyor' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Notu Kaydet', exact: true })[0]);
  await waitFor(() => expect(onBilgi).toHaveBeenCalledTimes(3));
  fireEvent.click(screen.getByRole('button', { name: 'Ek belge ekle', exact: true }));
  fireEvent.change(screen.getByLabelText('Belge adı', { exact: true }), { target: { value: 'Yeni ek belge' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kaydet', exact: true }));
  await waitFor(() => expect(onBilgi).toHaveBeenCalledTimes(4));
  await waitFor(() => expect(onIslemDurumu).toHaveBeenLastCalledWith(false));
});

test('inline üst bileşen callback değişiklikleri bilgiyi yeniden yüklemez', async () => {
  const first = jest.fn(); const second = jest.fn();
  const { rerender } = render(<MemoryRouter><Upload token="token1" gomulu bilgiNotu onBilgi={(data) => first(data)} onIslemDurumu={() => {}} /></MemoryRouter>);
  await screen.findByLabelText('Vergi Levhası yükle');
  rerender(<MemoryRouter><Upload token="token1" gomulu bilgiNotu onBilgi={(data) => second(data)} onIslemDurumu={() => {}} /></MemoryRouter>);
  expect(svc.publicBilgi).toHaveBeenCalledTimes(1);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).not.toHaveBeenCalled();
});

test('üst bileşen yükleme bitip güncel bilgi alınana kadar işlem sürüyor bilgisini alır', async () => {
  let bitir;
  svc.publicYukle.mockImplementation(() => new Promise((resolve) => { bitir = resolve; }));
  const onIslemDurumu = jest.fn();
  ac({ gomulu: true, bilgiNotu: true, onIslemDurumu });
  const input = await screen.findByLabelText('Vergi Levhası yükle');
  await waitFor(() => expect(onIslemDurumu).toHaveBeenLastCalledWith(false));
  fireEvent.change(input, { target: { files: [new File(['pdf'], 'test.pdf', { type: 'application/pdf' })] } });
  await waitFor(() => expect(onIslemDurumu).toHaveBeenLastCalledWith(true));
  expect(svc.publicBilgi).toHaveBeenCalledTimes(1);
  await act(async () => { bitir({ message: 'Yüklendi.' }); });
  await waitFor(() => expect(svc.publicBilgi).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(onIslemDurumu).toHaveBeenLastCalledWith(false));
});

test('önizleme açıkken panodan dosya yapıştırma eski seçili evraka yükleme başlatmaz', async () => {
  svc.publicBilgi.mockResolvedValue({ ...bilgi, istenenEvraklar: [{ id: 'a', ad: 'Taahhütname', ornekDosyalar: [{ indeks: 0, dosyaAdi: 'Örnek.pdf' }] }] });
  svc.publicYukle.mockResolvedValue({ message: 'Dosyanız yüklendi.' });
  ac({ gomulu: true, bilgiNotu: true });
  fireEvent.change(await screen.findByLabelText('Taahhütname yükle'), { target: { files: [new File(['ilk'], 'ilk.pdf', { type: 'application/pdf' })] } });
  await screen.findByText('Dosyanız yüklendi.');
  fireEvent.click(screen.getByRole('button', { name: 'Örnek.pdf', exact: true }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.paste(document, { clipboardData: { files: [new File(['pano'], 'image.png', { type: 'image/png' })] } });
  expect(svc.publicYukle).toHaveBeenCalledTimes(1);
});

test('geç dönen eski token bilgisi yeni müşteri görünümünü veya callback sonucunu değiştirmez', async () => {
  let eskiyiBitir;
  const yeni = { ...bilgi, istenenEvraklar: [{ id: 'yeni', ad: 'Yeni müşteri evrakı' }] };
  svc.publicBilgi.mockImplementation((token) => token === 'eski' ? new Promise((resolve) => { eskiyiBitir = resolve; }) : Promise.resolve(yeni));
  const onBilgi = jest.fn();
  const { rerender } = render(<MemoryRouter><Upload token="eski" gomulu bilgiNotu onBilgi={onBilgi} /></MemoryRouter>);
  rerender(<MemoryRouter><Upload token="yeni" gomulu bilgiNotu onBilgi={onBilgi} /></MemoryRouter>);
  await screen.findByLabelText('Yeni müşteri evrakı yükle');
  await act(async () => { eskiyiBitir(bilgi); });
  expect(screen.queryByLabelText('Vergi Levhası yükle')).not.toBeInTheDocument();
  expect(onBilgi).toHaveBeenCalledTimes(1);
  expect(onBilgi).toHaveBeenCalledWith(yeni);
});

test('sayfadan çıkınca işlem kilidi bırakılır ve geç gelen bilgi üst bileşene gönderilmez', async () => {
  let bitir;
  svc.publicBilgi.mockImplementation(() => new Promise((resolve) => { bitir = resolve; }));
  const onBilgi = jest.fn(); const onIslemDurumu = jest.fn();
  const { unmount } = ac({ gomulu: true, bilgiNotu: true, onBilgi, onIslemDurumu });
  expect(onIslemDurumu).toHaveBeenLastCalledWith(true);
  unmount();
  expect(onIslemDurumu).toHaveBeenLastCalledWith(false);
  await act(async () => { bitir(bilgi); });
  expect(onBilgi).not.toHaveBeenCalled();
});

test('müşteri bağlantısında ZIP ve RAR birlikte ve özgün adlarıyla ilgili evraka yüklenir', async () => {
  svc.publicYukle.mockResolvedValue({ message: 'Arşivler yüklendi.' });
  ac({ bilgiNotu: true });
  const input = await screen.findByLabelText('İmza Sirküleri yükle');
  expect(input.accept).toContain('.zip');
  expect(input.accept).toContain('.rar');
  const ekler = [new File(['x'], 'İmzalar.RAR', { type: 'application/rar' }), new File(['y'], 'ekler.zip')];
  fireEvent.change(input, { target: { files: ekler } });
  await screen.findByText('Arşivler yüklendi.');
  const [, form] = svc.publicYukle.mock.calls[0];
  expect(form.get('istenenEvrakId')).toBe('b');
  expect(form.getAll('dosyalar').map(f => f.name)).toEqual(['İmzalar.RAR', 'ekler.zip']);
});
