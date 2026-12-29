import type { State } from './types';

/** Simulated clock: 2026-12-28 09:00 plus the minutes that long jobs took. */
export function clock(state: State): { date: string; time: string } {
  const total = 9 * 60 + state.minutes;
  const two = (value: number) => String(value).padStart(2, '0');
  return { date: `2026-12-${28 + Math.floor(total / 1440)}`, time: `${two(Math.floor(total / 60) % 24)}:${two(total % 60)}` };
}

export function dateLine(state: State): string {
  const { date, time } = clock(state);
  const day = Number(date.slice(-2));
  return `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][(day - 28) % 7]} Dec ${day} ${time}:00 +07 2026`;
}
