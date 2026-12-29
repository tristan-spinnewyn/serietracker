// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { PushCard } from '@/app/(app)/settings/push-card';

// URL-safe base64 containing '-' and '_' and requiring '=' padding
const TEST_VAPID_KEY = 'SGVsbG8tV29ybGRfMQ';

type MockSubscription = {
  endpoint: string;
  toJSON: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
};

function makeSubscription(endpoint = 'https://fcm.googleapis.com/fcm/send/abc'): MockSubscription {
  return {
    endpoint,
    toJSON: vi.fn().mockReturnValue({
      endpoint,
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}

function setupPushBrowser({
  hasServiceWorker = true,
  hasPushManager = true,
  permission = 'default' as NotificationPermission,
  requestPermissionResult = 'granted' as NotificationPermission,
  existingSub = null as MockSubscription | null,
  subscribeResult = makeSubscription() as MockSubscription,
  registerError = null as Error | null,
} = {}) {
  const getSubscription = vi.fn().mockResolvedValue(existingSub);
  const subscribe = vi.fn().mockResolvedValue(subscribeResult);
  const register = registerError
    ? vi.fn().mockRejectedValue(registerError)
    : vi.fn().mockResolvedValue({ pushManager: { getSubscription, subscribe } });

  if (hasServiceWorker) {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { register },
      configurable: true,
      writable: true,
    });
  } else {
    delete (navigator as unknown as Record<string, unknown>).serviceWorker;
  }

  if (hasPushManager) {
    Object.defineProperty(window, 'PushManager', {
      value: function PushManager() {},
      configurable: true,
      writable: true,
    });
  } else {
    delete (window as unknown as Record<string, unknown>).PushManager;
  }

  const requestPermission = vi.fn().mockResolvedValue(requestPermissionResult);
  Object.defineProperty(globalThis, 'Notification', {
    value: { permission, requestPermission },
    configurable: true,
    writable: true,
  });

  return { register, getSubscription, subscribe, requestPermission };
}

describe('PushCard', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
  });

  describe('detectPushState', () => {
    it('shows unsupported when serviceWorker is missing', async () => {
      setupPushBrowser({ hasServiceWorker: false });
      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);

      expect(await screen.findByText('Non supporté par ce navigateur')).toBeDefined();
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows unsupported when PushManager is missing', async () => {
      setupPushBrowser({ hasPushManager: false });
      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);

      expect(await screen.findByText('Non supporté par ce navigateur')).toBeDefined();
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows denied when Notification.permission is denied', async () => {
      setupPushBrowser({ permission: 'denied' });
      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);

      expect(await screen.findByText(/Permission refusée/)).toBeDefined();
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows unsupported when serviceWorker.register rejects', async () => {
      setupPushBrowser({ registerError: new Error('SW failed') });
      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);

      expect(await screen.findByText('Non supporté par ce navigateur')).toBeDefined();
    });

    it('shows subscribed when an active push subscription exists', async () => {
      setupPushBrowser({ existingSub: makeSubscription() });
      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);

      expect(await screen.findByText('● Activées sur cet appareil')).toBeDefined();
      expect(screen.getByRole('button', { name: 'Désactiver' })).toBeDefined();
    });

    it('shows unsubscribed when no push subscription exists', async () => {
      setupPushBrowser({ existingSub: null });
      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);

      expect(await screen.findByText('Désactivées sur cet appareil')).toBeDefined();
      expect(screen.getByRole('button', { name: 'Activer' })).toBeDefined();
    });

    it('ignores state updates if unmounted before detectPushState resolves', async () => {
      let resolveRegister!: (val: unknown) => void;
      const pendingRegister = new Promise(resolve => { resolveRegister = resolve; });
      setupPushBrowser();
      Object.defineProperty(navigator, 'serviceWorker', {
        value: { register: vi.fn().mockReturnValue(pendingRegister) },
        configurable: true,
        writable: true,
      });

      const { unmount } = render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);
      expect(screen.getByText('Vérification…')).toBeDefined();
      unmount();

      resolveRegister({ pushManager: { getSubscription: vi.fn().mockResolvedValue(null) } });
      await Promise.resolve();
    });
  });

  describe('handlePushToggle', () => {
    it('subscribes and transitions to subscribed when POST /api/push succeeds', async () => {
      const sub = makeSubscription();
      const { subscribe } = setupPushBrowser({ existingSub: null, subscribeResult: sub });
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      globalThis.fetch = fetchMock;

      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Activer' }));

      await waitFor(() => {
        expect(screen.getByText('● Activées sur cet appareil')).toBeDefined();
      });

      expect(subscribe).toHaveBeenCalledWith({
        userVisibleOnly: true,
        applicationServerKey: expect.any(ArrayBuffer),
      });
      const decodedKey = new TextDecoder().decode(subscribe.mock.calls[0][0].applicationServerKey);
      expect(decodedKey).toBe('Hello-World_1');
      expect(fetchMock).toHaveBeenCalledWith('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        }),
      });
      expect(sub.unsubscribe).not.toHaveBeenCalled();
    });

    it('does NOT transition to subscribed and unsubscribes browser push when POST /api/push returns non-OK', async () => {
      const sub = makeSubscription();
      setupPushBrowser({ existingSub: null, subscribeResult: sub });
      globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });

      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Activer' }));

      await waitFor(() => {
        expect(sub.unsubscribe).toHaveBeenCalledTimes(1);
      });
      expect(screen.getByText('Désactivées sur cet appareil')).toBeDefined();
      expect(screen.queryByText('● Activées sur cet appareil')).toBeNull();
      expect((screen.getByRole('button', { name: 'Activer' }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('transitions to denied when Notification.requestPermission does not return granted', async () => {
      const { subscribe } = setupPushBrowser({ existingSub: null, requestPermissionResult: 'denied' });
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;

      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Activer' }));

      await waitFor(() => {
        expect(screen.getByText(/Permission refusée/)).toBeDefined();
      });
      expect(subscribe).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('unsubscribes and deletes subscription when currently subscribed', async () => {
      const sub = makeSubscription('https://push.example.com/sub-1');
      setupPushBrowser({ existingSub: sub });
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      globalThis.fetch = fetchMock;

      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Désactiver' }));

      await waitFor(() => {
        expect(screen.getByText('Désactivées sur cet appareil')).toBeDefined();
      });
      expect(fetchMock).toHaveBeenCalledWith('/api/push', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: 'https://push.example.com/sub-1' }),
      });
      expect(sub.unsubscribe).toHaveBeenCalledTimes(1);
    });

    it('handles unsubscribe cleanly when browser subscription is already gone', async () => {
      const initialSub = makeSubscription();
      const { getSubscription } = setupPushBrowser({ existingSub: initialSub });
      // Initial detection returns the sub, toggle finds null
      getSubscription.mockResolvedValueOnce(initialSub).mockResolvedValueOnce(null);
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;

      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Désactiver' }));

      await waitFor(() => {
        expect(screen.getByText('Désactivées sur cet appareil')).toBeDefined();
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('recovers from errors during toggle and re-enables the button', async () => {
      const { register } = setupPushBrowser({ existingSub: null });
      render(<PushCard vapidPublicKey={TEST_VAPID_KEY} />);
      const btn = await screen.findByRole('button', { name: 'Activer' });

      register.mockRejectedValueOnce(new Error('SW register failed on toggle'));
      fireEvent.click(btn);

      await waitFor(() => {
        expect((screen.getByRole('button', { name: 'Activer' }) as HTMLButtonElement).disabled).toBe(false);
      });
      expect(screen.getByText('Désactivées sur cet appareil')).toBeDefined();
    });
  });
});
