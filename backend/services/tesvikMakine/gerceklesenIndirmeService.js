const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createWriteStream } = require('node:fs');
const archiver = require('archiver');
const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const { PDFDocument } = require('pdf-lib');
const MachineProcess = require('../../models/MachineProcess');
const HarcamaKalemi = require('../../models/HarcamaKalemi');
const { harcamaTuru } = require('../../constants/harcama');
const { EVRAK_BOYUTU } = require('../../constants/faturaEvrak');
const { dosyaAdiDuzelt } = require('../../utils/dosyaAdiKodlama');
const resolver = require('./certificateResolver');
const mps = require('./machineProcessService');
const depo = require('./faturaEvrakDeposu');

const LISTELER = {
  local: { kod: '01', ad: 'Gerçekleşen Yerli Liste' },
  import: { kod: '02', ad: 'Gerçekleşen İthal Liste' },
  diger: { kod: '03', ad: 'Diğer Harcamalar' },
  bina: { kod: '04', ad: 'Bina İnşaat Harcamaları' },
  arazi: { kod: '05', ad: 'Arazi-Arsa Harcamaları' }
};
const ITHAL_SIRASI = ['beyanname_pdf', 'yurtdisi_fatura_pdf', 'yevmiye_pdf', 'arsiv'];
const YERLI_SIRASI = ['fatura_pdf', 'fatura_xml', 'yevmiye_pdf', 'arsiv'];
const EN_COK_DOSYA = 2000;
const EN_COK_KALEM = 10000;
const EN_COK_TOPLAM = 512 * 1024 * 1024;
const EN_COK_BIRLESIM = 64 * 1024 * 1024;
const EN_COK_SAYFA = 2000;
let hazirlanan = false;

const hata = (status, message) => Object.assign(new Error(message), { status });
// Excel tarih hücrelerinde saat dilimi yok. Kayıt anını sunucu saatinden bağımsız
// olarak İstanbul'daki takvim ve saat değerleriyle, sıralanabilir tarih olarak yaz.
const istanbul = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
function kayitZamani(deger) {
  if (!deger) return null;
  const an = new Date(deger);
  if (!Number.isFinite(an.getTime())) return null;
  const { year, month, day, hour, minute, second } = Object.fromEntries(
    istanbul.formatToParts(an).map(({ type, value }) => [type, value])
  );
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second, an.getUTCMilliseconds()));
}

// Tarihler Excel'de sıralanabilir tarih hücresi olarak kalır. Yerel saat dilimi
// dönüşümü uygulamadan kayda alınan takvim günü kullanılır.
const tarih = (deger) => {
  if (!deger) return null;
  const metin = deger instanceof Date ? deger.toISOString() : String(deger);
  const gun = /^(\d{4})-(\d{2})-(\d{2})/.exec(metin);
  if (!gun) throw hata(422, 'İndirilecek kayıtta geçersiz tarih var. Tarih bilgisini kontrol edin.');
  const sonuc = new Date(Date.UTC(Number(gun[1]), Number(gun[2]) - 1, Number(gun[3])));
  if (sonuc.toISOString().slice(0, 10) !== gun[0]) throw hata(422, 'İndirilecek kayıtta geçersiz tarih var. Tarih bilgisini kontrol edin.');
  return sonuc;
};
const durdurulduMu = (signal) => { if (signal?.aborted) throw hata(499, 'İndirme isteği iptal edildi.'); };

function dosyaAdi(ad, yedek) {
  return dosyaAdiDuzelt(String(ad || '')).normalize('NFKC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '_').replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '').trim().slice(0, 140) || yedek;
}

function evrakDosyaAdi(evrak, sira) {
  if (evrak.tur !== 'arsiv') return dosyaAdi(evrak.dosyaAdi, `evrak-${sira}.${evrak.tur === 'fatura_xml' ? 'xml' : 'pdf'}`);
  // Uzun adlarda da arşivin uzantısı korunsun ve klasördeki dosya adı 255 baytı geçmesin.
  const uzanti = evrak.mimeType === 'application/vnd.rar' ? '.rar' : '.zip';
  const kok = dosyaAdi(String(evrak.dosyaAdi || '').replace(/\.(zip|rar)$/i, ''), `evrak-${sira}`);
  let sonuc = '';
  for (const harf of kok) {
    if (Buffer.byteLength(sonuc + harf) > 220) break;
    sonuc += harf;
  }
  return sonuc + uzanti;
}

function beyannamePdfAdi(no, kalemIndex, kullanilanAdlar) {
  let ad = dosyaAdi(no, `Beyanname-${String(kalemIndex + 1).padStart(3, '0')}`);
  // Windows aygıt adları uzantı eklense de dosya adı olarak kullanılamaz.
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(ad)) ad = `_${ad}`;
  let sonAd = `${ad}.pdf`;
  let sira = 2;
  while (kullanilanAdlar.has(sonAd.toLowerCase())) sonAd = `${ad}_${sira++}.pdf`;
  kullanilanAdlar.add(sonAd.toLowerCase());
  return sonAd;
}

