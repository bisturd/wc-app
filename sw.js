// Funcionamento offline do app instalado.
// Estratégia: tenta a internet primeiro (para pegar a versão nova) e, sem conexão,
// usa a cópia guardada. Os DADOS não passam por aqui: ficam no IndexedDB do aparelho.
const CACHE = 'workspace-core-0.4.100-ae840d68';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Busca no site e guarda a cópia (para a próxima vez e para quando estiver sem internet). */
function daInternet(req) {
  return fetch(req, { cache: 'no-cache' }) // sempre confere com o site se mudou (não usa cópia velha do navegador)
    .then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    });
}
const daCopia = (req) => caches.match(req).then((hit) => hit || caches.match('./index.html'));

/** Abrir o app (navegação): se a internet não responder em 3 s, abre a cópia guardada (internet lenta,
 * modo avião com Wi-Fi ruim). Sem isso o Safari desiste ("Request canceled from preloader"). */
const ESPERA_INTERNET = 3000;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    const rede = daInternet(req);
    // Mesmo respondendo com a cópia, a busca continua e atualiza a cópia para a próxima abertura.
    event.waitUntil(rede.catch(() => {}));
    event.respondWith(
      new Promise((resolve) => {
        let pronto = false;
        const usarCopia = () =>
          daCopia(req).then((hit) => {
            if (pronto) return;
            if (hit) {
              pronto = true;
              resolve(hit);
            }
          });
        const t = setTimeout(usarCopia, ESPERA_INTERNET);
        rede
          .then((res) => {
            clearTimeout(t);
            if (!pronto) {
              pronto = true;
              resolve(res);
            }
          })
          .catch(() => {
            clearTimeout(t);
            // Sem internet: a cópia; se nem cópia tiver, tenta a internet de novo (mostra o erro normal).
            daCopia(req).then((hit) => {
              if (pronto) return;
              pronto = true;
              resolve(hit || fetch(req));
            });
          });
      }),
    );
    return;
  }
  event.respondWith(daInternet(req).catch(() => daCopia(req)));
});
