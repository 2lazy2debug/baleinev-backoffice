import Link from "next/link";
import { CalendarArrowDown, History, Settings } from "lucide-react";

import { getCurrentUserAccess } from "@/lib/access";
import { prisma } from "@/lib/db";
import { resolveEditionIdOrNull } from "@/lib/edition-context";
import { isEventDayPast, isEventExpired } from "@/lib/events";
import { getDictionary, getLocale } from "@/lib/i18n";

import { WritableEditionOnly } from "@/components/edition-read-only";

import EventsPageClient from "./client";
import CreateEventModal from "./create-event-modal";
import { EmptyPage, PageHeader, buttonClasses, compactOnMobileWidths, iconButtonClasses } from "@/components/ui";

export default async function EventsPage() {
  const access = await getCurrentUserAccess({ allowGuest: true });
  const locale = await getLocale();
  const copy = getDictionary(locale);
  const isAdmin = access.role === "ADMIN";
  const isGuest = access.role === "GUEST";
  const guestEmptyPage = (
    <EmptyPage eyebrow={copy.events.title} title={copy.events.guestNoEventsTitle}>
      {copy.events.guestNoEventsHint}
    </EmptyPage>
  );

  const editionId = await resolveEditionIdOrNull();

  const [eventTypes, activeEdition, allUsers] = await Promise.all([
    prisma.eventType.findMany({ orderBy: { name: "asc" } }),
    editionId ? prisma.edition.findUnique({
      where: { id: editionId },
      include: {
        events: {
          orderBy: { startDate: "asc" },
          include: {
            eventType: true,
            days: {
              orderBy: { date: "asc" },
              include: {
                shifts: {
                  orderBy: [{ noTime: "asc" }, { startTime: "asc" }],
                  include: {
                    assignments: {
                      include: { user: { select: { id: true, name: true } } },
                    },
                    unavailabilities: {
                      // The privacy line. A reader loads only their own row; an
                      // admin loads everyone's, because telling "no" apart from
                      // "no answer" is their job.
                      where: isAdmin ? undefined : { userId: access.id },
                      // A guest has no "unavailable" answer — they may only sign up and withdraw.
                      take: isGuest ? 0 : undefined,
                      select: { id: true, userId: true, user: { select: { id: true, name: true } } },
                    },
                  },
                },
              },
            },
          },
        },
        costCenters: { orderBy: { code: "asc" } },
      },
    }) : Promise.resolve(null),
    isAdmin ? prisma.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);

  if (!activeEdition) {
    if (isGuest) return guestEmptyPage;
    return (
      <EmptyPage eyebrow={copy.events.title} title={copy.common.noEditionSelected}>
        {copy.common.pickEditionHint}
      </EmptyPage>
    );
  }

  // For a member, expired events keep their place in the ordering but sit below every
  // active one — two stable filters over the query's own `startDate` order,
  // rather than a second sort key.
  const now = new Date();
  const eventsWithExpiry = activeEdition.events.map((event) => {
    const isExpired = isEventExpired(event, now);
    return {
      ...event,
      isExpired,
      // An expired event is wholly past, even if it trails an off or empty day
      // whose date isn't over yet — otherwise that day alone would jump the queue.
      days: event.days.map((day) => ({ ...day, isPast: isExpired || isEventDayPast(day, now) })),
    };
  });
  // A guest sees only what they can still sign up for; a member keeps expired
  // events, listed below the active ones.
  const events = isGuest
    ? eventsWithExpiry.filter((event) => !event.isExpired)
    : [
        ...eventsWithExpiry.filter((event) => !event.isExpired),
        ...eventsWithExpiry.filter((event) => event.isExpired),
      ];

  if (isGuest && events.length === 0) return guestEmptyPage;

  return (
    <div className="space-y-4 lg:space-y-8">
      <PageHeader
        eyebrow={copy.events.title}
        title={activeEdition.name}
        description={copy.events.subtitle}
        actions={
          <>
            {/* Every signed-in user, guests included: it only carries their own shifts. */}
            <a
              href="/api/events/my-shifts"
              download
              title={copy.events.exportMyShifts}
              aria-label={copy.events.exportMyShifts}
              className={buttonClasses("secondary", "md", compactOnMobileWidths.md)}
            >
              <CalendarArrowDown />
              <span className="hidden lg:inline">{copy.events.exportMyShifts}</span>
            </a>
            {isAdmin ? (
            <>
            <WritableEditionOnly>
              <CreateEventModal
                eventTypes={eventTypes}
                costCenters={activeEdition.costCenters}
                editionStartDate={activeEdition.startDate ? activeEdition.startDate.toISOString().slice(0, 10) : null}
                editionEndDate={activeEdition.endDate ? activeEdition.endDate.toISOString().slice(0, 10) : null}
                copy={{
                  createEvent: copy.events.createEvent,
                  cancel: copy.shell.cancel,
                  noEventTypes: copy.events.noEventTypes,
                  eventName: copy.events.eventName,
                  eventType: copy.events.eventType,
                  costCenter: copy.events.costCenter,
                  startDate: copy.events.startDate,
                  endDate: copy.events.endDate,
                  notes: copy.events.notes,
                  dateOrderError: copy.events.dateOrderError,
                  dateOutOfEditionRange: copy.events.dateOutOfEditionRange,
                }}
              />
            </WritableEditionOnly>
            {/* Event types are global, so this stays reachable in a closed
                edition — which is also why it sits outside WritableEditionOnly. */}
            <Link
              href="/events/settings"
              title={copy.events.settingsTitle}
              aria-label={copy.events.settingsTitle}
              className={iconButtonClasses("neutral", "md")}
            >
              <Settings />
            </Link>
            <Link
              href="/events/logs"
              title={copy.events.logsTitle}
              aria-label={copy.events.logsTitle}
              className={iconButtonClasses("neutral", "md")}
            >
              <History />
            </Link>
            </>
            ) : null}
          </>
        }
      />

      <EventsPageClient
        isAdmin={isAdmin}
        accessId={access.id}
        canDecline={!isGuest}
        boardLabel={isGuest ? null : copy.kanban.board}
        events={events}
        allUsers={allUsers}
        copy={copy.events}
        shellCopy={{ save: copy.shell.save, cancel: copy.shell.cancel }}
        cannotBeUndone={copy.common.cannotBeUndone}
        locale={locale}
      />
    </div>
  );
}
