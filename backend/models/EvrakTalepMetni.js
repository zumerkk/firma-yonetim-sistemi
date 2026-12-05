const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  ad: { type: String, required: true, trim: true, maxlength: 200 },
  metin: { type: String, required: true, maxlength: 60000 },
  aktif: { type: Boolean, default: true },
  olusturanKullanici: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true, collection: 'evraktalepmetinleri' });

module.exports = mongoose.model('EvrakTalepMetni', schema);
