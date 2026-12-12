describe('Global alarm reconciliation on worker wake', () => {
  it.each([
    ['preserves a due alarm', { periodInMinutes: 1 }, false],
    ['restores a missing alarm', undefined, true],
    ['replaces an outdated interval', { periodInMinutes: 0.5 }, true],
  ] as const)('%s', async (_label, alarm, shouldSchedule) => {
    jest.resetModules();
    const settings = { enabled: true, switchingMode: 'global', delayTime: 60000 };
    (chrome.storage.local.get as jest.Mock).mockResolvedValue(settings);
    (chrome.alarms.get as jest.Mock).mockResolvedValue(alarm);
    const timing = require('../core/timing-hybrid');
    const schedule = jest.spyOn(timing, 'toggleHybridTimer').mockResolvedValue(undefined);
    require('../background');
    await new Promise<void>(resolve => setImmediate(resolve));
    if (shouldSchedule) {
      expect(schedule).toHaveBeenCalledWith(true, 60000, 2000);
    } else {
      expect(schedule).not.toHaveBeenCalled();
    }
  });
});

describe('Window alarm reconciliation on worker wake', () => {
  it('keeps the due alarm, restores enabled windows and clears disabled ones', async () => {
    jest.resetModules();
    const states = {1:{enabled:true},2:{enabled:false},3:{enabled:true},4:{enabled:true}};
    (chrome.storage.local.get as jest.Mock).mockResolvedValue({switchingMode:'window', delayTime:60000, windowStates:states});
    (chrome.windows.get as jest.Mock).mockResolvedValue({});
    (chrome.alarms.getAll as jest.Mock).mockResolvedValue([
      {name:'window-timer-1',periodInMinutes:1,scheduledTime:Date.now()},
      {name:'window-timer-2',periodInMinutes:1},
      {name:'window-timer-4',periodInMinutes:2},
    ]);
    require('../background');
    await new Promise<void>(resolve=>setImmediate(resolve));
    expect((chrome.alarms.create as jest.Mock).mock.calls.map(c=>c[0])).toEqual(['window-timer-3','window-timer-4']);
    expect((chrome.alarms.clear as jest.Mock).mock.calls.map(c=>c[0])).toEqual(['window-timer-2']);
  });
});
