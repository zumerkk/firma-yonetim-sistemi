import React from 'react';
import { createPortal } from 'react-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import Public from './EvrakTalepPublic';
import DosyaOnizlemeDialog from '../../components/common/DosyaOnizlemeDialog';
import svc from '../../services/evrakTalepService';
import eskiSvc from '../../services/islemEvrakService';

jest.mock('../../services/evrakTalepService', () => ({ publicListe: jest.fn(), publicAc: jest.fn(), publicGonder: jest.fn(), publicPasifDosya: jest.fn() }));
jest.mock('../../services/islemEvrakService', () => ({ publicBilgi: jest.fn(), publicYukle: jest.fn(), publicNedenKaydet: jest.fn(), publicMailEkiIndir: jest.fn(), publicOrnekIndir: jest.fn(), publicEkBelgeEkle: jest.fn(), publicEkBelgeSil: jest.fn(), publicYuklenenIndir: jest.fn(), publicYuklenenSil: jest.fn() }));
jest.mock('../../components/common/DosyaOnizlemeDialog', () => ({ __esModule: true, default: jest.fn(({ dosya, onClose }) => dosya ? <div role="dialog" aria-label="Dosya önizleme"><span>{dosya.ad}</span><button onClick={onClose}>Önizlemeyi kapat</button></div> : null) }));
const index = { firmaAdi: 'Firma A', takipId: 'TT-1', talepler: [
  { _id: 't1', talepNo: 1, talepTarihi: '2026-12-05T12:00:00Z', yeni: true, metin: 'İndekste olsa da gizli içerik' },
  { _id: 't2', talepNo: 2, talepTarihi: '2026-12-05T13:00:00Z', yeni: true }
] };
const detay = { uploadToken: 'child-1', metin: '<p>Sayın <b>Yetkili</b></p><script>kotu()</script>', ekler: [{ id: 'ek1', dosyaAdi: 'talimat.pdf', aciklama: 'İmzalı gönderin.', mimeType: 'application/pdf' }],
  firmaAdi: 'Firma A', istenenEvraklar: [{ id: 'e1', ad: 'Vergi Levhası', dosyaGeldi: false, aciklamaGecerli: false }], maxUploadMB: 100, tamamlanma: { gelen: 0, istenen: 1, oran: 0 }, gonderildi: false, gonderimeHazir: false };
const ac = () => render(<MemoryRouter initialEntries={['/evrak-talep/group-token']}><Routes><Route path="/evrak-talep/:token" element={<Public />} /></Routes></MemoryRouter>);
const aciklamaSunucusu = ({ dosya = false, tumDosyalar = false, not = '', notGecerli = false, gonderildi = false } = {}) => {
  let satirlar = [
    { id: 'e1', ad: 'Vergi Levhası', dosyaGeldi: dosya || tumDosyalar, aciklamaGecerli: notGecerli, yuklenememeNedeni: not },
    { id: 'e2', ad: 'İmza Sirküleri', dosyaGeldi: tumDosyalar, aciklamaGecerli: notGecerli, yuklenememeNedeni: not }
  ];
  let iletildi = gonderildi;
  const oku = () => ({ ...detay, istenenEvraklar: satirlar, tamamlanma: { gelen: satirlar.filter((s) => s.dosyaGeldi).length, istenen: 2 },
    gonderimeHazir: satirlar.every((s) => s.dosyaGeldi || s.aciklamaGecerli), gonderildi: iletildi });
  const kaydet = ({ istenenEvrakId, neden }) => { satirlar = satirlar.map((s) => s.id === istenenEvrakId ? { ...s, yuklenememeNedeni: neden, aciklamaGecerli: true } : s); iletildi = false; };
  svc.publicAc.mockImplementation(async () => oku()); eskiSvc.publicBilgi.mockImplementation(async () => oku());
  eskiSvc.publicNedenKaydet.mockImplementation(async (_token, body) => { kaydet(body); return { message: 'Not kaydedildi.' }; });
  svc.publicGonder.mockImplementation(async () => { iletildi = true; return oku(); });
  return { oku, kaydet };
};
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

