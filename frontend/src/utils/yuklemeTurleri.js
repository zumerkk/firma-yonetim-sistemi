// 📎 Ekipman Takip / İşlem & Evrak yüklemelerinde izinli uzantılar — sunucudaki liste ile AYNI
// (backend/middleware/tesvikUpload.js → ALLOWED_EXT). Müşteri (23.10.2026): ".txt, .zip, .rar" eklendi.
export const EVRAK_UZANTILARI = ['.pdf', '.jpg', '.jpeg', '.png', '.xlsx', '.xls', '.docx', '.doc', '.xml', '.txt', '.zip', '.rar', '.7z'];
export const EVRAK_ACCEPT = EVRAK_UZANTILARI.join(',');

// Tarayıcılar arşivleri farklı MIME değerleriyle iletebilir. İçerik doğrulamasını sunucu yapar.
export const ARSIV_TURLERI = { 'application/zip': ['.zip'], 'application/vnd.rar': ['.rar'] };
export const ARSIV_ACCEPT = Object.values(ARSIV_TURLERI).flat().join(',');
export const uzantiUygun = (ad, kabul) => kabul.split(',').some(uzanti => ad.toLowerCase().endsWith(uzanti));