function belgeNumarasi(cert) {
  const no = String(cert.belgeYonetimi?.belgeNo || '').trim();
  if (!/^\d{1,6}$/.test(no)) throw hata(400, 'İndirme için belge numarası 1–6 rakamdan oluşmalıdır. Belge künye bilgisini kontrol edin.');
  return no.padStart(6, '0');
}

function klasorAdi(sira, liste, belgeNo) {
  if (!Number.isInteger(sira) || sira < 1 || sira > 9999) throw hata(422, 'Liste sıra numarası 1–9999 arasında olmalıdır.');
  return `${String(sira).padStart(4, '0')}${LISTELER[liste].kod}${belgeNo}`;
}

async function gruplariOku({ tesvikModel, tesvikId, liste }, cert, belgeNo) {
  const kapsam = { tesvikModel, tesvikId: cert._id };
  if (liste === 'local' || liste === 'import') {
    const procs = await MachineProcess.find({ ...kapsam, listType: liste })
      .select('rowId listType currency invoiceRealizedValue invoiceRealizedQty invoiceNo invoiceDate faturaKalemleriKaydedildi faturalar')
      .schemaLevelProjections(false).lean();
    const harita = new Map(procs.map((p) => [String(p.rowId), p]));
    const gruplar = [];
    const gorulen = new Set();
    const satirlar = resolver.listFor(cert, liste);
    for (let i = 0; i < satirlar.length; i += 1) {
      const satir = satirlar[i];
      if (!satir || satir.silinmeTarihi) continue;
      const proc = harita.get(String(satir.rowId));
      const kalemler = proc ? mps.faturaKalemleriniOku(proc) : [];
      if (!kalemler.length && !proc?.faturaKalemleriKaydedildi && Number(satir.gerceklesenTutar) > 0) {
        kalemler.push({ tutar: satir.gerceklesenTutar, tutarParaBirimi: 'TRY', adet: satir.gerceklesenAdet });
      }
      if (!kalemler.length) continue;
      const sira = Number(satir.siraNo) || i + 1;
      const klasor = klasorAdi(sira, liste, belgeNo);
      if (gorulen.has(klasor)) throw hata(422, 'Girilmiş kalemlerin liste sıra numaraları aynı. Makine listesindeki sıra numaralarını kontrol edin.');
      gorulen.add(klasor);
      gruplar.push({ sira, klasor, makine: resolver.extractMachineFields(satir, liste), baglam: proc || { listType: liste }, kalemler });
    }
    return gruplar.sort((a, b) => a.sira - b.sira);
  }
  // Fatura tarihine ve gider türüne göre yeniden numaralandırma yapılmaz: giriş sırası korunur.
  const kalemler = await HarcamaKalemi.find({ ...kapsam, kategori: liste, silinmeTarihi: null })
    .select('+evraklar.depo').sort({ createdAt: 1, _id: 1 }).lean();
  return kalemler.map((kalem, i) => ({ sira: i + 1, klasor: klasorAdi(i + 1, liste, belgeNo), kalemler: [kalem] }));
}

function evraklariSirala(grup, liste) {
  const turler = liste === 'import' ? ITHAL_SIRASI : YERLI_SIRASI;
  const evraklar = [];
  grup.kalemler.forEach((kalem, kalemIndex) => {
    (kalem.evraklar || []).forEach((evrak, dosyaIndex) => {
      if (!turler.includes(evrak.tur)) throw hata(422, `${grup.klasor}: desteklenmeyen evrak türü var. Evrakları kontrol edin.`);
      evraklar.push({ evrak, kalemIndex, dosyaIndex });
    });
  });
  return evraklar.sort((a, b) => turler.indexOf(a.evrak.tur) - turler.indexOf(b.evrak.tur)
    || a.kalemIndex - b.kalemIndex || a.dosyaIndex - b.dosyaIndex);
}

