/* عامل خدمة أَوْبَة: يخزّن هيكل التطبيق وأصوله وخطوطه للعمل دون اتصال.
   لا يلمس IndexedDB إطلاقًا، فتحديثه لا يمس بيانات المستخدم. */
const CACHE = "awba-shell-1798167392910";
const ROOT = self.registration.scope; // يدعم النشر داخل مسار فرعي
const EXTRAS = ["manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-192.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"];

async function precache(html) {
  const cache = await caches.open(CACHE);
  const assets = new Set();
  for (const m of html.matchAll(/["'(]((?:\/[^"'()\s\\]*)?\/_next\/static\/[^"'()\s\\]+)/g)) assets.add(new URL(m[1], ROOT).href);
  for (const url of [...assets].filter((u) => u.split("?")[0].endsWith(".css"))) {
    const css = await (await fetch(url)).text();
    for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      if (!m[1].startsWith("data:")) assets.add(new URL(m[1], url).href);
    }
  }
  EXTRAS.forEach((p) => assets.add(new URL(p, ROOT).href));
  await Promise.all(
    [...assets].map(async (url) => {
      if (await cache.match(url)) return;
      const res = await fetch(url);
      if (res.ok) await cache.put(url, res);
      else if (url.includes("/_next/static/") && !url.includes("/media/")) throw new Error("asset " + url);
    }),
  );
  // أزل أصول الإصدارات السابقة بعد اكتمال الجديدة فقط
  for (const req of await cache.keys()) {
    if (req.url.includes("/_next/static/") && !assets.has(req.url)) await cache.delete(req);
  }
}

async function refreshShell(response) {
  const res = response || (await fetch(ROOT, { cache: "no-cache" }));
  if (!res.ok) throw new Error("shell");
  const copy = res.clone();
  await precache(await res.text());
  await (await caches.open(CACHE)).put(ROOT, copy);
}

self.addEventListener("install", (e) => e.waitUntil(refreshShell().then(() => self.skipWaiting())));

self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("awba-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/")) return;

  if (req.mode === "navigate") {
    e.respondWith(
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
          const res = await fetch(req, { signal: controller.signal });
          if (res.ok) e.waitUntil(refreshShell(res.clone()).catch(() => {}));
          return res;
        } catch {
          return (await caches.match(ROOT)) || Response.error();
        } finally {
          clearTimeout(timer);
        }
      })(),
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow(ROOT))));
});
