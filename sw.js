// کاراباما — سرویس‌ورکر برای کار آفلاین
const CACHE = "karabama-v5";
const ASSETS = ["./", "./index.html", "./style.css", "./app.js", "./ui.js", "./jalaali.js", "./xlsx.full.min.js",
  "./chart.umd.js", "./manifest.json",
  "./fonts/Vazirmatn-Regular.ttf", "./fonts/Vazirmatn-Bold.ttf"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  // HTML همیشه تازه از شبکه — تا نسخه‌ی جدید اپ فوراً اعمال شود
  if (e.request.mode === "navigate" || (e.request.headers.get("accept") || "").includes("text/html")) {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put("./index.html", copy));
        return res;
      }).catch(() => caches.match("./index.html"))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then((hit) => hit ||
      fetch(e.request).then((res) => {
        if (e.request.method === "GET" && res.ok && e.request.url.startsWith(self.location.origin)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      }).catch(() => caches.match("./index.html"))
    )
  );
});
