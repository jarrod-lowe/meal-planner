// Add a trip before this (DESIGN §7.4, Overview): the time a new trip starts
// with when it's added from a shortfall card.
import type { LocalDateTime } from '#lib/engine/index.js';

const leadMinutes = 2 * 60;

const pad = (value: number) => String(value).padStart(2, '0');

/** The mealtime's `at`, 2 hours earlier, but no earlier than 00:00 that day. */
export function tripTimeBefore(at: LocalDateTime): LocalDateTime {
  const day = at.slice(0, 10);
  const minutes = Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16));
  const before = Math.max(0, minutes - leadMinutes);
  return `${day}T${pad(Math.floor(before / 60))}:${pad(before % 60)}`;
}
