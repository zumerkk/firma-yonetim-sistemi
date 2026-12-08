import React from 'react';
import { createPortal } from 'react-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import Public from './EvrakTalepPublic';
import DosyaOnizlemeDialog from '../../components/common/DosyaOnizlemeDialog';
import svc from '../../services/evrakTalepService';
import eskiSvc from '../../services/islemEvrakService';

jest.mock('../../services/evrakTalepService', () => ({ publicListe: jest.fn(), publicAc: jest.fn(), publicGonder: jest.fn() }));
jest.mock('../../services/islemEvrakService', () => ({ publicBilgi: jest.fn(), publicYukle: jest.fn(), publicNedenKaydet: jest.fn(), publicMailEkiIndir: jest.fn(), publicOrnekIndir: jest.fn(), publicEkBelgeEkle: jest.fn(), publicEkBelgeSil: jest.fn() }));
jest.mock('../../components/common/DosyaOnizlemeDialog', () => ({ __esModule: true, default: jest.fn(({ dosya, onClose }) => dosya ? <div role="dialog" aria-label="Dosya önizleme"><span>{dosya.ad}</span><button onClick={onClose}>Önizlemeyi kapat</button></div> : null) }));
const index = { firmaAdi: 'Firma A', takipId: 'TT-1', talepler: [
  { _id: 't1', talepNo: 1, talepTarihi: '2026-12-05T12:00:00Z', yeni: true, metin: 'İndekste olsa da gizli içerik' },
  { _id: 't2', talepNo: 2, talepTarihi: '2026-12-05T13:00:00Z', yeni: true }
] };
const detay = { uploadToken: 'child-1', metin: '<p>Sayın <b>Yetkili</b></p><script>kotu()</script>', ekler: [{ id: 'ek1', dosyaAdi: 'talimat.pdf', aciklama: 'İmzalı gönderin.', mimeType: 'application/pdf' }],
  firmaAdi: 'Firma A', istenenEvraklar: [{ id: 'e1', ad: 'Vergi Levhası' }], maxUploadMB: 100, tamamlanma: { gelen: 0, istenen: 1, oran: 0 }, gonderildi: false };
const ac = () => render(<MemoryRouter initialEntries={['/evrak-talep/group-token']}><Routes><Route path="/evrak-talep/:token" element={<Public />} /></Routes></MemoryRouter>);
const onizlemeDosyasi = () => DosyaOnizlemeDialog.mock.calls[DosyaOnizlemeDialog.mock.calls.length - 1][0].dosya;
beforeEach(() => {
  jest.clearAllMocks(); svc.publicListe.mockResolvedValue(index); svc.publicAc.mockResolvedValue(detay); eskiSvc.publicBilgi.mockResolvedValue(detay);
  DosyaOnizlemeDialog.mockImplementation(({ dosya, onClose }) => dosya ? createPortal(<div role="dialog" aria-label="Dosya önizleme"><span>{dosya.ad}</span><button onClick={onClose}>Önizlemeyi kapat</button></div>, document.body) : null);
});

