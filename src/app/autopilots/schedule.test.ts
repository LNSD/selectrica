/** @module-tag unit */
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { scheduleOf, setTime } from './schedule';

const zoneBefore = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Europe/Madrid';
});
afterEach(() => {
  process.env.TZ = zoneBefore;
});

const winter = Date.UTC(2026, 11, 24, 9, 42);
const summer = Date.UTC(2026, 6, 24, 9, 42);
/** With every time as on a 24-hour clock, whatever the locale of the test. */
const plain = (text: string | undefined) =>
  text?.replace(/(\d\d):(\d\d)\s?(AM|PM)/g, (_, hour, minute, half) => {
    const inDay = (Number(hour) % 12) + (half === 'PM' ? 12 : 0);
    return `${String(inDay).padStart(2, '0')}:${minute}`;
  });
const said = (cron: string, zone?: string, now = winter) => {
  const schedule = scheduleOf({ cron, ...(zone === undefined ? {} : { zone }) }, now);
  return [plain(schedule?.words), plain(schedule?.setAs)];
};

describe('a schedule in words', () => {
  test.each([
    ['0 7 * * *', 'Every day at 07:00'],
    ['0 9,18 * * *', 'Every day at 09:00 and 18:00'],
    ['30 8 * * 1-5', 'Weekdays at 08:30'],
    ['0 8 * * MON-FRI', 'Weekdays at 08:00'],
    ['0 16 * * 2', 'Tuesdays at 16:00'],
    ['0 16 * * 1,4', 'Mondays and Thursdays at 16:00'],
    ['0 10 * * 0,6', 'Weekends at 10:00'],
    ['0 9 1 * *', 'On day 1 of the month at 09:00'],
    ['0 9 1,15 * *', 'On day 1 and 15 of the month at 09:00'],
    ['*/15 * * * *', 'Every 15 minutes'],
    ['* * * * *', 'Every minute'],
    ['0 * * * *', 'Every hour, on the hour'],
    ['20 * * * *', 'Every hour, at 20 minutes past'],
    ['0 */4 * * *', 'Every 4 hours'],
    ['0 */12 * * *', 'Every day at 00:00 and 12:00'],
  ])('%s set in the phone’s own zone is "%s"', (cron, words) => {
    expect(said(cron, 'Europe/Madrid')).toEqual([words, undefined]);
  });

  test.each([
    '0 9 1-7 * 1',
    '*/7 * * * *',
    '0 9 * 3 *',
    '0,30 9 * * *',
    '0 9 * * 7',
    '0 25 * * *',
    '0 9 * * 1#2',
    '0 9 * *',
    '@daily',
  ])('%s has none, so it shows as written with its zone', (cron) => {
    expect(said(cron, 'Europe/London')).toEqual([`${cron}, Europe/London`, undefined]);
  });

  test('a zone the phone does not know leaves it as written', () => {
    expect(said('0 7 * * *', 'Mars/Olympus')).toEqual(['0 7 * * *, Mars/Olympus', undefined]);
  });

  test.each([
    ['0 6 * * *', 'Europe/London', winter, 'Every day at 07:00', '06:00, London time'],
    ['0 6 * * *', undefined, winter, 'Every day at 07:00', '06:00, UTC'],
    ['0 6 * * *', undefined, summer, 'Every day at 08:00', '06:00, UTC'],
    ['0 9 * * *', 'America/New_York', winter, 'Every day at 15:00', '09:00, New York time'],
    // Late on one day there is early on the next here.
    ['0 23 * * 1', 'UTC', winter, 'Tuesdays at 00:00', 'Mondays at 23:00, UTC'],
    ['0 8 * * 1', 'Asia/Tokyo', winter, 'Mondays at 00:00', '08:00, Tokyo time'],
    ['0 7 * * 1', 'Asia/Tokyo', winter, 'Sundays at 23:00', 'Mondays at 07:00, Tokyo time'],
    ['0 7,23 * * *', 'UTC', winter, 'Every day at 00:00 and 08:00', '07:00 and 23:00, UTC'],
  ])('%s set in %s is told in both zones', (cron, zone, now, words, setAs) => {
    expect(said(cron, zone, now)).toEqual([words, setAs]);
  });

  test.each([
    ['0 7,23 * * 1', 'Mondays at 07:00 and 23:00, UTC'],
    ['0 23 1 * *', 'On day 1 of the month at 23:00, UTC'],
  ])('%s, whose days differ here, keeps the words it is set in', (cron, words) => {
    expect(said(cron, 'UTC')).toEqual([words, undefined]);
  });

  test('a zone of another name whose clocks show the same adds nothing', () => {
    expect(said('0 7 * * *', 'Europe/Berlin')).toEqual(['Every day at 07:00', undefined]);
    expect(setTime(winter, 'Europe/Berlin')).toBeUndefined();
  });

  test('minutes follow a zone half an hour away', () => {
    expect(said('0 * * * *', 'Asia/Kolkata')[0]).toBe('Every hour, at 30 minutes past');
    expect(said('*/15 * * * *', 'Asia/Kolkata')[0]).toBe('Every 15 minutes');
    expect(said('*/20 * * * *', 'Asia/Kolkata')[0]).toBe('*/20 * * * *, Asia/Kolkata');
  });

  test('a trigger with no schedule says none', () => {
    expect(scheduleOf({}, winter)).toBeUndefined();
  });
});

test('a time is told where it is set only when that is another zone', () => {
  const at = Date.UTC(2026, 11, 25, 6);
  expect(plain(setTime(at, 'Europe/London'))).toBe('06:00, London time');
  expect(setTime(at, 'Europe/Madrid')).toBeUndefined();
  expect(setTime(at, 'Mars/Olympus')).toBeUndefined();
});