test('pasif müşteri talebi yalnız okumaya açılır, notlar ve dosyalar erişilebilir, gönderim devre dışıdır', async () => {
  svc.publicListe.mockResolvedValue({ ...index, talepler: [{ ...index.talepler[0], pasif: true, yeni: false }] });
  svc.publicAc.mockResolvedValue({ ...detay, pasif: true, uploadToken: undefined,
    istenenEvraklar: [{ id: 'e1', ad: 'Vergi Levhası', yuklenememeNedeni: 'Kaydedilmiş açıklama', ornekDosyalar: [{ indeks: 1, dosyaAdi: 'örnek.pdf' }] }],
    ekBelgeler: [{ id: 'ek-belge', ad: 'Kira' }], yuklenenEvraklar: [{ id: 'y1', dosyaAdi: 'vergi.pdf' }] });
  svc.publicPasifDosya.mockResolvedValue({ data: new Blob(['pdf']) });
  ac(); const baslik = await screen.findByRole('button', { name: /Talep No: 1/ });
  expect(baslik).toHaveStyle({ backgroundColor: '#979797' });
  fireEvent.click(baslik);
  expect(await screen.findByRole('region', { name: 'Talep 1 metni' })).toHaveTextContent('Sayın Yetkili');
  expect(screen.getByText('Bilgi notu: Kaydedilmiş açıklama')).toBeInTheDocument();
  expect(screen.getByText('Kira')).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(document.querySelector('input[type=file]')).toBeNull();
  expect(screen.queryByText('Ek belge ekle')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /vergi.pdf sil/ })).not.toBeInTheDocument();
  const gonder = screen.getByRole('button', { name: 'GÖNDER' });
  expect(gonder).toBeDisabled(); expect(gonder).toHaveStyle({ backgroundColor: '#979797' }); fireEvent.click(gonder);
  expect(eskiSvc.publicBilgi).not.toHaveBeenCalled(); expect(svc.publicGonder).not.toHaveBeenCalled();
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:dosya'); URL.revokeObjectURL = jest.fn();
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    fireEvent.click(screen.getByRole('button', { name: 'vergi.pdf indir' }));
    fireEvent.click(screen.getByRole('button', { name: 'örnek.pdf indir' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Talep 1 ekleri' })).getByRole('button', { name: 'İndir' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(3));
    expect(svc.publicPasifDosya).toHaveBeenCalledWith('group-token', 't1', 'yuklenen', 'y1', expect.any(Object));
    expect(svc.publicPasifDosya).toHaveBeenCalledWith('group-token', 't1', 'ornek', 'e1', expect.objectContaining({ ornek: 1 }));
    expect(svc.publicPasifDosya).toHaveBeenCalledWith('group-token', 't1', 'ek', 'ek1', expect.any(Object));
    expect(eskiSvc.publicMailEkiIndir).not.toHaveBeenCalled();
  } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; click.mockRestore(); }
});

