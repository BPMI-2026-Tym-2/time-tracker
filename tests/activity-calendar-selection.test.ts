import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calendarLocalTime,
  calendarMinute,
  calendarRange,
  calendarTimeLabel,
  parseCalendarTimeRange,
} from '../frontend/src/components/features/activities/activity-calendar-selection.js';

test('dragging in either direction snaps to 15-minute steps', () => {
  assert.deepEqual(calendarRange(542, 663), { start: 540, end: 660 });
  assert.deepEqual(calendarRange(663, 542), { start: 540, end: 660 });
  assert.deepEqual(calendarRange(543, 545), { start: 540, end: 555 });
});

test('scrolled day bounds determine the time and clamp out-of-column drags', () => {
  const top = -200;
  const height = 1_008;
  assert.equal(calendarMinute(178, top, height), 540);
  assert.equal(calendarMinute(-300, top, height), 0);
  assert.equal(calendarMinute(900, top, height), 1_440);
  assert.deepEqual(calendarRange(1_439, 1_440), { start: 1_425, end: 1_440 });
  assert.equal(calendarTimeLabel(1_440), '24:00');
});

test('the request uses the selected local day and its following midnight', () => {
  const day = new Date(2027, 0, 31);
  assert.deepEqual(calendarLocalTime(day, 555), new Date(2027, 0, 31, 9, 15));
  assert.deepEqual(calendarLocalTime(day, 1_440), new Date(2027, 1, 1));
  assert.deepEqual(day, new Date(2027, 0, 31));
});

test('local times skipped during the Prague spring transition cannot be submitted', () => {
  const originalZone = process.env.TZ;
  process.env.TZ = 'Europe/Prague';
  try {
    const day = new Date(2027, 2, 28);
    assert.equal(calendarLocalTime(day, 135), undefined);
    assert.equal(calendarLocalTime(day, 105)?.toISOString(), '2027-03-28T00:45:00.000Z');
    assert.equal(calendarLocalTime(day, 195)?.toISOString(), '2027-03-28T01:15:00.000Z');
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test('edited times keep minute precision and allow midnight only as the end of the day', () => {
  assert.deepEqual(parseCalendarTimeRange('05:42', '06:57'), { start: 342, end: 417 });
  assert.deepEqual(parseCalendarTimeRange('23:45', '00:00'), { start: 1_425, end: 1_440 });
  assert.equal(parseCalendarTimeRange('23:45', '00:15'), undefined);
  assert.equal(parseCalendarTimeRange('07:00', '07:00'), undefined);
  assert.equal(parseCalendarTimeRange('', '07:00'), undefined);
});
