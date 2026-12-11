import { NextResponse } from "next/server";

import { getCurrentUserAccess } from "@/lib/access";
import { prisma } from "@/lib/db";
import { resolveEditionIdOrNull } from "@/lib/edition-context";
import { isEventExpired } from "@/lib/events";
import { getDictionary, getLocale } from "@/lib/i18n";
import { renderShiftsIcs } from "@/lib/shift-ics";

/**
 * The signed-in user's own shifts in the current edition, as an .ics file to
 * import into a calendar. Past shifts are included. Like the schedule PDF, any
 * signed-in user may pull it — it only ever carries their own assignments.
 */
export async function GET(request: Request) {
  const access = await getCurrentUserAccess({ allowGuest: true });

  try {
    const editionId = await resolveEditionIdOrNull();
    if (!editionId) {
      return NextResponse.json({ error: "No edition selected." }, { status: 404 });
    }

    const assignments = await prisma.staffAssignment.findMany({
      where: {
        userId: access.id,
        shift: { eventDay: { isOff: false, event: { editionId } } },
      },
      select: {
        id: true,
        shift: {
          select: {
            startTime: true,
            endTime: true,
            noTime: true,
            role: true,
            eventDay: {
              select: {
                date: true,
                isOff: true,
                event: {
                  select: {
                    name: true,
                    endDate: true,
                    days: {
                      select: {
                        date: true,
                        isOff: true,
                        shifts: { select: { startTime: true, endTime: true, noTime: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ shift: { eventDay: { date: "asc" } } }, { shift: { startTime: "asc" } }],
    });

    // A guest reaches only the events /events lists for them: not yet over.
    const now = new Date();
    const visible =
      access.role === "GUEST"
        ? assignments.filter((a) => !isEventExpired(a.shift.eventDay.event, now))
        : assignments;

    const copy = getDictionary(await getLocale()).events;
    const host = new URL(request.url).host || "baleinev";

    const ics = renderShiftsIcs(
      visible.map((a) => ({
        assignmentId: a.id,
        eventName: a.shift.eventDay.event.name,
        role: a.shift.role,
        dayDate: a.shift.eventDay.date,
        dayIsOff: a.shift.eventDay.isOff,
        startTime: a.shift.startTime,
        endTime: a.shift.endTime,
        noTime: a.shift.noTime,
      })),
      {
        calendarName: copy.myShiftsCalendarName,
        fallbackRole: copy.shiftFallbackRole,
        now,
        host,
      },
    );

    return new Response(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="baleinev-shifts.ics"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to export shifts." },
      { status: 400 },
    );
  }
}
