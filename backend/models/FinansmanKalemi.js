const mongoose = require('mongoose');

const planSchema = new mongoose.Schema({
  dosyaAdi: { type: String, required: true, maxlength: 180 },
  mimeType: { type: String, enum: ['application/pdf', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip', 'application/vnd.rar'], required: true },
  fileSize: { type: Number, required: true, min: 1, max: 10 * 1024 * 1024 },
  yuklemeTarihi: { type: Date, default: Date.now },
  depo: { type: mongoose.Schema.Types.Mixed, required: true, select: false },
  istekId: { type: String, select: false },
  istekOzeti: { type: String, select: false }
}, { toJSON: { transform: (_doc, ret) => {
  delete ret.depo; delete ret.istekId; delete ret.istekOzeti; return ret;
} } });

const schema = new mongoose.Schema({
  tesvikModel: { type: String, enum: ['Tesvik', 'YeniTesvik'], required: true, immutable: true },
  tesvikId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  krediTuru: { type: String, enum: ['kredi', 'finansalKiralama'], required: true },
  bankaAdi: { type: String, required: true, maxlength: 200 },
  kullanimTarihi: { type: Date, required: true },
  kullanimMiktariTl: { type: Number, required: true, min: 0.01 },
  // Önceki sürüm bu alanda döviz cinsindeki tutarı saklıyordu. Eski kayıtlar
  // okunurken korunur; yeni kayıt ve düzenlemeler ayrı TL/döviz alanlarını yazar.
  kullanimMiktari: { type: Number, min: 0.01 },
  dovizCinsi: { type: String, default: null, match: /^[A-Z]{3}$/ },
  dovizTutari: { type: Number, default: null, min: 0.01 },
  krediKaynagi: { type: String, enum: ['ic', 'dis'], required: true },
  evraklar: { type: [planSchema], default: [] },
  kaynak: { type: String, enum: ['personel', 'firma'], required: true, immutable: true },
  girenAdi: { type: String, maxlength: 120, default: '' },
  olusturanKullanici: { type: mongoose.Schema.Types.ObjectId, ref: 'User', immutable: true },
  sonGuncelleyen: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sonFirmaDuzenlemesi: { ad: { type: String, maxlength: 120 }, tarih: Date },
  silinmeTarihi: { type: Date, select: false },
  istekId: { type: String, select: false, immutable: true },
  istekOzeti: { type: String, select: false, immutable: true }
}, { timestamps: true, collection: 'finansmankalemleri', toJSON: { transform: (_doc, ret) => {
  delete ret.istekId; delete ret.istekOzeti; delete ret.silinmeTarihi; return ret;
} } });
schema.index({ tesvikModel: 1, tesvikId: 1, createdAt: 1, _id: 1 });
module.exports = mongoose.model('FinansmanKalemi', schema);