describe('Müşterinin yüklediği evraklar', () => {
  const birinci = { id: 'y1', istenenEvrakId: 'e1', istenenEvrakAdi: 'Vergi Levhası', dosyaAdi: 'vergi.pdf',
    yuklemeTarihi: '2026-12-20T10:14:00Z', fileSize: 2048, mimeType: 'application/pdf' };
  const ikinci = { ...birinci, id: 'y2', yuklemeTarihi: '2026-12-21T10:14:00Z', fileSize: 3072 };
  const talep = (dosyalar) => ({ ...detay, yuklemeSilinebilir: true, yuklenenEvraklar: dosyalar, gonderimeHazir: !!dosyalar.length,
    istenenEvraklar: [{ ...detay.istenenEvraklar[0], geldiMi: !!dosyalar.length, dosyaGeldi: !!dosyalar.length,
      ornekDosyalar: [{ indeks: 0, dosyaAdi: 'örnek.pdf' }] }] });

  async function goster(veri) {
    eskiSvc.publicBilgi.mockResolvedValue(veri);
    ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
    await screen.findByLabelText('Vergi Levhası yükle');
  }

  test('sunucu izni yoksa dosya görüntülenebilir ancak silinemez', async () => {
    await goster({ ...talep([birinci]), yuklemeSilinebilir: false });
    expect(screen.getByRole('button', { name: 'vergi.pdf' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'vergi.pdf indir' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'vergi.pdf sil' })).not.toBeInTheDocument();
  });

  test('yükleme sonrası dosya ilgili satırda görünür, adıyla önizlenir ve aynı dosya indirilir', async () => {
    await goster(talep([]));
    eskiSvc.publicYukle.mockResolvedValueOnce({ message: 'Yüklendi.' });
    eskiSvc.publicBilgi.mockResolvedValueOnce({ ...talep([birinci]), ekBelgeler: [{ id: 'b1', ad: 'Sözleşme', geldiMi: true }],
      yuklenenEvraklar: [birinci, { id: 'ek1', istenenEvrakId: 'b1', dosyaAdi: 'ekimza.pdf' }, { id: 'x', istenenEvrakId: null, dosyaAdi: 'diğer.pdf' }] });
    fireEvent.change(screen.getByLabelText('Vergi Levhası yükle'), { target: { files: [new File(['vergi'], 'vergi.pdf')] } });
    const satir = within(await screen.findByRole('region', { name: 'Vergi Levhası için yüklediğiniz dosyalar' }));
    expect(satir.queryByText('örnek.pdf')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'örnek.pdf sil' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Sözleşme için yüklediğiniz dosyalar' })).getByRole('button', { name: 'ekimza.pdf sil' })).toBeEnabled();
    expect(within(screen.getByRole('region', { name: 'Diğer yüklediğiniz dosyalar' })).getByRole('button', { name: 'diğer.pdf indir' })).toBeEnabled();
    const belge = new Blob(['vergi']);
    eskiSvc.publicYuklenenIndir.mockResolvedValue({ data: belge });
    await waitFor(() => expect(satir.getByRole('button', { name: 'vergi.pdf' })).toBeEnabled());
    fireEvent.click(satir.getByRole('button', { name: 'vergi.pdf' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('vergi.pdf');
    const descriptor = DosyaOnizlemeDialog.mock.calls.find(([props]) => props.dosya?.ad === 'vergi.pdf')[0].dosya;
    const signal = new AbortController().signal;
    expect(descriptor.ad).toBe('vergi.pdf');
    expect((await descriptor.yukle(signal)).data).toBe(belge);
    expect(eskiSvc.publicYuklenenIndir).toHaveBeenCalledWith('child-1', 'y1', { signal });
    fireEvent.click(screen.getByRole('button', { name: 'Önizlemeyi kapat' }));
    const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:dosya'); URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      fireEvent.click(satir.getByRole('button', { name: 'vergi.pdf indir' }));
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
      expect(click.mock.instances[0].download).toBe('vergi.pdf');
      expect(URL.createObjectURL.mock.calls[0][0].size).toBe(belge.size);
      expect(eskiSvc.publicYuklenenIndir).toHaveBeenLastCalledWith('child-1', 'y1');
      expect(eskiSvc.publicOrnekIndir).not.toHaveBeenCalled();
      expect(eskiSvc.publicMailEkiIndir).not.toHaveBeenCalled();
    } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; click.mockRestore(); }
  });

  test('aynı isimli dosyalarda yalnız onaylanan kimlik silinir, son dosya silinince gönderim kapanır', async () => {
    await goster(talep([birinci, ikinci]));
    const onay = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    let bitir;
    eskiSvc.publicYuklenenSil.mockImplementationOnce(() => new Promise((resolve) => { bitir = resolve; })).mockResolvedValueOnce(talep([]));
    try {
      const sil = screen.getAllByRole('button', { name: 'vergi.pdf sil' })[1];
      fireEvent.click(sil);
      expect(onay.mock.calls[0][0]).toMatch(/vergi.pdf[\s\S]+3 KB/);
      expect(eskiSvc.publicYuklenenSil).not.toHaveBeenCalled();
      fireEvent.click(sil); fireEvent.click(sil);
      expect(eskiSvc.publicYuklenenSil).toHaveBeenCalledTimes(1);
      expect(eskiSvc.publicYuklenenSil).toHaveBeenCalledWith('child-1', 'y2');
      expect(screen.getByRole('button', { name: 'GÖNDER' })).toBeDisabled();
      await act(async () => bitir(talep([birinci])));
      expect(screen.getByRole('button', { name: 'GÖNDER' })).toBeEnabled();
      expect(screen.getByText(/2 KB/)).toBeInTheDocument();
      expect(screen.queryByText(/3 KB/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'vergi.pdf sil' }));
      await waitFor(() => expect(screen.queryByText('vergi.pdf')).not.toBeInTheDocument());
      expect(eskiSvc.publicYuklenenSil).toHaveBeenLastCalledWith('child-1', 'y1');
      expect(screen.getByRole('button', { name: 'GÖNDER' })).toBeDisabled();
      expect(screen.getByLabelText('Vergi Levhası yükle')).toBeEnabled();
      expect(screen.getByText('örnek.pdf')).toBeInTheDocument();
    } finally { onay.mockRestore(); }
  });

  test('silme hatası dosyayı kaldırmaz, gönderimden hemen sonra da silme ve yeniden yükleme mümkündür', async () => {
    await goster(talep([birinci]));
    const onay = jest.spyOn(window, 'confirm').mockReturnValue(true);
    eskiSvc.publicYuklenenSil.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Silme başarısız.' } } });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'vergi.pdf sil' }));
      expect(await screen.findByText('Silme başarısız.')).toBeVisible();
      expect(screen.getByRole('button', { name: 'vergi.pdf sil' })).toBeEnabled();
      svc.publicGonder.mockResolvedValueOnce({ ...talep([birinci]), gonderildi: true });
      await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER' })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: 'GÖNDER' }));
      await screen.findByRole('button', { name: 'Gönderildi' });
      const sil = screen.getByRole('button', { name: 'vergi.pdf sil' });
      expect(sil).toBeEnabled();
      expect(screen.getByRole('button', { name: 'vergi.pdf indir' })).toBeEnabled();
      eskiSvc.publicYuklenenSil.mockResolvedValueOnce(talep([]));
      fireEvent.click(sil);
      expect(onay).toHaveBeenLastCalledWith(expect.stringMatching(/yeniden göndermeniz gerekecek/));
      expect(await screen.findByRole('button', { name: 'GÖNDER' })).toBeDisabled();
      expect(screen.queryByText('vergi.pdf')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Vergi Levhası yükle')).toBeEnabled();
      const yeni = { ...birinci, id: 'y3', dosyaAdi: 'doğru.pdf' };
      eskiSvc.publicYukle.mockResolvedValueOnce({ message: 'Yüklendi.' });
      eskiSvc.publicBilgi.mockResolvedValue(talep([yeni]));
      fireEvent.change(screen.getByLabelText('Vergi Levhası yükle'), { target: { files: [new File(['pdf'], yeni.dosyaAdi)] } });
      await screen.findByRole('button', { name: 'doğru.pdf sil' });
      await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER' })).toBeEnabled());
      svc.publicGonder.mockResolvedValueOnce({ ...talep([yeni]), gonderildi: true });
      fireEvent.click(screen.getByRole('button', { name: 'GÖNDER' }));
      expect(await screen.findByRole('button', { name: 'Gönderildi' })).toBeDisabled();
      expect(svc.publicGonder).toHaveBeenCalledTimes(2);
    } finally { onay.mockRestore(); }
  });

  test('gönderilmiş talep bağlantıdan yeniden açıldığında silme onayı ve kalan dosyayla yeniden gönderim', async () => {
    const gonderilmis = { ...talep([birinci, ikinci]), gonderildi: true, gonderimTarihi: '2026-12-23T10:00:00Z' };
    svc.publicAc.mockResolvedValue(gonderilmis);
    await goster(gonderilmis);
    await screen.findByRole('button', { name: 'Gönderildi' });
    const onay = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    eskiSvc.publicYuklenenSil.mockResolvedValueOnce(talep([birinci]));
    try {
      const sil = screen.getAllByRole('button', { name: 'vergi.pdf sil' })[1];
      fireEvent.click(sil);
      expect(onay).toHaveBeenCalledWith(expect.stringMatching(/yeniden göndermeniz gerekecek/));
      expect(eskiSvc.publicYuklenenSil).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Gönderildi' })).toBeDisabled();
      fireEvent.click(sil);
      await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER' })).toBeEnabled());
      expect(eskiSvc.publicYuklenenSil).toHaveBeenCalledWith('child-1', 'y2');
      expect(screen.getByText(/2 KB/)).toBeVisible();
      expect(screen.queryByText(/3 KB/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Evraklarınız gönderildi/)).not.toBeInTheDocument();
    } finally { onay.mockRestore(); }
  });

  test('silme sırasında bağlantı kapanırsa önceki dosya ve işlem düğmeleri gizlenir', async () => {
    await goster(talep([birinci]));
    const onay = jest.spyOn(window, 'confirm').mockReturnValue(true);
    const hata = { response: { status: 410, data: { message: 'Bağlantının süresi doldu.' } } };
    eskiSvc.publicYuklenenSil.mockRejectedValueOnce(hata); eskiSvc.publicBilgi.mockRejectedValueOnce(hata);
    try {
      fireEvent.click(screen.getByRole('button', { name: 'vergi.pdf sil' }));
      await screen.findByText('Bağlantının süresi doldu.');
      expect(screen.queryByText('vergi.pdf')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Vergi Levhası yükle')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'GÖNDER' })).toBeDisabled();
    } finally { onay.mockRestore(); }
  });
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
  let guncel = { ...detay, tamamlanma: { gelen: 1, istenen: 1, oran: 100 }, gonderildi: false, gonderimeHazir: true,
    istenenEvraklar: [{ ...detay.istenenEvraklar[0], dosyaGeldi: true }] };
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
  const tamam = { ...detay, tamamlanma: { gelen: 1, istenen: 1, oran: 100 }, gonderildi: true, gonderimeHazir: true, gonderimTarihi: '2026-12-08T10:00:00Z',
    istenenEvraklar: [{ ...detay.istenenEvraklar[0], dosyaGeldi: true }] };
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
  const tamam = { ...detay, tamamlanma: { gelen: 1, istenen: 1, oran: 100 }, gonderimeHazir: true,
    istenenEvraklar: [{ ...detay.istenenEvraklar[0], dosyaGeldi: true }] };
  svc.publicAc.mockResolvedValue(tamam); eskiSvc.publicBilgi.mockResolvedValue(tamam);
  svc.publicGonder.mockRejectedValue({ response: { data: { message: 'Eksik evrak var.', eksikEvraklar: ['Vergi Levhası', 'İmza Sirküleri'] } } });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'GÖNDER', exact: true }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Eksik evraklar: Vergi Levhası, İmza Sirküleri');
  expect(screen.queryByRole('button', { name: 'Gönderildi', exact: true })).not.toBeInTheDocument();
});

test.each([true, false])('açıklama yazmak butonu açar; GÖNDER tüm taslakları kaydettikten sonra gerçek dosya sayısıyla gönderir (ilk dosya:%s)', async (dosya) => {
  const sunucu = aciklamaSunucusu({ dosya });
  const bitir = [];
  eskiSvc.publicNedenKaydet.mockImplementation((_token, body) => new Promise((resolve) => { bitir.push(() => { sunucu.kaydet(body); resolve({ message: 'Not kaydedildi.' }); }); }));
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  const ikinciNot = await screen.findByLabelText('İmza Sirküleri bilgi notu');
  expect(screen.getByText('YÜKLEDİĞİNİZ EVRAKLAR KAPATILDIĞINDA KAYITLI KALIR, DAHA SONRA DEVAM EDEBİLİRSİNİZ.')).toBeVisible();
  expect(screen.getByText('İstenen evrakların tamamını yükleyin. Yükleyemediğiniz evrakların yanına açıklama yazınız.')).toBeVisible();
  if (!dosya) fireEvent.change(screen.getByLabelText('Vergi Levhası bilgi notu'), { target: { value: 'Vergi belgesi hazırlanıyor.' } });
  fireEvent.change(ikinciNot, { target: { value: 'İmza belgesi yarın gönderilecek.' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  expect(eskiSvc.publicNedenKaydet).not.toHaveBeenCalled(); expect(svc.publicGonder).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'GÖNDER', exact: true }));
  await waitFor(() => expect(eskiSvc.publicNedenKaydet).toHaveBeenCalledTimes(1));
  expect(ikinciNot).toBeDisabled(); expect(svc.publicGonder).not.toHaveBeenCalled();
  const kayitSayisi = dosya ? 1 : 2;
  for (let i = 0; i < kayitSayisi; i += 1) {
    await waitFor(() => expect(eskiSvc.publicNedenKaydet).toHaveBeenCalledTimes(i + 1));
    expect(svc.publicGonder).not.toHaveBeenCalled();
    await act(async () => { bitir[i](); });
  }
  expect(await screen.findByRole('button', { name: 'Gönderildi', exact: true })).toBeDisabled();
  expect(svc.publicGonder).toHaveBeenCalledTimes(1); expect(sunucu.oku().tamamlanma.gelen).toBe(dosya ? 1 : 0);
});

test('açıklama kaydı başarısız olursa taslak korunur ve GÖNDER POST yapılmaz; aynı metinle yeniden denenir', async () => {
  aciklamaSunucusu({ dosya: true });
  eskiSvc.publicNedenKaydet.mockRejectedValueOnce({ response: { data: { message: 'Açıklama kaydı başarısız.' } } });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  fireEvent.change(await screen.findByLabelText('İmza Sirküleri bilgi notu'), { target: { value: 'İmza yenileniyor.' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'GÖNDER', exact: true }));
  await screen.findAllByText('Açıklama kaydı başarısız.');
  expect(screen.getByLabelText('İmza Sirküleri bilgi notu')).toHaveValue('İmza yenileniyor.');
  expect(svc.publicGonder).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'GÖNDER', exact: true }));
  await screen.findByRole('button', { name: 'Gönderildi', exact: true });
  expect(svc.publicGonder).toHaveBeenCalledTimes(1);
});

