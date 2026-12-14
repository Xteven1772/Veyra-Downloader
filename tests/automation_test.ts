import { calculateNextRunAt } from "../src/automation.ts";

Deno.test("daily schedule calculates the next local occurrence", () => {
  const now = new Date(2026, 0, 5, 8, 0, 0, 0).getTime();
  const actual = calculateNextRunAt({ type: "daily", time: "09:30" }, now);
  const expected = new Date(2026, 0, 5, 9, 30, 0, 0).getTime();
  if (actual !== expected) throw new Error(`Expected ${expected}, received ${actual}`);
});

Deno.test("weekly schedule rolls to the next selected weekday", () => {
  const now = new Date(2026, 0, 5, 10, 0, 0, 0).getTime(); // Monday
  const actual = calculateNextRunAt({ type: "weekly", time: "09:00", weekdays: [1, 4] }, now);
  const expected = new Date(2026, 0, 8, 9, 0, 0, 0).getTime(); // Thursday
  if (actual !== expected) throw new Error(`Expected ${expected}, received ${actual}`);
});

Deno.test("interval schedule enforces minimum and maximum values", () => {
  const now = 1_000_000;
  const actual = calculateNextRunAt({ type: "interval", intervalMinutes: 30 }, now);
  if (actual !== now + 30 * 60_000) throw new Error("Unexpected interval timestamp");
  let rejected = false;
  try { calculateNextRunAt({ type: "interval", intervalMinutes: 2 }, now); } catch { rejected = true; }
  if (!rejected) throw new Error("Intervals below 5 minutes must be rejected");
});

Deno.test("one-time schedules reject timestamps in the past", () => {
  let rejected = false;
  try { calculateNextRunAt({ type: "once", runAt: 100 }, 101); } catch { rejected = true; }
  if (!rejected) throw new Error("Past one-time schedules must be rejected");
});
