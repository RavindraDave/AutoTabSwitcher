import type { StorageData } from '../core/types';

const due = Date.now();
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function loadWorker(data: StorageData, alarms: Partial<chrome.alarms.Alarm>[]) {
  jest.resetModules();
  (chrome.storage.local.get as jest.Mock).mockResolvedValue(data);
  (chrome.alarms.getAll as jest.Mock).mockResolvedValue(alarms);
  (chrome.alarms.get as jest.Mock).mockImplementation(async name => alarms.find(a => a.name === name));
  (chrome.windows.get as jest.Mock).mockResolvedValue({ id: 1 });
  (chrome.windows.getLastFocused as jest.Mock).mockResolvedValue({ id: 5 });
  (chrome.tabs.query as jest.Mock).mockResolvedValue([{ url: 'https://example.test/dashboard' }]);
  const timing = require('../core/timing-hybrid');
  const toggle = jest.spyOn(timing, 'toggleHybridTimer').mockResolvedValue(undefined);
  require('../background');
  return toggle;
}

describe('Restore rotation timers on worker wake', () => {
  it.each([
    ['keeps a matching due alarm', [{ name: 'tabSwitcher', periodInMinutes: 1, scheduledTime: due }], false],
    ['restores a missing alarm', [], true],
    ['replaces an outdated alarm', [{ name: 'tabSwitcher', periodInMinutes: 0.5, scheduledTime: due }], true],
  ] as const)('%s in Global mode', async (_name, alarms, shouldSchedule) => {
    const toggle = loadWorker({ switchingMode: 'global', enabled: true, delayTime: 60000 }, [...alarms]);
    await flush();
    if (shouldSchedule) expect(toggle).toHaveBeenCalledWith(true, 60000, 2000);
    else expect(toggle).not.toHaveBeenCalled();
  });

  it('keeps a Window alarm at its custom cadence, and repairs only missing or invalid alarms', async () => {
    const toggle = loadWorker({
      switchingMode: 'window', delayTime: 60000,
      windowStates: {
        1: { enabled: true, customDelayTime: 120000 },
        2: { enabled: false },
        3: { enabled: true },
        4: { enabled: true },
      } as StorageData['windowStates']
    }, [
      { name: 'window-timer-1', periodInMinutes: 2, scheduledTime: due },
      { name: 'window-timer-2', periodInMinutes: 1 },
      { name: 'window-timer-4', periodInMinutes: 2 },
    ]);
    await flush();
    expect((chrome.alarms.create as jest.Mock).mock.calls.map(c => c[0])).toEqual(['window-timer-3', 'window-timer-4']);
    expect((chrome.alarms.clear as jest.Mock).mock.calls.map(c => c[0])).toEqual(['window-timer-2']);
    expect(toggle).not.toHaveBeenCalled();
  });

  it('uses the active tab on wake when an override exists', async () => {
    const tabDelays = { 'https://example.test/dashboard': { delayMs: 90000 } } as NonNullable<StorageData['tabDelays']>;
    jest.resetModules();
    const storage = require('../core/storage');
    const perTab = jest.spyOn(storage, 'getTabDelayForUrl').mockResolvedValue(90000);
    // Avoid another reset, so background and delay-calculator use the same spy.
    (chrome.storage.local.get as jest.Mock).mockResolvedValue({ switchingMode: 'global', enabled: true, delayTime: 60000, tabDelays });
    (chrome.alarms.get as jest.Mock).mockResolvedValue({ name: 'tabSwitcher', scheduledTime: due, periodInMinutes: 1.5 });
    (chrome.windows.getLastFocused as jest.Mock).mockResolvedValue({ id: 5 });
    (chrome.tabs.query as jest.Mock).mockResolvedValue([{ url: 'https://example.test/dashboard' }]);
    const timing = require('../core/timing-hybrid');
    const toggle = jest.spyOn(timing, 'toggleHybridTimer').mockResolvedValue(undefined);
    require('../background');
    await flush();
    expect(chrome.tabs.query).toHaveBeenCalledWith({ active: true, windowId: 5 });
    expect(perTab).toHaveBeenCalledWith('https://example.test/dashboard');
    expect(toggle).not.toHaveBeenCalled();
  });
});
