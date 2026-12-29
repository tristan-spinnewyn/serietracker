import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

type Listener = (event: unknown) => void;

interface SwHarness {
  listeners: Record<string, Listener>;
  showNotification: ReturnType<typeof vi.fn>;
  matchAll: ReturnType<typeof vi.fn>;
  openWindow: ReturnType<typeof vi.fn>;
}

function loadServiceWorker(): SwHarness {
  const swPath = path.resolve(process.cwd(), 'public/sw.js');
  const code = fs.readFileSync(swPath, 'utf-8');

  const listeners: Record<string, Listener> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn().mockResolvedValue([]);
  const openWindow = vi.fn().mockResolvedValue(undefined);

  const context = vm.createContext({
    self: {
      addEventListener: (event: string, cb: Listener) => {
        listeners[event] = cb;
      },
      registration: {
        showNotification,
      },
    },
    clients: {
      matchAll,
      openWindow,
    },
  });

  vm.runInContext(code, context);

  return { listeners, showNotification, matchAll, openWindow };
}

describe('public/sw.js', () => {
  let sw: SwHarness;

  beforeEach(() => {
    sw = loadServiceWorker();
  });

  describe('push event', () => {
    it('shows a notification with a valid same-origin relative URL', async () => {
      let waitPromise: Promise<unknown> | undefined;
      sw.listeners.push({
        data: { json: () => ({ title: 'New Ep', body: 'S01E02', url: '/shows/abc' }) },
        waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
      });
      await waitPromise;

      expect(sw.showNotification).toHaveBeenCalledWith('New Ep', {
        body: 'S01E02',
        icon: '/next.svg',
        badge: '/next.svg',
        data: { url: '/shows/abc' },
      });
    });

    it('falls back to defaults when event.data.json() throws', async () => {
      let waitPromise: Promise<unknown> | undefined;
      sw.listeners.push({
        data: { json: () => { throw new SyntaxError('Unexpected token'); } },
        waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
      });
      await waitPromise;

      expect(sw.showNotification).toHaveBeenCalledWith('SeriesTracker', {
        body: '',
        icon: '/next.svg',
        badge: '/next.svg',
        data: { url: '/' },
      });
    });

    it('sanitizes unsafe push payload URLs to "/"', async () => {
      const unsafeUrls = ['https://evil.com/phish', '//evil.com', 'javascript:alert(1)', 42, null];
      for (const badUrl of unsafeUrls) {
        sw.showNotification.mockClear();
        let waitPromise: Promise<unknown> | undefined;
        sw.listeners.push({
          data: { json: () => ({ title: 'Alert', body: 'msg', url: badUrl }) },
          waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
        });
        await waitPromise;

        expect(sw.showNotification).toHaveBeenCalledWith('Alert', expect.objectContaining({
          data: { url: '/' },
        }));
      }
    });
  });

  describe('notificationclick event', () => {
    it('opens a safe same-origin relative URL when no matching window exists', async () => {
      const close = vi.fn();
      let waitPromise: Promise<unknown> | undefined;
      sw.listeners.notificationclick({
        notification: { close, data: { url: '/calendar' } },
        waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
      });
      await waitPromise;

      expect(close).toHaveBeenCalledTimes(1);
      expect(sw.openWindow).toHaveBeenCalledWith('/calendar');
    });

    it('focuses an existing matching window when available', async () => {
      const focus = vi.fn().mockResolvedValue(undefined);
      sw.matchAll.mockResolvedValue([{ url: 'https://app.example.com/calendar', focus }]);
      const close = vi.fn();
      let waitPromise: Promise<unknown> | undefined;
      sw.listeners.notificationclick({
        notification: { close, data: { url: '/calendar' } },
        waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
      });
      await waitPromise;

      expect(focus).toHaveBeenCalledTimes(1);
      expect(sw.openWindow).not.toHaveBeenCalled();
    });

    it('falls back to "/" for unsafe URLs before opening a window', async () => {
      const unsafeUrls = ['https://evil.com', '//evil.com/path', 'javascript:alert(1)', undefined];
      for (const badUrl of unsafeUrls) {
        sw.openWindow.mockClear();
        let waitPromise: Promise<unknown> | undefined;
        sw.listeners.notificationclick({
          notification: { close: vi.fn(), data: { url: badUrl } },
          waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
        });
        await waitPromise;

        expect(sw.openWindow).toHaveBeenCalledWith('/');
      }
    });
  });
});
