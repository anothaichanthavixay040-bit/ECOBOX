// ECOBOX staff alerts. Shows each push the API sends; tapping it opens (or focuses) the dashboard.
self.addEventListener("push", (e) => {
  const { title, body } = e.data ? e.data.json() : { title: "ECOBOX", body: "" };
  e.waitUntil(self.registration.showNotification(title, { body, icon: "/icon-192.png" }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then((tabs) => {
    const open = tabs.find((t) => new URL(t.url).pathname === "/dashboard");
    return open ? open.focus() : clients.openWindow("/dashboard");
  }));
});
