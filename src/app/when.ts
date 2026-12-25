// The day and the time of something that happened, as each screen puts them together.

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** The day `at` fell on, seen from `now`, and its time: "today" or "yesterday", or "14 Dec". */
export const dayAndTime = (at: number, now: number) => {
  const then = new Date(at);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const time = then.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (sameDay(then, new Date(now))) return { day: 'today', time };
  if (sameDay(then, yesterday)) return { day: 'yesterday', time };
  return { day: then.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), time };
};

/** "today at 09:41", "yesterday at 18:02" or "14 Dec at 18:02". */
export const dayAtTime = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return `${day} at ${time}`;
};
