import api, { uploadPost } from '../utils/axios';

const base = '/evrak-talep';
const veri = (r) => r.data?.data;
const id = encodeURIComponent;

const evrakTalepService = {
  metinler: (options) => api.get(`${base}/metinler`, options).then(veri),
  metinKaydet: (kayit) => (kayit._id
    ? api.put(`${base}/metinler/${id(kayit._id)}`, { ad: kayit.ad, metin: kayit.metin })
    : api.post(`${base}/metinler`, { ad: kayit.ad, metin: kayit.metin })).then(veri),
  metinSil: (metinId) => api.delete(`${base}/metinler/${id(metinId)}`).then(veri),
  listeler: (options) => api.get(`${base}/listeler`, options).then(veri),
  listeKaydet: (kayit) => (kayit._id
    ? api.put(`${base}/listeler/${id(kayit._id)}`, kayit)
    : api.post(`${base}/listeler`, kayit)).then(veri),
  listeSil: (listeId) => api.delete(`${base}/listeler/${id(listeId)}`).then(veri),
  ornekYukle: (form, options) => uploadPost(`${base}/listeler/ornek-yukle`, form, options).then(veri),
  dosya: (dosyaId, options) => api.get(`${base}/dosyalar/${id(dosyaId)}`, options).then(veri),
  talepOlustur: (dosyaId, govde) => api.post(`${base}/dosyalar/${id(dosyaId)}/talepler`, govde).then(veri),
  talepKaydet: (talepId, govde) => api.patch(`${base}/talepler/${id(talepId)}`, govde).then(veri),
  talepYayinla: (talepId) => api.post(`${base}/talepler/${id(talepId)}/yayinla`).then(veri),
  talepSil: (talepId) => api.delete(`${base}/talepler/${id(talepId)}`).then(veri),
  talepPasif: (talepId, pasif) => api.patch(`${base}/talepler/${id(talepId)}/pasif`, { pasif }).then(veri),
  link: (dosyaId, govde = {}) => api.post(`${base}/dosyalar/${id(dosyaId)}/link`, govde).then(veri),
  linkKapat: (dosyaId) => api.delete(`${base}/dosyalar/${id(dosyaId)}/link`).then(veri),
  ekYukle: (talepId, form) => uploadPost(`${base}/talepler/${id(talepId)}/ekler`, form).then(veri),
  ekKaydet: (talepId, ekId, aciklama) => api.patch(`${base}/talepler/${id(talepId)}/ekler/${id(ekId)}`, { aciklama }).then(veri),
  ekSil: (talepId, ekId) => api.delete(`${base}/talepler/${id(talepId)}/ekler/${id(ekId)}`).then(veri),
  ekIndir: (talepId, ekId, options = {}) => api.get(`${base}/talepler/${id(talepId)}/ekler/${id(ekId)}/indir`, { ...options, responseType: 'blob', timeout: 120000 }),
  publicListe: (token, options) => api.get(`${base}/public/${id(token)}`, options).then(veri),
  publicAc: (token, talepId, options) => api.post(`${base}/public/${id(token)}/talepler/${id(talepId)}/ac`, {}, options).then(veri),
  publicPasifDosya: (token, talepId, tur, dosyaId, { ornek, signal } = {}) =>
    api.get(`${base}/public/${id(token)}/talepler/${id(talepId)}/pasif-dosya/${id(tur)}/${id(dosyaId)}`,
      { signal, params: { ornek }, responseType: 'blob', timeout: 120000 }),
  publicGonder: (token, talepId, options) => api.post(`${base}/public/${id(token)}/talepler/${id(talepId)}/gonder`, {}, options).then(veri)
};

export default evrakTalepService;
