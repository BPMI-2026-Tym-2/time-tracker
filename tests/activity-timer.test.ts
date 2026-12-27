import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  MAX_TIMER_DURATION_MS,
  evaluateTimer,
  formatTimerDuration,
  parseStoredTimer,
  timerStorageKey,
} from '../frontend/src/components/features/activities/activity-timer-storage.ts';

describe('Časomíra aktivity – úložiště a limit 24 h', () => {
  test('formátuje uběhlý čas jako HH:MM:SS včetně limitu 24 h', () => {
    assert.equal(formatTimerDuration(-500), '00:00:00');
    assert.equal(formatTimerDuration(0), '00:00:00');
    assert.equal(formatTimerDuration(59_900), '00:00:59');
    assert.equal(formatTimerDuration(3_723_000), '01:02:03');
    assert.equal(formatTimerDuration(MAX_TIMER_DURATION_MS), '24:00:00');
    assert.equal(formatTimerDuration(MAX_TIMER_DURATION_MS + 10_000), '24:00:00');
  });

  test('počítá uběhlý čas po znovuotevření okna a ořízne jej při překročení 24 h', () => {
    const startedAt = '2026-12-26T08:00:00.000Z';
    const startMs = Date.parse(startedAt);
    const timer = { version: 1 as const, startedAt };

    const active = evaluateTimer(timer, startMs + 95_000);
    assert.equal(active.isCapped, false);
    assert.equal(active.elapsedMs, 95_000);
    assert.equal(active.endedAt.toISOString(), new Date(startMs + 95_000).toISOString());

    const exactCap = evaluateTimer(timer, startMs + MAX_TIMER_DURATION_MS);
    assert.equal(exactCap.isCapped, true);
    assert.equal(exactCap.elapsedMs, MAX_TIMER_DURATION_MS);
    assert.equal(
      exactCap.endedAt.toISOString(),
      new Date(startMs + MAX_TIMER_DURATION_MS).toISOString(),
    );

    const exceeded = evaluateTimer(timer, startMs + MAX_TIMER_DURATION_MS + 12 * 3_600_000);
    assert.equal(exceeded.isCapped, true);
    assert.equal(exceeded.elapsedMs, MAX_TIMER_DURATION_MS);
    assert.equal(
      exceeded.endedAt.toISOString(),
      new Date(startMs + MAX_TIMER_DURATION_MS).toISOString(),
    );
  });

  test('validuje uložený JSON a odmítne poškozená nebo nekompatibilní data', () => {
    assert.equal(parseStoredTimer(null), null);
    assert.equal(parseStoredTimer('{bad json'), null);
    assert.equal(parseStoredTimer(JSON.stringify({ version: 2, startedAt: new Date() })), null);
    assert.equal(parseStoredTimer(JSON.stringify({ version: 1, startedAt: 'invalid' })), null);
    assert.equal(
      parseStoredTimer(
        JSON.stringify({
          version: 1,
          startedAt: '2026-12-26T10:00:00.000Z',
          cappedAt: '2026-12-26T09:00:00.000Z',
        }),
      ),
      null,
    );

    assert.deepEqual(
      parseStoredTimer(JSON.stringify({ version: 1, startedAt: '2026-12-26T10:00:00.000Z' })),
      { version: 1, startedAt: '2026-12-26T10:00:00.000Z' },
    );
    assert.equal(timerStorageKey('user-1'), 'time-tracker:activity-timer:v1:user-1');
  });
});
