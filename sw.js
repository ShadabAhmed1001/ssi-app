// Keeps the app's own files on the phone so it opens without internet. Data lives in IndexedDB, not here.
const V = "ssi-73802db306";
const FILES = ["./", "index.html", "config.js", "lock.js", "onedrive.js", "msal-browser.min.js", "sql-asm.js", "xlsx.mini.min.js", "jspdf.umd.min.js", "jspdf.plugin.autotable.min.js", "pdf.min.js", "pdf.worker.min.js", "qrcode.min.js", "jsqr.min.js", "appdb.txt", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-180.png"];
// every file is fetched fresh from the server (cache: "reload"): addAll() could take a stale copy from the browser's HTTP cache and a phone then stayed on the old version while saying it was up to date (29-Nov-2026)
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => Promise.all(FILES.map((f) => fetch(new Request(f, { cache: "reload" })).then((r) => { if (!r.ok) throw new Error(f + " " + r.status); return c.put(f, r); }))))); });
self.addEventListener("message", (e) => { if (e.data === "skip") self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.indexOf("/api/") !== -1) return; // the Hidelogic server's answers are never kept (v269)
  e.respondWith(caches.open(V).then((c) => c.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request))));
});
