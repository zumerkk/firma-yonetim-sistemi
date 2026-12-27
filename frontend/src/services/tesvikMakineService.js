// 🛠️ Teşvik Makine Teçhizat Yönetimi - Frontend API servisi
import api, { uploadPost, uploadPatch } from '../utils/axios';

const base = '/tesvik-makine';
const d = (r) => r.data?.data;
const harcamaYolu = (model, belgeId) => `${base}/certificates/${model}/${belgeId}/harcamalar`;
const finansmanYolu = (model, belgeId) => `${base}/certificates/${model}/${belgeId}/finansman`;
const musteriBelgeYolu = (token) => `/musteri-belge/${encodeURIComponent(token)}`;
const veriYaz = (method, url, veri, options) => {
  if (veri instanceof FormData) return (method === 'post' ? uploadPost : uploadPatch)(url, veri, options).then(d);
  return (options === undefined ? api[method](url, veri) : api[method](url, veri, options)).then(d);
};

const tesvikMakineService = {
  // Meta & dashboard
  meta: () => api.get(`${base}/meta`).then(d),
  dashboard: () => api.get(`${base}/dashboard`).then(d),
  notifications: () => api.get(`${base}/notifications`).then((r) => r.data),
  markNotificationsSeen: (ids) => api.post(`${base}/notifications/seen`, { ids }).then((r) => r.data),

  // Sertifika (teşvik belgesi)
  listCertificates: (params = {}) => api.get(`${base}/certificates`, { params }).then((r) => r.data),
  getCertificate: (m, id) => api.get(`${base}/certificates/${m}/${id}`).then(d),
  getCertificateView: (m, id, { signal } = {}) =>
    api.get(`${base}/certificates/${encodeURIComponent(m)}/${encodeURIComponent(id)}/belge-gorunumu`, { signal }).then(d),
  getMachines: (m, id) => api.get(`${base}/certificates/${m}/${id}/machines`).then(d),
  getCertMails: (m, id) => api.get(`${base}/certificates/${m}/${id}/mails`).then(d),
  getCertDocuments: (m, id) => api.get(`${base}/certificates/${m}/${id}/documents`).then(d),
  getCertReminders: (m, id) => api.get(`${base}/certificates/${m}/${id}/reminders`).then(d),
  getCertTimeline: (m, id) => api.get(`${base}/certificates/${m}/${id}/timeline`).then(d),
  harcamalariGetir: (m, id, { signal } = {}) => api.get(harcamaYolu(m, id), { signal }).then(d),
  harcamaEkle: (m, id, veri, options) => veriYaz('post', harcamaYolu(m, id), veri, options),
  harcamaGuncelle: (m, id, kalemId, veri, options) => veriYaz('patch', `${harcamaYolu(m, id)}/${kalemId}`, veri, options),
  harcamaSil: (m, id, kalemId) => api.delete(`${harcamaYolu(m, id)}/${kalemId}`).then(d),
  harcamaEvrakiYukle: (m, id, kalemId, formData, options) =>
    uploadPost(`${harcamaYolu(m, id)}/${kalemId}/evrak`, formData, options).then(d),
  harcamaEvrakiIndir: (m, id, kalemId, evrakId) =>
    api.get(`${harcamaYolu(m, id)}/${kalemId}/evrak/${evrakId}`, { responseType: 'blob', timeout: 120000 }),
  musteriHarcamalariniGetir: (token, options) => api.get(`${musteriBelgeYolu(token)}/harcamalar`, options).then(d),
  musteriHarcamaEkle: (token, veri, options) => veriYaz('post', `${musteriBelgeYolu(token)}/harcamalar`, veri, options),
  musteriHarcamaGuncelle: (token, kalemId, veri, options) =>
    veriYaz('patch', `${musteriBelgeYolu(token)}/harcamalar/${encodeURIComponent(kalemId)}`, veri, options),
  musteriHarcamaSil: (token, kalemId, options) =>
    api.delete(`${musteriBelgeYolu(token)}/harcamalar/${encodeURIComponent(kalemId)}`, options).then(d),
  musteriHarcamaEvrakiYukle: (token, kalemId, formData, options) =>
    uploadPost(`${musteriBelgeYolu(token)}/harcamalar/${encodeURIComponent(kalemId)}/evrak`, formData, options).then(d),
  musteriGerceklesmesiniGetir: (token, options) => api.get(`${musteriBelgeYolu(token)}/gerceklesme`, options).then(d),
  finansmanlariGetir: (m, id, options) => api.get(finansmanYolu(m, id), options).then(d),
  finansmanEkle: (m, id, veri, options) => veriYaz('post', finansmanYolu(m, id), veri, options),
  finansmanGuncelle: (m, id, kalemId, veri, options) => veriYaz('patch', `${finansmanYolu(m, id)}/${encodeURIComponent(kalemId)}`, veri, options),
  finansmanSil: (m, id, kalemId, options) => api.delete(`${finansmanYolu(m, id)}/${encodeURIComponent(kalemId)}`, options).then(d),
  finansmanEvrakiIndir: (m, id, kalemId, evrakId, options) => api.get(`${finansmanYolu(m, id)}/${encodeURIComponent(kalemId)}/evrak/${encodeURIComponent(evrakId)}`,
    { ...options, responseType: 'blob', timeout: 120000 }),
  musteriFinansmanlariniGetir: (token, options) => api.get(`${musteriBelgeYolu(token)}/finansman`, options).then(d),
  musteriFinansmanEkle: (token, veri, options) => veriYaz('post', `${musteriBelgeYolu(token)}/finansman`, veri, options),
  musteriFinansmanGuncelle: (token, kalemId, veri, options) => veriYaz('patch', `${musteriBelgeYolu(token)}/finansman/${encodeURIComponent(kalemId)}`, veri, options),
  musteriFinansmanSil: (token, kalemId, options) => api.delete(`${musteriBelgeYolu(token)}/finansman/${encodeURIComponent(kalemId)}`, options).then(d),
  musteriFinansmanEvrakiIndir: (token, kalemId, evrakId, options) => api.get(`${musteriBelgeYolu(token)}/finansman/${encodeURIComponent(kalemId)}/evrak/${encodeURIComponent(evrakId)}`,
    { ...options, responseType: 'blob', timeout: 120000 }),
  musteriFaturaKalemiEkle: (token, veri, options) =>
    veriYaz('post', `${musteriBelgeYolu(token)}/fatura-kalemi`, veri, options),
  musteriFaturaKalemiGuncelle: (token, kalemId, veri, options) =>
    veriYaz('patch', `${musteriBelgeYolu(token)}/fatura-kalemi/${encodeURIComponent(kalemId)}`, veri, options),
  musteriFaturaKalemiSil: (token, kalemId, veri, options) =>
    api.delete(`${musteriBelgeYolu(token)}/fatura-kalemi/${encodeURIComponent(kalemId)}`, { ...options, data: veri }).then(d),
  getGerceklesme: (m, id, { signal } = {}) =>
    api.get(`${base}/certificates/${m}/${id}/gerceklesme`, { signal }).then(d),
  gerceklesenIndir: (m, id, liste, options) =>
    api.get(`${base}/certificates/${m}/${id}/gerceklesen-indir/${encodeURIComponent(liste)}`,
      { ...options, responseType: 'blob', timeout: 10 * 60 * 1000 }),

  // Süreç (makine)
  ensureProcess: (body) => api.post(`${base}/process`, body).then(d),
  getProcess: (id) => api.get(`${base}/process/${id}`).then(d),
  updateFields: (id, body) => api.patch(`${base}/process/${id}/fields`, body).then(d),
  // Çoklu fatura kalemi — toplamlar makine ana listesine yansır
  faturaKalemiEkle: (id, kalem, options) => veriYaz('post', `${base}/process/${id}/fatura-kalemleri`, kalem, options),
  faturaKalemiGuncelle: (id, kalemId, kalem, options) => veriYaz('patch', `${base}/process/${id}/fatura-kalemleri/${kalemId}`, kalem, options),
  faturaKalemiSil: (id, kalemId) => api.delete(`${base}/process/${id}/fatura-kalemleri/${kalemId}`).then(d),
  faturaKalemiEvrakYukle: (id, kalemId, formData, options) =>
    uploadPost(`${base}/process/${id}/fatura-kalemleri/${kalemId}/evrak`, formData, options).then(d),
  faturaKalemiEvrakGetir: (id, kalemId, evrakId, { signal } = {}) =>
    api.get(`${base}/process/${id}/fatura-kalemleri/${kalemId}/evrak/${evrakId}`, {
      responseType: 'blob', signal, timeout: 120000
    }).then((r) => r.data),
  updateStatus: (id, body) => api.patch(`${base}/process/${id}/status`, body).then((r) => r.data),
  setBarcode: (id, body) => api.post(`${base}/process/${id}/barcode`, body).then(d),
  previewMail: (id, body) => api.post(`${base}/process/${id}/mail/preview`, body).then(d),
  sendMail: (id, body) => api.post(`${base}/process/${id}/mail/send`, body).then(d),
  resendMail: (mailLogId) => api.post(`${base}/mail/${mailLogId}/resend`).then(d),
  ensureFolders: (id) => api.post(`${base}/process/${id}/folders`).then(d),
  createUploadLink: (id, body = {}) => api.post(`${base}/process/${id}/upload-link`, body).then(d),
  // Yüklemeler uploadPost üzerinden: gerçek yüzde + uzun timeout (global 15 sn 100 MB'a yetmiyor)
  adminUpload: (id, formData, onProgress) => uploadPost(`${base}/process/${id}/upload`, formData, { onProgress }).then(d),
  stopReminders: (id) => api.post(`${base}/process/${id}/reminders/stop`).then(d),
  resumeReminders: (id) => api.post(`${base}/process/${id}/reminders/resume`).then(d),

  // Evrak indir (auth'lu blob) & sil
  downloadDocument: (id) => api.get(`${base}/document/${id}/download`, { responseType: 'blob' }),
  // ortak: toplu linkten gelen yüklemenin bütün makinelerdeki kopyaları birlikte silinir
  deleteDocument: (id, { ortak = false } = {}) => api.delete(`${base}/document/${id}`, { params: ortak ? { ortak: 1 } : undefined }).then((r) => r.data),

  // Toplu işlem & raporlar
  bulk: (body) => api.post(`${base}/bulk`, body).then(d),
  // Toplu mail: once onizle (tek ortak metin), sonra TEK mail gonder
  bulkMailPreview: (body) => api.post(`${base}/bulk/mail/preview`, body).then(d),
  // Ek dosya varsa multipart (müşteri: "Ek yükleyebilirsek yeter" — gümrükten alınan beyanname listesi)
  bulkMailSend: (body, ekler = [], onProgress) => {
    if (!ekler.length) return api.post(`${base}/bulk/mail/send`, body).then((r) => r.data);
    const fd = new FormData();
    fd.append('targets', JSON.stringify(body.targets || []));
    ['templateCode', 'to', 'cc', 'subject', 'body'].forEach((k) => { if (body[k] != null) fd.append(k, body[k]); });
    ekler.forEach((f) => fd.append('ekler', f));
    return uploadPost(`${base}/bulk/mail/send`, fd, { onProgress }).then((r) => r.data);
  },
  reports: (type) => api.get(`${base}/reports/${type}`).then(d),

  // Şablon & SMTP & hatırlatma (admin)
  listTemplates: () => api.get(`${base}/templates`).then(d),
  updateTemplate: (code, body) => api.put(`${base}/templates/${code}`, body).then(d),
  testSmtp: (to) => api.post(`${base}/smtp/test`, { to }).then((r) => r.data),
  runReminders: () => api.post(`${base}/reminders/run`).then(d),

  // Bakanlık mail parser
  parseMail: (text) => api.post(`${base}/parser/parse`, { text }).then(d),
  ingestMail: (body) => api.post(`${base}/parser/ingest`, body).then(d),
  parserQueue: (status) => api.get(`${base}/parser/queue`, { params: { status } }).then(d),
  parserCandidates: (id) => api.get(`${base}/parser/queue/${id}/candidates`).then(d),
  linkParserQueue: (id, body) => api.post(`${base}/parser/queue/${id}/link`, body).then(d),
  deleteParserQueue: (id) => api.delete(`${base}/parser/queue/${id}`).then((r) => r.data),

  // 📮 Ara Kontrol (belge geneli firma maili: makine listesi + fatura talebi)
  araKontrolCompose: (m, id, params = {}) => api.get(`${base}/ara-kontrol/${m}/${id}/compose`, { params }).then(d),
  // Kullanıcının kaydettiği ara kontrol mail şablonları
  araKontrolSablonlar: () => api.get(`${base}/ara-kontrol/sablonlar`).then(d),
  // formData: ad, subject, body, sistemListesi, mevcutEkler(JSON), ekler[] (dosyalar)
  araKontrolSablonKaydet: (formData, onProgress) => uploadPost(`${base}/ara-kontrol/sablonlar`, formData, { onProgress }).then(d),
  araKontrolSablonSil: (code) => api.delete(`${base}/ara-kontrol/sablonlar/${code}`).then((r) => r.data),
  araKontrolSend: (m, id, formData, onProgress) => uploadPost(`${base}/ara-kontrol/${m}/${id}/send`, formData, { onProgress }).then(d),

  // 🧾 KDV Muafiyet Yazısı (belge geneli tek dosya + geçerlilik aralığı)
  kdvMuafiyetGetir: (m, id) => api.get(`${base}/certificates/${m}/${id}/kdv-muafiyet`).then(d),
  // formData: file, gecerlilikBaslangic, gecerlilikBitis
  kdvMuafiyetYukle: (m, id, formData, onProgress) =>
    uploadPost(`${base}/certificates/${m}/${id}/kdv-muafiyet`, formData, { onProgress }).then(d),
  kdvMuafiyetTarihGuncelle: (m, id, body) =>
    api.patch(`${base}/certificates/${m}/${id}/kdv-muafiyet`, body).then(d),
  kdvMuafiyetSil: (m, id) => api.delete(`${base}/certificates/${m}/${id}/kdv-muafiyet`).then(d),
  kdvMuafiyetIndir: (m, id) =>
    api.get(`${base}/certificates/${m}/${id}/kdv-muafiyet/download`, { responseType: 'blob' }),

  // Public (token tabanlı — auth gerektirmez)
  publicInfo: (token, params = {}) => api.get(`/tesvik-evrak/${token}`, { params }).then(d),
  publicUpload: (token, formData, onProgress) => uploadPost(`/tesvik-evrak/${token}`, formData, { onProgress }).then((r) => r.data),
  // KDV muafiyet yazısı public indirme sayfası (/kdv-muafiyet/:token)
  kdvMuafiyetPublicInfo: (token) => api.get(`/tesvik-evrak/kdv-muafiyet/${token}`).then(d),
  kdvMuafiyetPublicIndir: (token) =>
    api.get(`/tesvik-evrak/kdv-muafiyet/${token}/download`, { responseType: 'blob' })
};

export default tesvikMakineService;