function tabloOlustur({ cert, belgeNo, liste, gruplar }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GM Planlama';
  const ws = wb.addWorksheet('Gerçekleşen Liste', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    ['Sıra No', 'sira', 10], ['Klasör', 'klasor', 18], ['Belge No', 'belgeNo', 12], ['Firma', 'firma', 40],
    ['Liste', 'liste', 28], ['Makine ID', 'makineId', 15], ['GTİP', 'gtip', 18], ['Makine Adı', 'makineAdi', 50],
    ['Kalem Sırası', 'kalemSirasi', 13], ['Harcama Türü', 'harcamaTuru', 30],
    [liste === 'import' ? 'Beyanname Tarihi' : 'Fatura Tarihi', 'tarih', 18],
    [liste === 'import' ? 'Beyanname No' : 'Fatura No', 'no', 22],
    ['Yevmiye No', 'yevmiyeNo', 20], ['Yevmiye Tarihi', 'yevmiyeTarihi', 18], ['Kalem İçeriği', 'icerik', 50],
    ['Adet', 'adet', 12], ['Tutar TL', 'tutarTl', 18], ['Kaydedilen Tutar', 'tutar', 20], ['Para Birimi', 'paraBirimi', 14],
    ['Finansal Kiralama', 'finansalKiralama', 20], ['Giren Adı', 'giren', 25], ['Evrak Sayısı', 'evrakSayisi', 14],
    ['Kayıt Tarihi ve Saati', 'kayitZamani', 25], ['Kayıt Kaynağı', 'kaynak', 20]
  ].map(([header, key, width]) => ({ header, key, width }));
  for (const grup of gruplar) {
    grup.kalemler.forEach((kalem, i) => {
      const paraBirimi = grup.makine ? mps.faturaKalemiParaBirimi(kalem, grup.baglam) : 'TRY';
      // Eski özetlerden üretilen geçici kalemdeki varsayılan tarih ve kaynak gerçek kayıt bilgisi değildir.
      const kayit = !grup.makine || grup.baglam.faturalar?.length ? kalem : null;
      ws.addRow({
        sira: grup.sira, klasor: grup.klasor, belgeNo, firma: cert.yatirimciUnvan || '', liste: LISTELER[liste].ad,
        makineId: grup.makine?.makineId || '', gtip: grup.makine?.gtipNo || '', makineAdi: grup.makine?.machineName || '',
        kalemSirasi: i + 1, harcamaTuru: harcamaTuru(liste, kalem.altKategori, true)?.etiket || '',
        tarih: tarih(kalem.tarih), no: kalem.no || '', yevmiyeNo: kalem.yevmiyeNo || '', yevmiyeTarihi: tarih(kalem.yevmiyeTarihi),
        icerik: kalem.icerik || '', adet: kalem.adet ?? 0,
        tutarTl: grup.makine ? mps.faturaKalemiTlTutari(kalem, paraBirimi) : kalem.tutar,
        tutar: kalem.tutar ?? 0, paraBirimi, finansalKiralama: kalem.finansalKiralamaMi === true ? 'Evet' : 'Hayır',
        giren: kalem.girenAdi || '', evrakSayisi: kalem.evraklar?.length || 0,
        kayitZamani: kayitZamani(grup.makine ? kayit?.girisTarihi : kayit.createdAt),
        kaynak: kayit?.kaynak === 'firma' ? 'Müşteri' : kayit?.kaynak === 'personel' ? 'Danışman' : ''
      });
    });
  }
  for (const key of ['adet', 'tutarTl', 'tutar']) ws.getColumn(key).numFmt = '#,##0.00';
  for (const key of ['tarih', 'yevmiyeTarihi']) ws.getColumn(key).numFmt = 'dd.mm.yyyy';
  ws.getColumn('kayitZamani').numFmt = 'dd.mm.yyyy hh:mm:ss';
  const evrak = wb.addWorksheet('Evraklar', { views: [{ state: 'frozen', ySplit: 1 }] });
  evrak.columns = [
    ['Klasör', 'klasor', 18], ['Kalem Sırası', 'kalemSirasi', 14], ['Fatura / Beyanname No', 'no', 24],
    ['Evrak Türü', 'tur', 25], ['Orijinal Dosya Adı', 'orijinalAd', 55], ['Arşivdeki Dosya', 'arsivYolu', 70],
    ['İlk Sayfa', 'ilkSayfa', 12], ['Son Sayfa', 'sonSayfa', 12]
  ].map(([header, key, width]) => ({ header, key, width }));
  for (const sheet of [ws, evrak]) {
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF176A99' } };
    sheet.getRow(1).height = 28;
    sheet.eachRow((row) => { row.alignment = { vertical: 'middle', wrapText: true }; });
  }
  return { wb, evrak };
}

