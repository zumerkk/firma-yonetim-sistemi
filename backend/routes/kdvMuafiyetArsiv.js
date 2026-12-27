const express = require('express');
const archiver = require('archiver');
const { authenticate, adminAuth } = require('../middleware/auth');
const { arsiviYaz } = require('../services/tesvikMakine/kdvMuafiyetArsiv');

const router = express.Router();
router.get('/arsiv.zip', authenticate, adminAuth, async (_req, res) => {
  const zip = archiver('zip', { zlib: { level: 5 } });
  res.set({
    'Cache-Control': 'private, no-store',
    'Content-Type': 'application/zip',
    'Content-Disposition': 'attachment; filename="GM_KDV_Muafiyet.zip"'
  });
  res.on('close', () => {
    if (!res.writableFinished) zip.destroy(new Error('İndirme kesildi.'));
  });
  zip.on('error', () => res.destroy());
  zip.pipe(res);
  try {
    await arsiviYaz(zip);
  } catch {
    zip.abort();
    if (res.headersSent || res.destroyed) return res.destroy();
    res.removeHeader('Content-Disposition');
    res.status(500).type('application/json').json({ success: false, message: 'KDV arşivi hazırlanamadı.' });
  }
});
module.exports = router;
