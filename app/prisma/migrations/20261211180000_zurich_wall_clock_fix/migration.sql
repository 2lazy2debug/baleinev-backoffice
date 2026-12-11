-- One-off data fix, no schema change.
--
-- Until now the server (which runs in UTC) turned Swiss wall-clock input into a
-- Date with `new Date("YYYY-MM-DDTHH:MM")`, which reads it as UTC. So a
-- 19:22 typed in Zurich was stored as 19:22Z instead of 18:22Z (17:22Z in
-- summer) and showed up one or two hours late in the browser. The code now goes
-- through lib/zurich-time.ts; this converts the rows already written that way.
--
-- The columns are `timestamp(3)` without time zone and hold UTC. Every writer
-- of these three columns went through the wall-clock-as-UTC parse
-- (calendar/actions.ts, tasks/actions.ts, events/actions.ts staffShiftTaskFields),
-- so there is nothing to exclude. `x AT TIME ZONE 'Europe/Zurich'` reads the
-- stored wall clock as Swiss time and yields the true instant; the outer
-- `AT TIME ZONE 'UTC'` turns it back into a UTC wall clock for storage.
--
-- Run exactly once: a second run would shift the rows again.

UPDATE "Appointment"
SET "startAt" = ("startAt" AT TIME ZONE 'Europe/Zurich') AT TIME ZONE 'UTC',
    "endAt" = CASE
      WHEN "endAt" IS NULL THEN NULL
      ELSE ("endAt" AT TIME ZONE 'Europe/Zurich') AT TIME ZONE 'UTC'
    END;

UPDATE "Task"
SET "dueDate" = ("dueDate" AT TIME ZONE 'Europe/Zurich') AT TIME ZONE 'UTC'
WHERE "dueDate" IS NOT NULL;
