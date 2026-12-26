import type { KeptTrigger } from '../../services/autopilot-triggers';

// A schedule in words, from the five fields it is set as: minute, hour, day of the month, month and day of the week.
// Its times are in the phone's zone, and a pattern with no words here is shown as it was written.

/** A schedule as the page says it. */
export interface Schedule {
  /** "Every day at 07:00", or the fields and their zone as written. */
  readonly words: string;
  /** What it is set as in a zone that is not the phone's: "06:00, London time". */
  readonly setAs?: string;
}

const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const everyDay = [0, 1, 2, 3, 4, 5, 6];
const pluralDays = [
  'Sundays',
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays',
];
/** More times or days than these read worse than the fields do. */
const mostTimes = 4;

const joined = (words: ReadonlyArray<string>) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

const numberOf = (text: string, names: ReadonlyArray<string>) => {
  const named = names.indexOf(text.toLowerCase());
  if (named !== -1) return named;
  return /^\d{1,2}$/.test(text) ? Number(text) : undefined;
};

/** The values of a field that lists them, in order, as in `1-5` or `9,18`; undefined for any other. */
const listed = (field: string, least: number, most: number, names: ReadonlyArray<string> = []) => {
  const values = new Set<number>();
  for (const part of field.split(',')) {
    const ends = part.split('-').map((end) => numberOf(end, names));
    const [from, to = from] = ends;
    if (ends.length > 2 || from === undefined || to === undefined) return undefined;
    if (from < least || to > most || from > to) return undefined;
    for (let value = from; value <= to; value += 1) values.add(value);
  }
  return [...values].sort((a, b) => a - b);
};

const isAny = (field: string) => field === '*' || field === '?';

/** The step of a field that goes evenly round, as 15 in a minute field of the form "every 15th". */
const stepOf = (field: string, round: number) => {
  const step = Number(/^(?:\*|0)\/(\d{1,2})$/.exec(field)?.[1]);
  return step > 1 && round % step === 0 ? step : undefined;
};

/** The date and time a clock in `zone` shows at `at`, as the number of milliseconds they would be in UTC. */
const wallAt = (at: number, zone: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(new Date(at));
  const part = (type: string) => Number(parts.find((each) => each.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour') % 24, part('minute'));
};

/** When a clock in `zone` shows `wall`. */
const instantOf = (wall: number, zone: string) => {
  const first = wall - (wallAt(wall, zone) - wall);
  // Taken once more there, as the zone may change its clocks between the two.
  return first - (wallAt(first, zone) - wall);
};

const phoneZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The zone by the name the phone knows it by, undefined for one it does not know. */
const knownZone = (zone: string) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

/** "London time" for `Europe/London`, and `UTC` as it is. */
const zoneName = (zone: string) => {
  const place = zone.split('/').at(-1)?.replaceAll('_', ' ') ?? zone;
  return /^(UTC|GMT|Universal|Zulu)$/.test(place) ? 'UTC' : `${place} time`;
};

const timeText = (at: number, timeZone?: string) =>
  new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone });

/**
 * What a time is where the schedule is set, "06:00, London time"; undefined where clocks show what the phone's does. The
 * clocks are compared and not the zones' names, as a phone can call the same zone by another name.
 */
export const setTime = (at: number, sent: string | undefined): string | undefined => {
  const zone = knownZone(sent ?? 'UTC');
  if (zone === undefined || wallAt(at, zone) === wallAt(at, phoneZone())) return undefined;
  return `${timeText(at, zone)}, ${zoneName(sent ?? 'UTC')}`;
};

const daysText = (days: ReadonlyArray<number>) => {
  const key = days.join('');
  if (key === everyDay.join('')) return 'Every day';
  if (key === '12345') return 'Weekdays';
  if (key === '06') return 'Weekends';
  return joined(days.map((day) => pluralDays[day] ?? ''));
};

/** What a schedule's fields say, before any zone, for each kind of pattern the page has words for. */
type Pattern =
  | { readonly kind: 'minutes'; readonly every: number }
  | { readonly kind: 'hourly'; readonly past: number }
  | { readonly kind: 'hours'; readonly every: number }
  | Times;

/** A few times of day, all as many minutes past the hour, on the days it runs. */
interface Times {
  readonly kind: 'times';
  readonly hours: ReadonlyArray<number>;
  readonly past: number;
  readonly on:
    | { readonly days: 'all' }
    | { readonly days: 'of-week' | 'of-month'; readonly listed: ReadonlyArray<number> };
}

const daysOf = (ofMonth: string, ofWeek: string): Times['on'] | undefined => {
  if (isAny(ofMonth) && isAny(ofWeek)) return { days: 'all' };
  if (isAny(ofMonth)) {
    const days = listed(ofWeek, 0, 6, dayNames);
    return days && { days: 'of-week', listed: days };
  }
  const dates = isAny(ofWeek) ? listed(ofMonth, 1, 31) : undefined;
  return dates && dates.length <= mostTimes ? { days: 'of-month', listed: dates } : undefined;
};

