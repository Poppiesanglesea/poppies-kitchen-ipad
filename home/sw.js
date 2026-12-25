// Keeps the Home screen itself opening without the internet. It keeps only Home's own page, script, style and pictures,
// never an answer from a server, and it doesn't reach the grocer or kitchen pages.
const KEEP = "poppies-home-7bcb44f5896b", FILES = ["./","home.js?v=8e0639ace99a","home.css?v=e1c81cd6f9db","../device.js?v=3fc594a4c315","icon-192.png","icon.png","manifest.webmanifest"];        // filled in by scripts/build.mjs
self.addEventListener("install", (e) => e.waitUntil(caches.open(KEEP).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("poppies-home-") && k !== KEEP).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const at = new URL(e.request.url);
  if (e.request.method !== "GET" || at.origin !== location.origin || at.pathname.includes("/api/")) return;
  if (e.request.mode === "navigate") {                  // the newest page if it comes quickly, or the kept one
    e.respondWith(fetch(e.request, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok ? r : Promise.reject()).catch(async () => (await caches.match("./", { cacheName: KEEP })) ?? Response.error()));
  } else e.respondWith(caches.match(e.request, { cacheName: KEEP }).then((hit) => hit ?? fetch(e.request)));
});
