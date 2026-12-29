function toSafeRelativeUrl(raw) {
  return typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
}

self.addEventListener('push', event => {
  let data = {};
  try {
    const parsed = event.data?.json();
    if (parsed && typeof parsed === 'object') data = parsed;
  } catch {
    data = {};
  }

  event.waitUntil(
    self.registration.showNotification(data.title ?? 'SeriesTracker', {
      body: data.body ?? '',
      icon: '/next.svg',
      badge: '/next.svg',
      data: { url: toSafeRelativeUrl(data.url) },
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window' }).then(list => {
      const url = toSafeRelativeUrl(event.notification.data?.url);
      const match = list.find(c => c.url.includes(url) && 'focus' in c);
      if (match) return match.focus();
      return clients.openWindow(url);
    })
  );
});
