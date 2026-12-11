import { NextResponse } from "next/server";

import { getCurrentUserAccess } from "@/lib/access";
import { prisma } from "@/lib/db";
import { resolveEditionIdOrNull } from "@/lib/edition-context";
import { isEventExpired } from "@/lib/events";
import { getDictionary, getLocale } from "@/lib/i18n";
import { renderShiftsIcs } from "@/lib/shift-ics";

type RouteContext = {
  params: Promise<{ eventId: string }>;
};

/** A filename-safe slug of the event's name, so two exports don't both land as the same file. */
function fileSlug(name: string) {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "event";
}

/**
 * The signed-in user's own shifts in one event, as an .ics file to import into
 * a calendar. Past shifts are included. Same reach as the schedule PDF: any
 * signed-in user, a guest only for the events /events lists for them.
 */
export async function GET(request: Request, context: RouteContext) {
  const access = await getCurrentUserAccess({ allowGuest: true });

  try {
    const { eventId } = await context.params;

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: {
        name: true,
        editionId: true,
        endDate: true,
        days: {
          where: { isOff: false },
          orderBy: { date: "asc" },
          select: {
            date: true,
            isOff: true,
            shifts: {
              orderBy: [{ noTime: "asc" }, { startTime: "asc" }],
              select: {
                startTime: true,
                endTime: true,
                noTime: true,
                role: true,
                assignments: { where: { userId: access.id }, select: { id: true } },
              },
            },
          },
        },
      },
    });

    if (!event) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    // A guest reaches only the events /events lists for them: the default
    // edition's, not yet over. Anything else reads as not found.
    if (
      access.role === "GUEST" &&
      (event.editionId !== (await resolveEditionIdOrNull()) || isEventExpired(event))
    ) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    const copy = getDictionary(await getLocale()).events;
    const host = new URL(request.url).host || "baleinev";

    const shifts = event.days.flatMap((day) =>
      day.shifts.flatMap((shift) =>
        shift.assignments.map((assignment) => ({
          assignmentId: assignment.id,
          eventName: event.name,
          role: shift.role,
          dayDate: day.date,
          dayIsOff: day.isOff,
          startTime: shift.startTime,
          endTime: shift.endTime,
          noTime: shift.noTime,
        })),
      ),
    );

    const ics = renderShiftsIcs(shifts, {
      calendarName: `${event.name} — ${copy.myShiftsCalendarName}`,
      fallbackRole: copy.shiftFallbackRole,
      now: new Date(),
      host,
    });

    return new Response(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileSlug(event.name)}-my-shifts.ics"`,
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
