const mongoose = require('mongoose');

// Yalnız o personelin Dashboard tercihi: talebi, müşteri bağlantısını veya
// diğer personelin listesini değiştirmez.
const schema = new mongoose.Schema({
  kullanici: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kaynak: { type: String, enum: ['talep', 'evrak'], required: true },
  kayit: { type: mongoose.Schema.Types.ObjectId, required: true }
}, { timestamps: true, collection: 'evraktalepdashboardgizlemeleri' });
schema.index({ kullanici: 1, kaynak: 1, kayit: 1 }, { unique: true });
module.exports = mongoose.model('EvrakTalepDashboardGizleme', schema);
