// Webpack bu dosyayı ayrı, aynı origin'den yüklenen bir worker paketi yapar.
// Testlerde yalnız bu sınır taklit edilir; Office kitaplıkları ana UI'da çalışmaz.
export const officeWorkerOlustur = () => new Worker(new URL('./officeOnizleme.worker.js', import.meta.url));
