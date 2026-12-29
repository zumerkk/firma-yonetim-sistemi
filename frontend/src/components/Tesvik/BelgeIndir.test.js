import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import BelgeIndir from './BelgeIndir';
import svc from '../../services/tesvikMakineService';
import { exportTesvikToPdf } from '../../utils/musteriGorunumPdf';
import { silinenMakineleriGetir } from '../../utils/silinenMakineler';

jest.mock('../../services/tesvikMakineService', () => ({ getCertificateView: jest.fn() }));
jest.mock('../../utils/musteriGorunumPdf', () => ({ exportTesvikToPdf: jest.fn() }));
jest.mock('../../utils/silinenMakineler', () => ({ silinenMakineleriGetir: jest.fn() }));

const kaynak = {
  belge: {
    belgeYonetimi: { belgeNo: '999' },
    makineListeleri: {
      yerli: [
        { siraNo: 5, makineId: '1', adiVeOzelligi: 'Ütü' },
        { siraNo: 1, makineId: '1', adiVeOzelligi: 'Torna' },
        { siraNo: 7, adiVeOzelligi: 'Silinmiş', silinmeTarihi: '2026-12-18' }
      ],
      ithal: [{ siraNo: 5, adiVeOzelligi: 'İlk ithal' }, { siraNo: 8, adiVeOzelligi: 'Diğer ithal' }]
    }
  },
  etiketler: { konu: 'Gıda', oecd: 'Yüksek' }
};
const tikla = name => fireEvent.click(screen.getByRole('button', { name }));
const isaretle = name => fireEvent.click(screen.getByRole('checkbox', { name }));

beforeEach(() => {
  jest.resetAllMocks();
  svc.getCertificateView.mockResolvedValue(kaynak);
  silinenMakineleriGetir.mockResolvedValue({ yerli: [], ithal: [] });
});

test.each([['Tesvik', 'tesvik', 'eski'], ['YeniTesvik', 'yeni-tesvik', 'yeni']])(
  'personel %s tam PDF için müşteri görünümünü ve son revizyonu kullanır', async (model, yol, tur) => {
    render(<BelgeIndir tesvikModel={model} tesvikId="belge1" />);
    expect(svc.getCertificateView).not.toHaveBeenCalled();
    tikla('Belge İndir');
    fireEvent.click(await screen.findByText('Tüm Belge İndir'));
    await waitFor(() => expect(exportTesvikToPdf).toHaveBeenCalledTimes(1));
    const [veri, ayar] = exportTesvikToPdf.mock.calls[0];
    expect(silinenMakineleriGetir).toHaveBeenCalledWith(yol, 'belge1');
    expect(veri).toEqual(kaynak.belge);
    expect(ayar).toMatchObject({ tur, silinenler: { yerli: [], ithal: [] } });
    expect(ayar.bolumler).toBeUndefined();
    expect(ayar.oecdGoster('x')).toBe('Yüksek');
  }
);

test('müşteri için yalnız seçilen kalemler gider, arama satırları kaydırmaz ve yeni seçim sıfırdan başlar', async () => {
  render(<BelgeIndir veri={{ ...kaynak, tur: 'yeni' }} />);
  tikla('Belge İndir');
  tikla('Seçmeli Belge İndir');
  const indir = screen.getByRole('button', { name: 'Seçilenleri İndir' });
  expect(indir).toBeDisabled();
  isaretle('Ürün Bilgileri');
  isaretle(/Onaylı Yerli Liste/);
  fireEvent.click(screen.getByRole('radio', { name: 'Yerli Liste Kalem Seç' }));
  expect(indir).toBeDisabled();
  expect(screen.queryByText(/Silinmiş/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Yerli makine ara'), { target: { value: 'utu' } });
  isaretle(/Ütü/);
  isaretle(/Onaylı İthal Liste/);
  fireEvent.click(screen.getByRole('radio', { name: 'İthal Liste Kalem Seç' }));
  expect(indir).toBeDisabled();
  isaretle(/Diğer ithal/);
  fireEvent.click(indir);
  await waitFor(() => expect(exportTesvikToPdf).toHaveBeenCalledTimes(1));
  const [veri, ayar] = exportTesvikToPdf.mock.calls[0];
  expect(veri.makineListeleri).toEqual({
    yerli: [kaynak.belge.makineListeleri.yerli[0]], ithal: [kaynak.belge.makineListeleri.ithal[1]]
  });
  expect(ayar.bolumler).toEqual(['urun', 'yerli', 'ithal']);
  expect(svc.getCertificateView).not.toHaveBeenCalled();
  expect(silinenMakineleriGetir).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  tikla('Belge İndir');
  tikla('Seçmeli Belge İndir');
  expect(screen.getByRole('button', { name: 'Seçilenleri İndir' })).toBeDisabled();
});

test('listenin tamamı yalnız aktif kalemleri alır, yazma hatası tekrar denenebilir', async () => {
  exportTesvikToPdf.mockRejectedValueOnce(new Error('yazı tipi'));
  render(<BelgeIndir veri={{ ...kaynak, tur: 'eski' }} />);
  tikla('Belge İndir');
  tikla('Seçmeli Belge İndir');
  isaretle(/Onaylı Yerli Liste/);
  tikla('Seçilenleri İndir');
  expect(await screen.findByRole('alert')).toHaveTextContent('PDF hazırlanamadı');
  tikla('Seçilenleri İndir');
  await waitFor(() => expect(exportTesvikToPdf).toHaveBeenCalledTimes(2));
  const [veri, ayar] = exportTesvikToPdf.mock.calls[1];
  expect(veri.makineListeleri.yerli.map(x => x.siraNo)).toEqual([1, 5]);
  expect(veri.makineListeleri.ithal).toEqual([]);
  expect(ayar.bolumler).toEqual(['yerli']);
});

test('müşteri tam çıktı alırken personele özel revizyonlar istenmez', async () => {
  render(<BelgeIndir veri={{ ...kaynak, tur: 'yeni' }} />);
  tikla('Belge İndir');
  tikla('Tüm Belge İndir');
  await waitFor(() => expect(exportTesvikToPdf).toHaveBeenCalledTimes(1));
  expect(exportTesvikToPdf).toHaveBeenCalledWith(kaynak.belge, expect.objectContaining({ tur: 'yeni' }));
  expect(silinenMakineleriGetir).not.toHaveBeenCalled();
  expect(svc.getCertificateView).not.toHaveBeenCalled();
});