/** Reads the fields, undefined for a pattern of no kind the page has words for. */
const patternOf = (fields: ReadonlyArray<string>): Pattern | undefined => {
  const [minute = '', hour = '', ofMonth = '', month = '', ofWeek = ''] = fields;
  const on = daysOf(ofMonth, ofWeek);
  if (fields.length !== 5 || !isAny(month) || on === undefined) return undefined;
  const isDaily = on.days === 'all';

  const minuteStep = minute === '*' ? 1 : stepOf(minute, 60);
  if (minuteStep !== undefined)
    return isDaily && isAny(hour) ? { kind: 'minutes', every: minuteStep } : undefined;
  const [past, ...others] = listed(minute, 0, 59) ?? [];
  if (past === undefined || others.length > 0) return undefined;

  if (isAny(hour)) return isDaily ? { kind: 'hourly', past } : undefined;
  const hourStep = stepOf(hour, 24);
  if (hourStep !== undefined && 24 / hourStep > mostTimes)
    return isDaily ? { kind: 'hours', every: hourStep } : undefined;
  const hours =
    hourStep === undefined
      ? listed(hour, 0, 23)
      : Array.from({ length: 24 / hourStep }, (_, index) => index * hourStep);
  return hours && hours.length <= mostTimes ? { kind: 'times', hours, past, on } : undefined;
};

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

/** The zone a schedule is set in, against the phone's. */
interface SetIn {
  readonly zone: string;
  /** What the page calls it. */
  readonly name: string;
  readonly now: number;
  /** How many minutes the phone's clocks are ahead of those there. */
  readonly ahead: number;
}

/** None when the zone, half an hour away, moves these off the minutes the words mean. */
const minutesInWords = (every: number, { ahead }: SetIn): Schedule | undefined => {
  if (ahead % every !== 0) return undefined;
  return { words: every === 1 ? 'Every minute' : `Every ${every} minutes` };
};

const hourlyInWords = (past: number, { ahead }: SetIn): Schedule => {
  const here = (((past + ahead) % 60) + 60) % 60;
  return { words: here === 0 ? 'Every hour, on the hour' : `Every hour, at ${here} minutes past` };
};

/** The times and days here, with those it is set as when they differ. */
const timesInWords = ({ hours, past, on }: Times, { zone, name, now, ahead }: SetIn): Schedule => {
  const today = Math.floor(wallAt(now, zone) / dayMs) * dayMs;
  const times = hours.map((hour) => {
    const at = instantOf(today + (hour * 60 + past) * minuteMs, zone);
    const sinceToday = wallAt(at, phoneZone()) - today;
    // How many days on it is here, and the time of that day.
    const days = Math.floor(sinceToday / dayMs);
    return { at, days, clock: sinceToday - days * dayMs };
  });
  const byClock = [...times].sort((a, b) => a.clock - b.clock);
  const here = joined(byClock.map(({ at }) => timeText(at)));
  const there = `${joined(times.map(({ at }) => timeText(at, zone)))}, ${name}`;
  const told = (words: string, setAs: string): Schedule =>
    ahead === 0 ? { words } : { words, setAs };
  if (on.days === 'all') return told(`Every day at ${here}`, there);

  // Every time falls as many days on, or else the days have no short words but those they are set in.
  const [{ days: shift } = { days: 0 }] = times;
  const isShiftedWhole = times.every(({ days }) => days === shift);
  if (on.days === 'of-month') {
    const dates = `On day ${joined(on.listed.map(String))} of the month`;
    return isShiftedWhole && shift === 0
      ? told(`${dates} at ${here}`, there)
      : { words: `${dates} at ${there}` };
  }
  const daysThere = daysText(on.listed);
  if (!isShiftedWhole) return { words: `${daysThere} at ${there}` };
  const daysHere = on.listed.map((day) => (day + shift + 7) % 7).sort((a, b) => a - b);
  return told(`${daysText(daysHere)} at ${here}`, shift === 0 ? there : `${daysThere} at ${there}`);
};

/** What a schedule set in the zone `sent` is in words, undefined for a pattern or a zone with none. */
const inWords = (
  fields: ReadonlyArray<string>,
  sent: string,
  now: number,
): Schedule | undefined => {
  const pattern = patternOf(fields);
  const zone = knownZone(sent);
  if (pattern === undefined || zone === undefined) return undefined;
  const ahead = (wallAt(now, phoneZone()) - wallAt(now, zone)) / minuteMs;
  const setIn = { zone, name: zoneName(sent), now, ahead };
  switch (pattern.kind) {
    case 'minutes':
      return minutesInWords(pattern.every, setIn);
    case 'hourly':
      return hourlyInWords(pattern.past, setIn);
    case 'hours':
      return { words: `Every ${pattern.every} hours` };
    case 'times':
      return timesInWords(pattern, setIn);
  }
};

/** A trigger's schedule at `now`, whose clocks its times are told by; undefined for a trigger with none. */
export const scheduleOf = (
  { cron, zone = 'UTC' }: Pick<KeptTrigger, 'cron' | 'zone'>,
  now: number,
): Schedule | undefined =>
  cron === undefined
    ? undefined
    : (inWords(cron.trim().split(/\s+/), zone, now) ?? { words: `${cron}, ${zone}` });