test('başlangıçta yalnız numaralı tarihli talepler görünür; içerik ve yükleme açılmadan istenmez', async () => {
  ac(); await screen.findByText('Firma A');
  expect(screen.getAllByText('Yeni')).toHaveLength(2);
  expect(screen.queryByText(/İndekste olsa/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Vergi Levhası yükle')).not.toBeInTheDocument();
  expect(svc.publicAc).not.toHaveBeenCalled(); expect(eskiSvc.publicBilgi).not.toHaveBeenCalled();
  expect(screen.getByRole('img', { name: 'GM Planlama amblemi' })).toHaveAttribute('src', '/brandmark-20261123.png');
});

test('talep açılışı kaydedilir; yalnız o talebin Yeni işareti söner, metin ve ekler açılır', async () => {
  ac(); const dugme = await screen.findByRole('button', { name: /Talep No: 1/ }); fireEvent.click(dugme);
  const metin = await screen.findByRole('region', { name: 'Talep 1 metni' });
  expect(metin).toContainHTML('<b>Yetkili</b>'); expect(metin).not.toHaveTextContent('kotu()');
  expect(screen.queryByText('Gönderilen mail')).not.toBeInTheDocument();
  expect(svc.publicAc).toHaveBeenCalledWith('group-token', 't1', { signal: expect.any(AbortSignal) });
  expect(screen.getAllByText('Yeni')).toHaveLength(1);
  expect(await screen.findByLabelText('Vergi Levhası yükle')).toBeInTheDocument();
  expect(eskiSvc.publicBilgi).toHaveBeenCalledWith('child-1');
  expect(screen.getByText('İmzalı gönderin.')).toBeInTheDocument();
  fireEvent.click(dugme); await waitFor(() => expect(screen.queryByRole('region', { name: 'Talep 1 metni' })).not.toBeInTheDocument());
});

test('yeni görünüm bilgi notunu tek satırda ve dosyayı açılan talebin anahtarıyla gönderir', async () => {
  eskiSvc.publicNedenKaydet.mockResolvedValue({ message: 'Not kaydedildi.' }); eskiSvc.publicYukle.mockResolvedValue({ message: 'Yüklendi.' });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  const not = await screen.findByLabelText('Vergi Levhası bilgi notu');
  expect(not.tagName).toBe('INPUT'); expect(screen.queryByRole('button', { name: 'Yükleyemiyorum' })).not.toBeInTheDocument();
  fireEvent.change(not, { target: { value: 'Belge yarın eklenecek.' } }); fireEvent.click(screen.getByRole('button', { name: 'Notu Kaydet' }));
  await waitFor(() => expect(eskiSvc.publicNedenKaydet).toHaveBeenCalledWith('child-1', { istenenEvrakId: 'e1', neden: 'Belge yarın eklenecek.' }));
  await screen.findByText('Not kaydedildi.');
  expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Vergi Levhası yükle'), { target: { files: [new File(['pdf'], 'vergi.pdf')] } });
  await waitFor(() => expect(eskiSvc.publicYukle).toHaveBeenCalled());
  expect(eskiSvc.publicYukle.mock.calls[0][0]).toBe('child-1');
  expect(eskiSvc.publicYukle.mock.calls[0][1].get('istenenEvrakId')).toBe('e1');
});

test('dosyalar tam olsa bile gönderim kendiliğinden yapılmaz; açık GÖNDER sonrası Gönderildi kalıcı gösterilir', async () => {
  let guncel = { ...detay, tamamlanma: { gelen: 1, istenen: 1, oran: 100 }, gonderildi: false };
  svc.publicAc.mockImplementation(async () => guncel); eskiSvc.publicBilgi.mockImplementation(async () => guncel);
  svc.publicGonder.mockImplementation(async () => {
    guncel = { ...guncel, gonderildi: true, gonderimTarihi: '2026-12-08T10:00:00Z' }; return guncel;
  });
  ac(); const baslik = await screen.findByRole('button', { name: /Talep No: 1/ }); fireEvent.click(baslik);
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  expect(svc.publicGonder).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'GÖNDER', exact: true }));
  expect(await screen.findByRole('button', { name: 'Gönderildi', exact: true })).toBeDisabled();
  expect(svc.publicGonder).toHaveBeenCalledWith('group-token', 't1', { signal: expect.any(AbortSignal) });
  fireEvent.click(baslik); fireEvent.click(baslik);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Gönderildi', exact: true })).toBeDisabled());
  expect(svc.publicGonder).toHaveBeenCalledTimes(1);
});

test('sonradan eklenen dosya gönderim durumunu yeniler; yükleme bitmeden yeniden GÖNDER yapılamaz', async () => {
  const tamam = { ...detay, tamamlanma: { gelen: 1, istenen: 1, oran: 100 }, gonderildi: true, gonderimTarihi: '2026-12-08T10:00:00Z' };
  svc.publicAc.mockResolvedValue(tamam); eskiSvc.publicBilgi.mockResolvedValueOnce(tamam).mockResolvedValue({ ...tamam, gonderildi: false, gonderimTarihi: null });
  let bitir; eskiSvc.publicYukle.mockImplementation(() => new Promise((resolve) => { bitir = resolve; }));
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  await screen.findByRole('button', { name: 'Gönderildi', exact: true });
  fireEvent.change(await screen.findByLabelText('Vergi Levhası yükle'), { target: { files: [new File(['pdf'], 'guncel-vergi.pdf')] } });
  await waitFor(() => expect(eskiSvc.publicYukle).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Gönderildi', exact: true })).toBeDisabled();
  expect(svc.publicGonder).not.toHaveBeenCalled();
  bitir({ message: 'Güncel dosya yüklendi.' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
});

test('sunucunun gönderim sırasında bulduğu eksik evrakların adları gösterilir ve Gönderildi yazılmaz', async () => {
  const tamam = { ...detay, tamamlanma: { gelen: 1, istenen: 1, oran: 100 } };
  svc.publicAc.mockResolvedValue(tamam); eskiSvc.publicBilgi.mockResolvedValue(tamam);
  svc.publicGonder.mockRejectedValue({ response: { data: { message: 'Eksik evrak var.', eksikEvraklar: ['Vergi Levhası', 'İmza Sirküleri'] } } });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'GÖNDER', exact: true }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Eksik evraklar: Vergi Levhası, İmza Sirküleri');
  expect(screen.queryByRole('button', { name: 'Gönderildi', exact: true })).not.toBeInTheDocument();
});

test('açılmayan veya yetkisi kapanan talepte metin ve dosya alanları açılmaz', async () => {
  svc.publicAc.mockRejectedValue({ response: { data: { message: 'Bağlantı kapatılmış.' } } });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 2/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Bağlantı kapatılmış.');
  expect(screen.queryByLabelText('Vergi Levhası yükle')).not.toBeInTheDocument();
  expect(eskiSvc.publicBilgi).not.toHaveBeenCalled();
});

test('ek indirmesi açılan talebin dosya kimliği ve çocuk anahtarıyla yapılır', async () => {
  eskiSvc.publicMailEkiIndir.mockResolvedValue({ data: new Blob(['pdf']) });
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:ek'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
    const ekler = within(await screen.findByRole('region', { name: 'Talep 1 ekleri' }));
    fireEvent.click(ekler.getByRole('button', { name: 'İndir', exact: true }));
    await waitFor(() => expect(eskiSvc.publicMailEkiIndir).toHaveBeenCalledWith('child-1', 'ek1'));
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:ek'));
  } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; click.mockRestore(); }
});

