export const minutesPerDay = 1_440;
const step = 15;

export function calendarMinute(clientY: number, top: number, height: number) {
  const minute = ((clientY - top) / height) * minutesPerDay;
  return Math.max(0, Math.min(minutesPerDay, minute));
}

export function calendarRange(anchor: number, pointer: number) {
  const start = Math.round(anchor / step) * step;
  const end = Math.round(pointer / step) * step;
  if (start === end) {
    const slot = Math.min(minutesPerDay - step, Math.floor(anchor / step) * step);
    return { start: slot, end: slot + step };
  }

  return { start: Math.min(start, end), end: Math.max(start, end) };
}

export function calendarTimeLabel(minute: number) {
  const hours = String(Math.floor(minute / 60)).padStart(2, '0');
  const minutes = String(minute % 60).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function parseCalendarTimeRange(startTime: string, endTime: string) {
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(startTime) || !timePattern.test(endTime)) return;

  const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const start = toMinutes(startTime);
  // The end of the selected day is displayed as 00:00 by native time inputs.
  const end = toMinutes(endTime) || minutesPerDay;
  if (end > start) return { start, end };
}

export function calendarLocalTime(day: Date, minute: number) {
  const result = new Date(day);
  result.setHours(Math.floor(minute / 60), minute % 60, 0, 0);

  // A spring-forward gap has no corresponding instant on the local time axis.
  return result.getHours() === Math.floor(minute / 60) % 24 && result.getMinutes() === minute % 60
    ? result
    : undefined;
}
