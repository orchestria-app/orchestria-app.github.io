// Trabajador de servicio: hace la aplicación instalable y deja abrirla sin conexión.
// Solo guarda los archivos de la propia aplicación; las consultas a las IAs nunca pasan por aquí.

const CACHE = 'orchestria-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', evento => {
  evento.waitUntil((async () => {
    for (const nombre of await caches.keys()) if (nombre !== CACHE) await caches.delete(nombre);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', evento => {
  const peticion = evento.request;
  if (peticion.method !== 'GET' || new URL(peticion.url).origin !== self.location.origin) return;
  // Primero la red, para tener siempre la versión nueva; si no hay conexión, lo guardado.
  evento.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresca = await fetch(peticion);
      if (fresca.ok) cache.put(peticion, fresca.clone());
      return fresca;
    } catch (error) {
      const guardada = await cache.match(peticion, { ignoreSearch: true });
      if (guardada) return guardada;
      throw error;
    }
  })());
});
