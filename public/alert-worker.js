self.addEventListener('push', event => {
  const data = event.data.json();
  const time = new Date(data.time * 1000).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
  });
  event.waitUntil(self.registration.showNotification(data.test ? 'PriceSketch' : data.ticker + ' · Сигнал линии', {
    body: data.test ? 'Проверка фоновых уведомлений' : data.price.toLocaleString('ru-RU', {maximumFractionDigits: 8}) + ' · ' + time + ' МСК',
    tag: data.activation ? data.activation + '.' + data.time : 'pricesketch-test', icon: './icon-192.png', data,
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const existing = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .find(client => client.url.startsWith(scope));
    if (!existing) return self.clients.openWindow(scope + '#alerts');
    existing.postMessage('open-alerts');
    return existing.focus();
  })());
});
