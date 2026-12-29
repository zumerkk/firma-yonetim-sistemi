const mongoose = require('mongoose');
const { EVRAK_BOYUTU, EVRAK_SAYISI } = require('../constants/faturaEvrak');

const kategoriler = ['resmi_muhurlu', 'bildirim', 'vergi_dairesi', 'gecici_37'];
const dosya = new mongoose.Schema({
  dosyaAdi: { type: String, required: true, maxlength: 180 },
  mimeType: { type: String, required: true, enum: ['application/pdf', 'image/jpeg', 'image/png', 'application/zip', 'application/vnd.rar'] },
  fileSize: { type: Number, required: true, min: 1, max: EVRAK_BOYUTU },
  depo: { type: mongoose.Schema.Types.Mixed, required: true, select: false }
});

// Bilgilendirmeler tüm belgeler için ortaktır. Yeni PDF yüklenince önceki sürüm de yedekte korunur.
function yaziMi() { return this.tur === 'yazi'; }
const schema = new mongoose.Schema({
  tur: { type: String, required: true, enum: ['yazi', 'bilgi'] },
  tesvikModel: { type: String, enum: ['Tesvik', 'YeniTesvik'], required: yaziMi },
  tesvikId: { type: mongoose.Schema.Types.ObjectId, required: yaziMi },
  kategori: { type: String, enum: kategoriler, required: true },
  tarih: { type: String, required: yaziMi, match: /^\d{4}-\d{2}-\d{2}$/ },
  dosyalar: {
    type: [dosya], required: true,
    validate(dosyalar) {
      return this.tur === 'bilgi'
        ? dosyalar.length === 1 && dosyalar[0].mimeType === 'application/pdf'
        : dosyalar.length > 0 && dosyalar.length <= EVRAK_SAYISI;
    }
  },
  kaynak: { type: String, enum: ['personel', 'firma'], default: 'personel', immutable: true },
  olusturanKullanici: {
    type: mongoose.Schema.Types.ObjectId, ref: 'User', immutable: true,
    required() { return this.tur === 'bilgi' || this.kaynak !== 'firma'; }
  },
  silinmeTarihi: Date,
  silenKaynak: { type: String, enum: ['personel', 'firma'] },
  silenKullanici: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true, collection: 'kdvistisnalari' });

schema.statics.kategoriler = kategoriler;
schema.index({ tur: 1, tesvikModel: 1, tesvikId: 1, tarih: -1, _id: -1 });
schema.index({ tur: 1, kategori: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('KdvIstisna', schema);
