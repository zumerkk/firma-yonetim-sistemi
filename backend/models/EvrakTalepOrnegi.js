const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  ozet: { type: String, required: true, unique: true },
  yukleyen: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true, collection: 'evraktalepornekleri' });
module.exports = mongoose.model('EvrakTalepOrnegi', schema);