async function zipYaz(klasor, dosyaYolu, signal) {
  await new Promise((resolve, reject) => {
    const zip = archiver('zip', { zlib: { level: 6 } });
    const cikti = createWriteStream(dosyaYolu, { mode: 0o600, flags: 'wx' });
    const iptal = () => { zip.abort(); cikti.destroy(hata(499, 'İndirme isteği iptal edildi.')); };
    const temizle = () => signal?.removeEventListener('abort', iptal);
    cikti.once('close', () => { temizle(); resolve(); });
    cikti.once('error', (error) => { temizle(); zip.abort(); reject(error); });
    zip.once('error', (error) => { temizle(); cikti.destroy(); reject(error); });
    zip.once('warning', (error) => { temizle(); zip.abort(); cikti.destroy(); reject(error); });
    signal?.addEventListener('abort', iptal, { once: true });
    zip.pipe(cikti);
    zip.directory(klasor, false);
    zip.finalize().catch(reject);
  });
  durdurulduMu(signal);
}

async function hazirla({ tesvikModel, tesvikId, liste, signal }) {
  if (!Object.hasOwn(LISTELER, liste)) throw hata(400, 'Geçersiz gerçekleşen liste türü.');
  if (!['Tesvik', 'YeniTesvik'].includes(tesvikModel)) throw hata(400, 'Geçersiz teşvik belge türü.');
  if (!mongoose.isObjectIdOrHexString(tesvikId)) throw hata(404, 'Teşvik belgesi bulunamadı.');
  if (hazirlanan) throw hata(429, 'Bir indirme hazırlanıyor. Tamamlandıktan sonra tekrar deneyin.');
  hazirlanan = true;
  let gecici;
  try {
    durdurulduMu(signal);
    const cert = await resolver.modelFor(tesvikModel).findById(tesvikId).select('belgeYonetimi.belgeNo yatirimciUnvan makineListeleri').lean();
    if (!cert) throw hata(404, 'Teşvik belgesi bulunamadı.');
    const belgeNo = belgeNumarasi(cert);
    const gruplar = await gruplariOku({ tesvikModel, tesvikId, liste }, cert, belgeNo);
    if (!gruplar.length) throw hata(404, 'Bu listede indirmeye hazır girilmiş kalem bulunmuyor.');
    const kalemSayisi = gruplar.reduce((sum, g) => sum + g.kalemler.length, 0);
    if (kalemSayisi > EN_COK_KALEM) throw hata(413, 'Tek indirmede en fazla 10.000 kalem hazırlanabilir.');
    let dosyaSayisi = 0;
    let toplam = 0;
    for (const grup of gruplar) {
      grup.evraklar = evraklariSirala(grup, liste);
      dosyaSayisi += grup.evraklar.length;
      const grupBoyutu = grup.evraklar.reduce((sum, { evrak }) => sum + (Number(evrak.fileSize) || 0), 0);
      if (liste === 'import' && grupBoyutu > EN_COK_BIRLESIM) throw hata(413, `${grup.klasor}: birleştirilecek ithal evraklar en fazla 64 MB olabilir.`);
      toplam += grupBoyutu;
    }
    if (dosyaSayisi > EN_COK_DOSYA || toplam > EN_COK_TOPLAM) throw hata(413, 'Tek indirmede en fazla 2.000 dosya ve toplam 512 MB evrak hazırlanabilir.');
    gecici = await fs.mkdtemp(path.join(os.tmpdir(), 'gm-gerceklesen-'));
    await fs.chmod(gecici, 0o700);
    const icerik = path.join(gecici, 'icerik');
    await fs.mkdir(icerik, { mode: 0o700 });
    const { wb, evrak: evrakTablosu } = tabloOlustur({ cert, belgeNo, liste, gruplar });
    let gercekBoyut = 0;
    for (const grup of gruplar) {
      durdurulduMu(signal);
      const grupYolu = path.join(icerik, grup.klasor);
      await fs.mkdir(grupYolu, { mode: 0o700 });
      const birlesimler = liste === 'import' ? new Map() : null;
      const kullanilanAdlar = new Set();
      let birlesimBoyutu = 0;
      let toplamSayfa = 0;
      for (let i = 0; i < grup.evraklar.length; i += 1) {
        durdurulduMu(signal);
        const { evrak, kalemIndex, dosyaIndex } = grup.evraklar[i];
        const etiket = `${grup.klasor} / ${dosyaAdi(evrak.dosyaAdi, 'evrak')}`;
        let buffer;
        try { buffer = await depo.oku(evrak.depo); }
        catch { throw hata(502, `${etiket}: evrak depodan alınamadı. Yeniden yüklenmesi veya depo erişiminin kontrol edilmesi gerekiyor.`); }
        durdurulduMu(signal);
        if (!buffer?.length || buffer.length > EVRAK_BOYUTU) throw hata(422, `${etiket}: evrak boş veya 10 MB sınırını aşıyor.`);
        gercekBoyut += buffer.length;
        if (gercekBoyut > EN_COK_TOPLAM) throw hata(413, 'İndirilecek evrakların toplamı 512 MB sınırını aşıyor.');
        let arsivYolu;
        let ilkSayfa;
        let sonSayfa;
        if (birlesimler && evrak.tur !== 'arsiv') {
          const no = String(grup.kalemler[kalemIndex].no || '').trim();
          const anahtar = no ? `no:${no}` : `kalem:${kalemIndex}`;
          if (!birlesimler.has(anahtar)) {
            birlesimler.set(anahtar, { pdf: await PDFDocument.create(), sayfa: 0,
              dosyaAdi: beyannamePdfAdi(no, kalemIndex, kullanilanAdlar) });
          }
          const birlesim = birlesimler.get(anahtar);
          birlesimBoyutu += buffer.length;
          if (birlesimBoyutu > EN_COK_BIRLESIM) throw hata(413, `${grup.klasor}: birleştirilecek ithal evraklar en fazla 64 MB olabilir.`);
          try {
            const pdf = await PDFDocument.load(buffer, { throwOnInvalidObject: true, updateMetadata: false });
            const sayfalar = pdf.getPageIndices();
            if (!sayfalar.length) throw new Error('Boş PDF');
            if (toplamSayfa + sayfalar.length > EN_COK_SAYFA) throw hata(413, `${grup.klasor}: birleştirilen PDF'ler toplam en fazla 2.000 sayfa olabilir.`);
            const kopyalar = await birlesim.pdf.copyPages(pdf, sayfalar);
            ilkSayfa = birlesim.sayfa + 1;
            kopyalar.forEach((p) => birlesim.pdf.addPage(p));
            birlesim.sayfa += kopyalar.length;
            toplamSayfa += kopyalar.length;
            sonSayfa = birlesim.sayfa;
          } catch (error) {
            if (error.status) throw error;
            throw hata(422, `${etiket}: PDF okunamadı veya şifreli. Bu evrakı geçerli, şifresiz PDF olarak yeniden yükleyin.`);
          }
          arsivYolu = `${grup.klasor}/${birlesim.dosyaAdi}`;
        } else {
          const ad = `${String(kalemIndex + 1).padStart(3, '0')}_${evrak.tur}_${String(dosyaIndex + 1).padStart(3, '0')}_${evrakDosyaAdi(evrak, i + 1)}`;
          arsivYolu = `${grup.klasor}/${ad}`;
          await fs.writeFile(path.join(grupYolu, ad), buffer, { mode: 0o600, flag: 'wx' });
        }
        evrakTablosu.addRow({ klasor: grup.klasor, kalemSirasi: kalemIndex + 1, no: grup.kalemler[kalemIndex].no || '',
          tur: evrak.tur, orijinalAd: dosyaAdiDuzelt(evrak.dosyaAdi), arsivYolu, ilkSayfa, sonSayfa });
      }
      for (const birlesim of birlesimler?.values() || []) {
        await fs.writeFile(path.join(grupYolu, birlesim.dosyaAdi), await birlesim.pdf.save(), { mode: 0o600, flag: 'wx' });
      }
    }
    durdurulduMu(signal);
    for (const sheet of wb.worksheets) {
      sheet.autoFilter = { from: 'A1', to: { row: sheet.rowCount, column: sheet.columnCount } };
    }
    await wb.xlsx.writeFile(path.join(icerik, 'Gerceklesen-Liste.xlsx'));
    const dosyaYolu = path.join(gecici, 'arsiv.zip');
    await zipYaz(icerik, dosyaYolu, signal);
    return { dosyaYolu, dosyaAdi: `gerceklesen-${liste}-${belgeNo}.zip`, temizle: () => fs.rm(gecici, { recursive: true, force: true }) };
  } catch (error) {
    if (gecici) await fs.rm(gecici, { recursive: true, force: true });
    throw error;
  } finally { hazirlanan = false; }
}

module.exports = { hazirla };