test('Notu Kaydet başarılı olup sonraki yenileme hata verirse yeni açıklama ekranda korunur', async () => {
  aciklamaSunucusu({ dosya: true });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  const not = await screen.findByLabelText('İmza Sirküleri bilgi notu');
  fireEvent.change(not, { target: { value: 'Yenileme başarısız olsa da bu açıklama korunmalı.' } });
  eskiSvc.publicBilgi.mockRejectedValueOnce({ response: { data: { message: 'Not sonrası yenileme başarısız.' } } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Notu Kaydet', exact: true })[1]);
  await screen.findByText('Not sonrası yenileme başarısız.');
  expect(not).toHaveValue('Yenileme başarısız olsa da bu açıklama korunmalı.'); expect(svc.publicGonder).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Notu Kaydet', exact: true })[1]).toBeEnabled());
  fireEvent.click(screen.getAllByRole('button', { name: 'Notu Kaydet', exact: true })[1]);
  await waitFor(() => expect(screen.queryByText('Not sonrası yenileme başarısız.')).not.toBeInTheDocument());
  expect(not).toHaveValue('Yenileme başarısız olsa da bu açıklama korunmalı.');
  expect(eskiSvc.publicNedenKaydet).toHaveBeenCalledTimes(2);
});

test('eski geçersiz not hazır sayılmaz; açık Notu Kaydet ile yenilenen açıklama tekrar açıldığında kalır', async () => {
  aciklamaSunucusu({ dosya: true, not: 'Eski not', notGecerli: false });
  const { unmount } = ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  const not = await screen.findByLabelText('İmza Sirküleri bilgi notu');
  expect(not).toHaveValue('Eski not'); expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeDisabled();
  fireEvent.change(not, { target: { value: '   ' } });
  expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeDisabled();
  fireEvent.change(not, { target: { value: 'Güncel açıklama' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Notu Kaydet', exact: true })[1]);
  await screen.findByText('Not kaydedildi.');
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  unmount(); ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  expect(await screen.findByLabelText('İmza Sirküleri bilgi notu')).toHaveValue('Güncel açıklama');
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  expect(svc.publicGonder).not.toHaveBeenCalled();
});

test('kaydedilmiş geçerli açıklamayı boşaltmak eksik dosyayı hazır göstermez', async () => {
  aciklamaSunucusu({ not: 'Kaydedilmiş açıklama', notGecerli: true });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  fireEvent.change(screen.getByLabelText('İmza Sirküleri bilgi notu'), { target: { value: ' \t ' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeDisabled());
  expect(svc.publicGonder).not.toHaveBeenCalled();
});

test('gönderilmiş talepte açıklama düzenlenince GÖNDER döner, başarılı kayıt ve gönderim sonrası Gönderildi olur', async () => {
  const sunucu = aciklamaSunucusu({ dosya: true, not: 'Önceki açıklama', notGecerli: true, gonderildi: true });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  await screen.findByRole('button', { name: 'Gönderildi', exact: true });
  fireEvent.change(await screen.findByLabelText('İmza Sirküleri bilgi notu'), { target: { value: 'Yeni açıklama' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'GÖNDER', exact: true })).toBeEnabled());
  expect(sunucu.oku().gonderildi).toBe(true); expect(eskiSvc.publicNedenKaydet).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'GÖNDER', exact: true }));
  await screen.findByRole('button', { name: 'Gönderildi', exact: true });
  expect(eskiSvc.publicNedenKaydet).toHaveBeenCalledWith('child-1', { istenenEvrakId: 'e2', neden: 'Yeni açıklama' });
  expect(svc.publicGonder).toHaveBeenCalledTimes(1);
});

test('dosyası zaten gelen satırdaki boş açıklama taslağı gönderilmiş talebi sonsuz GÖNDER durumuna düşürmez', async () => {
  aciklamaSunucusu({ tumDosyalar: true, not: 'Önceki not', notGecerli: true, gonderildi: true });
  ac(); fireEvent.click(await screen.findByRole('button', { name: /Talep No: 1/ }));
  await screen.findByRole('button', { name: 'Gönderildi', exact: true });
  fireEvent.change(await screen.findByLabelText('Vergi Levhası bilgi notu'), { target: { value: '  ' } });
  expect(screen.getByRole('button', { name: 'Gönderildi', exact: true })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'GÖNDER', exact: true })).not.toBeInTheDocument();
  expect(eskiSvc.publicNedenKaydet).not.toHaveBeenCalled(); expect(svc.publicGonder).not.toHaveBeenCalled();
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
