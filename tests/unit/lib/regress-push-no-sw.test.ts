import { expect, it, vi } from 'vitest';
import { disablePush, registerSW } from '../../../src/lib/push';

it('finishes disabling push when SW registration failed and no active worker exists', async () => {
  vi.useFakeTimers();
  const previous = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: vi.fn().mockRejectedValue(new Error('offline: sw.js unavailable')),
      getRegistration: vi.fn().mockResolvedValue(undefined),
      ready: new Promise(() => {}),
    },
  });
  try {
    expect(await registerSW()).toBeNull();
    const result = Promise.race([
      disablePush().then(() => 'done'),
      new Promise<string>(resolve => setTimeout(() => resolve('still pending'), 1000)),
    ]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe('done');
  } finally {
    if (previous) Object.defineProperty(navigator, 'serviceWorker', previous);
    else Reflect.deleteProperty(navigator, 'serviceWorker');
    vi.useRealTimers();
  }
});
