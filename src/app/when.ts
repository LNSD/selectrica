// The day and the time of something that happened or is to come, as each screen puts them together and as a copied
// text writes them.

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** The day `at` falls on, seen from `now`, and its time: "today", "yesterday" or "tomorrow", or "14 Dec". */
export const dayAndTime = (at: number, now: number) => {
  const then = new Date(at);
  const dayFromNow = (days: number) => {
    const day = new Date(now);
    day.setDate(day.getDate() + days);
    return day;
  };
  const time = then.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (sameDay(then, new Date(now))) return { day: 'today', time };
  if (sameDay(then, dayFromNow(-1))) return { day: 'yesterday', time };
  if (sameDay(then, dayFromNow(1))) return { day: 'tomorrow', time };
  return { day: then.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), time };
};

/** The time alone when it was today, else after its day: "09:10", "yesterday, 18:02" or "14 Dec, 18:02". */
export const timeOrDayAndTime = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return day === 'today' ? time : `${day}, ${time}`;
};

/** The time alone when it was today, else its day alone: "09:10", "yesterday" or "14 Dec". */
export const timeOrDay = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return day === 'today' ? time : day;
};

/** The date `at` falls on, with its year when that is another than now: "14 Dec" or "14 Dec 2025". */
const dateWithOtherYear = (at: number, now: number) => {
  const then = new Date(at);
  return then.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(then.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
  });
};

/**
 * The time alone when it was today, else its date: "09:10", "14 Dec" or "14 Dec 2025". For a saved copy, which can be read
 * days later: it never says "yesterday", so no row there counts from now.
 */
export const timeOrDate = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return day === 'today' ? time : dateWithOtherYear(at, now);
};

/** The day alone, with its year when that is another: "today", "14 Dec" or "14 Dec 2025". */
export const dayWithOtherYear = (at: number, now: number) => {
  const { day } = dayAndTime(at, now);
  return ['today', 'yesterday', 'tomorrow'].includes(day) ? day : dateWithOtherYear(at, now);
};

/** "today at 09:41", "yesterday at 18:02" or "14 Dec at 18:02". */
export const dayAtTime = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return `${day} at ${time}`;
};

/** The day of a time a server wrote, in the phone's language and time zone; none for any other text. */
export const dayWithYear = (written: string) => {
  const at = new Date(written);
  return Number.isNaN(at.getTime())
    ? undefined
    : at.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;
const twoDigits = (value: number) => String(value).padStart(2, '0');

// A copied text is read by someone else, on another phone or computer, so it is written the same in every locale.

/** "22 Dec 2026". */
export const writtenDay = (at: number) => {
  const then = new Date(at);
  return `${then.getDate()} ${months[then.getMonth()]} ${then.getFullYear()}`;
};

/** "10:53:02", or "10:53" without its seconds. */
export const writtenTime = (at: number, { seconds }: { readonly seconds: boolean }) => {
  const then = new Date(at);
  const parts = [then.getHours(), then.getMinutes(), ...(seconds ? [then.getSeconds()] : [])];
  return parts.map(twoDigits).join(':');
};

/** The phone's time zone at a time, as "UTC+01:00". */
export const writtenZone = (at: number) => {
  const ahead = -new Date(at).getTimezoneOffset();
  const size = Math.abs(ahead);
  const sign = ahead < 0 ? '-' : '+';
  return `UTC${sign}${twoDigits(Math.floor(size / 60))}:${twoDigits(size % 60)}`;
};
