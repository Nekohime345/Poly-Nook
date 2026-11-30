import { getManilaChallengeWeekKey, isDateKey } from "@/lib/firebase-admin";

export function getCompletedChallengeWeeks(value: unknown) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter((week): week is string => isDateKey(week))));
}

export function getCurrentChallengeStreak(completedWeeks: string[], currentWeek = getManilaChallengeWeekKey()) {
  const completed = new Set(completedWeeks);
  let cursor = currentWeek;
  if (!completed.has(cursor)) {
    const previous = new Date(`${cursor}T00:00:00.000Z`);
    previous.setUTCDate(previous.getUTCDate() - 7);
    cursor = previous.toISOString().slice(0, 10);
  }

  let streak = 0;
  while (completed.has(cursor) && streak < 520) {
    streak += 1;
    const previous = new Date(`${cursor}T00:00:00.000Z`);
    previous.setUTCDate(previous.getUTCDate() - 7);
    cursor = previous.toISOString().slice(0, 10);
  }
  return streak;
}