test.each(['Önizle', 'talimat.pdf'])('müşteride %s eki aynı sayfada açar; yalnız çocuk anahtarıyla ve iptal sinyaliyle yükler', async (dugmeAdi) => {
  const response = { data: new Blob(['pdf'], { type: 'application/pdf' }) };
  eskiSvc.publicMailEkiIndir.mockResolvedValue(response);
  const popup = jest.spyOn(window, 'open').mockImplementation(() => null);
  const download = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  localStorage.removeItem('token');
  try {
    ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
    const ekler = within(await screen.findByRole('region', { name: 'Talep 1 ekleri' }));
    fireEvent.click(ekler.getByRole('button', { name: dugmeAdi, exact: true }));
    const modal = await screen.findByRole('dialog', { name: 'Dosya önizleme' });
    expect(modal).toHaveTextContent('talimat.pdf');
    const descriptor = onizlemeDosyasi();
    expect(descriptor).toEqual(expect.objectContaining({ ad: 'talimat.pdf', mimeType: 'application/pdf', yukle: expect.any(Function) }));
    expect(eskiSvc.publicMailEkiIndir).not.toHaveBeenCalled();
    const controller = new AbortController();
    expect(await descriptor.yukle(controller.signal)).toBe(response);
    expect(eskiSvc.publicMailEkiIndir).toHaveBeenCalledWith('child-1', 'ek1', { signal: controller.signal });
    expect(popup).not.toHaveBeenCalled(); expect(download).not.toHaveBeenCalled();
    expect(localStorage.getItem('token')).toBeNull();
    fireEvent.click(within(modal).getByRole('button', { name: 'Önizlemeyi kapat' }));
    expect(screen.queryByRole('dialog', { name: 'Dosya önizleme' })).not.toBeInTheDocument();
  } finally { popup.mockRestore(); download.mockRestore(); }
});

test('müşteri bağlantısı değişince açık dosya ve eski talep ayrıntıları temizlenir', async () => {
  const Gecis = () => {
    const navigate = useNavigate();
    return <button onClick={() => navigate('/evrak-talep/other-group-token')}>Başka bağlantıya geç</button>;
  };
  svc.publicListe.mockImplementation(async (token) => token === 'group-token' ? index : { firmaAdi: 'Firma B', takipId: 'TT-2', talepler: [] });
  render(<MemoryRouter initialEntries={['/evrak-talep/group-token']}><Gecis /><Routes><Route path="/evrak-talep/:token" element={<Public />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  fireEvent.click(within(await screen.findByRole('region', { name: 'Talep 1 ekleri' })).getByRole('button', { name: 'Önizle', exact: true }));
  await screen.findByRole('dialog', { name: 'Dosya önizleme' });
  fireEvent.click(screen.getByRole('button', { name: 'Başka bağlantıya geç' }));
  await screen.findByRole('heading', { name: 'Firma B' });
  expect(screen.queryByRole('dialog', { name: 'Dosya önizleme' })).not.toBeInTheDocument();
  expect(onizlemeDosyasi()).toBeNull();
  expect(screen.queryByRole('region', { name: 'Talep 1 ekleri' })).not.toBeInTheDocument();
  expect(eskiSvc.publicMailEkiIndir).not.toHaveBeenCalled();
  expect(svc.publicListe).toHaveBeenLastCalledWith('other-group-token', { signal: expect.any(AbortSignal) });
});
