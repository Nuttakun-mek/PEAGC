// PEAGC service worker: only shows the club's notifications (Web Push) and opens the page they
// point to on this site. No caching, no offline pages.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "ชมรมกอล์ฟ PEA มีแจ้งเตือนใหม่";
  event.waitUntil(
    self.registration.showNotification(title, {
      badge: "/icons/icon-192.png",
      body: typeof data.body === "string" ? data.body : "",
      data: { url: typeof data.url === "string" ? data.url : "/member#inbox" },
      icon: "/icons/icon-192.png",
      lang: "th",
      tag: typeof data.tag === "string" ? data.tag : undefined,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/member#inbox", self.location.origin);
  // Never leave the site, whatever the message says.
  const url = target.origin === self.location.origin ? target.href : new URL("/member#inbox", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true, type: "window" }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(self.location.origin));
      if (open) return open.navigate(url).then((client) => (client || open).focus());
      return self.clients.openWindow(url);
    }),
  );
});
