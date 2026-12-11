"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Ban, CalendarArrowDown, Check, ChevronDown, ChevronUp, FileText, Link2, Pencil, Plus, SquareKanban } from "lucide-react";

import { useEditionReadOnly } from "@/components/edition-read-only";
import { FormError } from "@/components/form-error";
import { Badge, Button, Card, Chip, ChipRemoveButton, ConfirmDelete, IconButton, Panel, PanelHeader, SectionTitle, Select, buttonClasses, cn, compactOnMobileWidths, microLabelClasses, nestedSurfaceClasses, scrollToBelowTopBar } from "@/components/ui";
import { isTimelessShiftLocked, pastDaysLast } from "@/lib/events";
import type { Locale } from "@/lib/i18n-dictionaries";
import { initialActionState } from "@/lib/server-action-helpers";

import {
  adminAssignUserToShiftAction,
  clearUnavailableForShiftAction,
  deleteEventAction,
  deleteShiftAction,
  markUnavailableForShiftAction,
  signUpForShiftAction,
  toggleEventDayOffAction,
  withdrawFromShiftAction,
} from "./actions";
import AddShiftForm from "./add-shift-form";
import DuplicateDayModal from "./duplicate-day-modal";
import EventInfoModal from "./event-info-modal";
import EventResponsesModal, { type EventResponses } from "./event-responses-modal";
import EditShiftForm from "./edit-shift-form";

/**
 * A shared link is `/events#event-<id>`: the whole point is that staff open it
 * and land on their event instead of scrolling a season's worth of panels. The
 * prefix keeps the anchor from colliding with any other id on the page.
 */
const eventAnchorPrefix = "event-";

function eventAnchorId(eventId: string) {
  return `${eventAnchorPrefix}${eventId}`;
}

function formatTime(t: string) {
  return t.slice(0, 5);
}

/**
 * "Monday - 15.09.2026" / "lundi - 15.09.2026" (capitalized to "Lundi"). Event
 * days are pure calendar dates with no time-of-day, so everything reads off
 * UTC fields — the same reason the old `toISOString().slice(0, 10)` worked
 * regardless of the browser's timezone.
 */
function formatDate(d: Date | string, locale: Locale) {
  const date = new Date(d);
  const intlLocale = locale === "fr" ? "fr-CH" : "en-CH";
  const weekday = new Intl.DateTimeFormat(intlLocale, { weekday: "long", timeZone: "UTC" }).format(date);
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = date.getUTCFullYear();
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} - ${day}.${month}.${year}`;
}

/**
 * Who has answered this event: at least one StaffAssignment or
 * ShiftUnavailability on any shift of any non-off day. The denominator is
 * every user, admin-only, so this is only ever called for an admin.
 */
function eventResponses(event: EventItem, allUsers: UserItem[]): EventResponses {
  const shiftCounts = new Map<string, number>();
  const unavailableUserIds = new Set<string>();

  for (const day of event.days) {
    if (day.isOff) continue;
    for (const shift of day.shifts) {
      for (const assignment of shift.assignments) {
        shiftCounts.set(assignment.userId, (shiftCounts.get(assignment.userId) ?? 0) + 1);
      }
      for (const unavailability of shift.unavailabilities) {
        unavailableUserIds.add(unavailability.userId);
      }
    }
  }

  const answered: EventResponses["answered"] = [];
  const noAnswer: EventResponses["noAnswer"] = [];

  for (const user of allUsers) {
    const shiftCount = shiftCounts.get(user.id) ?? 0;
    const isUnavailable = unavailableUserIds.has(user.id);

    if (shiftCount > 0 || isUnavailable) {
      answered.push({ id: user.id, name: user.name, shiftCount, unavailableOnly: shiftCount === 0 });
    } else {
      noAnswer.push({ id: user.id, name: user.name });
    }
  }

  return { answered, noAnswer };
}

type UserItem = {
  id: string;
  name: string;
};

type AssignmentItem = {
  id: string;
  userId: string;
  user: { id: string; name: string };
};

type UnavailabilityItem = {
  id: string;
  userId: string;
  user: { id: string; name: string };
};

type ShiftItem = {
  id: string;
  startTime: string | null;
  endTime: string | null;
  noTime: boolean;
  role: string | null;
  capacity: number;
  assignments: AssignmentItem[];
  unavailabilities: UnavailabilityItem[];
};

type EventDayItem = {
  id: string;
  date: Date | string;
  isOff: boolean;
  /** Finished as of this render — drawn grayed out, below the days still to come. */
  isPast: boolean;
  shifts: ShiftItem[];
};

type EventItem = {
  id: string;
  name: string;
  startDate: Date | string;
  endDate: Date | string;
  notes: string | null;
  info: string | null;
  isExpired: boolean;
  eventType: { name: string; color: string | null };
  days: EventDayItem[];
};

type EventsCopy = {
  noEvents: string;
  deleteEvent: string;
  collapseEvent: string;
  expandEvent: string;
  editShift: string;
  deleteShift: string;
  isOff: string;
  expired: string;
  toggleOn: string;
  toggleOff: string;
  noShifts: string;
  full: string;
  reinforcementLocked: string;
  withdraw: string;
  signUp: string;
  unavailable: string;
  availableAgain: string;
  unavailableStaff: string;
  assignStaff: string;
  role: string;
  genericShiftLabel: string;
  noTime: string;
  addShift: string;
  shiftOverlapWarning: string;
  exportPdf: string;
  exportMyShifts: string;
  pdfGenerationError: string;
  downloadingPdf: string;
  copyEventLink: string;
  eventLinkCopied: string;
  eventLinkCopyFailed: string;
  duplicateDay: string;
  duplicateDayTitle: string;
  duplicateDayDescription: string;
  duplicateDayEmpty: string;
  duplicateDayHasShifts: string;
  eventInfo: string;
  eventInfoEmpty: string;
  eventInfoPlaceholder: string;
  write: string;
  preview: string;
  nothingToPreview: string;
  responses: string;
  responsesAnswered: string;
  responsesNoAnswer: string;
  responsesShiftCount: string;
  responsesUnavailableOnly: string;
  responsesEveryoneAnswered: string;
};

type Props = {
  isAdmin: boolean;
  accessId: string;
  /** Whether the viewer may answer "unavailable". Guests may only sign up and withdraw. */
  canDecline: boolean;
  /** Label of the per-event kanban link; null hides it (guests have no board). */
  boardLabel: string | null;
  events: EventItem[];
  allUsers: UserItem[];
  copy: EventsCopy;
  shellCopy: { save: string; cancel: string };
  cannotBeUndone: string;
  locale: Locale;
};

export default function EventsPageClient({
  isAdmin,
  accessId,
  canDecline,
  boardLabel,
  events,
  allUsers,
  copy,
  shellCopy,
  cannotBeUndone,
  locale,
}: Props) {
  const [deleteEventState, deleteEventFormAction, isDeletingEvent] = useActionState(
    deleteEventAction,
    initialActionState
  );
  const [toggleDayOffState, toggleDayOffFormAction, isTogglingDayOff] = useActionState(
    toggleEventDayOffAction,
    initialActionState
  );
  const [signUpState, signUpFormAction, isSigningUp] = useActionState(signUpForShiftAction, initialActionState);
  const [withdrawState, withdrawFormAction, isWithdrawing] = useActionState(
    withdrawFromShiftAction,
    initialActionState
  );
  const [markUnavailableState, markUnavailableFormAction, isMarkingUnavailable] = useActionState(
    markUnavailableForShiftAction,
    initialActionState
  );
  const [clearUnavailableState, clearUnavailableFormAction, isClearingUnavailable] = useActionState(
    clearUnavailableForShiftAction,
    initialActionState
  );
  const isReadOnly = useEditionReadOnly();
  const canManageEvents = isAdmin && !isReadOnly;
  const [adminAssignState, adminAssignFormAction, isAdminAssigning] = useActionState(
    adminAssignUserToShiftAction,
    initialActionState
  );
  const [deleteShiftState, deleteShiftFormAction, isDeletingShift] = useActionState(
    deleteShiftAction,
    initialActionState
  );

  // Collapsing is a reading aid, not a permission: everyone gets it, and an
  // event starts open so the page looks the way it always has — except an
  // expired one, which starts collapsed and can still be opened by hand.
  const [collapsedEventIds, setCollapsedEventIds] = useState<ReadonlySet<string>>(
    () => new Set(events.filter((event) => event.isExpired).map((event) => event.id))
  );

  function toggleEventCollapsed(eventId: string) {
    setCollapsedEventIds((current) => {
      const next = new Set(current);
      if (!next.delete(eventId)) next.add(eventId);
      return next;
    });
  }

  // One switch for every shift's "Unavailable" card, whichever one is pressed:
  // an admin either wants to read the declines or wants them out of the way.
  const [unavailableCollapsed, setUnavailableCollapsed] = useState(false);

  // One shift at a time reads as fields instead of labels — the journal table's
  // rule, so a row never turns into an editor while another one is open.
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  // One line for whatever the header's client-side actions report — the PDF
  // fetch and the link copy both fail the same way, in the same place.
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloadingEventId, setDownloadingEventId] = useState<string | null>(null);
  const [copiedEventId, setCopiedEventId] = useState<string | null>(null);
  const [highlightedEventId, setHighlightedEventId] = useState<string | null>(null);

  // Landing from a shared link. The browser scrolls to an anchor on its own, but
  // not once hydration has moved the page under it — and on a column of
  // near-identical panels nothing would say which one was meant.
  useEffect(() => {
    function focusHashedEvent() {
      const anchorId = window.location.hash.slice(1);
      if (!anchorId.startsWith(eventAnchorPrefix)) return;

      const target = document.getElementById(anchorId);
      if (!target) return;

      scrollToBelowTopBar(target);
      setHighlightedEventId(anchorId.slice(eventAnchorPrefix.length));
    }

    focusHashedEvent();
    window.addEventListener("hashchange", focusHashedEvent);
    return () => window.removeEventListener("hashchange", focusHashedEvent);
  }, []);

  // The ring says "this one", then gets out of the way — left on, it would read
  // as selection state.
  useEffect(() => {
    if (!highlightedEventId) return;
    const timer = window.setTimeout(() => setHighlightedEventId(null), 2400);
    return () => window.clearTimeout(timer);
  }, [highlightedEventId]);

  useEffect(() => {
    if (!copiedEventId) return;
    const timer = window.setTimeout(() => setCopiedEventId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedEventId]);

  async function handleCopyLink(event: EventItem) {
    const anchor = `#${eventAnchorId(event.id)}`;
    // Put it in the address bar first, so the failure message below is true.
    window.history.replaceState(null, "", anchor);

    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${anchor}`);
      setActionError(null);
      setCopiedEventId(event.id);
    } catch {
      setActionError(copy.eventLinkCopyFailed);
    }
  }

  async function handleDownloadPdf(event: EventItem) {
    setDownloadingEventId(event.id);
    setActionError(null);

    try {
      const response = await fetch(`/api/events/${event.id}/pdf`);

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || copy.pdfGenerationError);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${event.name || "event"}-schedule.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : copy.pdfGenerationError);
    } finally {
      setDownloadingEventId(null);
    }
  }

  // The screen is the events themselves now — the event-type admin block that
  // used to sit above them lives in /events/settings.
  return events.length === 0 ? (
    <Card dashed>{copy.noEvents}</Card>
  ) : (
    <div className="space-y-4 lg:space-y-8">
      <FormError message={deleteEventState.error} />
      <FormError message={toggleDayOffState.error} />
      <FormError message={signUpState.error} />
      <FormError message={withdrawState.error} />
      <FormError message={markUnavailableState.error} />
      <FormError message={clearUnavailableState.error} />
      <FormError message={adminAssignState.error} />
      <FormError message={deleteShiftState.error} />
      <FormError message={actionError} />

      {events.map((event) => {
        const isCollapsed = collapsedEventIds.has(event.id);
        // One button, drawn where the breakpoint puts it: level with the
        // event's name on a phone — where the actions wrap to a second row
        // and burying "collapse" at the end of them defeats the point of
        // collapsing — and last in the action row once there is a row.
        const collapseButton = (
          <IconButton
            size="md"
            tone="neutral"
            label={isCollapsed ? copy.expandEvent : copy.collapseEvent}
            aria-expanded={!isCollapsed}
            onClick={() => toggleEventCollapsed(event.id)}
          >
            {isCollapsed ? <ChevronDown /> : <ChevronUp />}
          </IconButton>
        );

        return (
          <Panel
            key={event.id}
            /* The link target. `scroll-mt` is the floor for the browser's own
               anchor jump; <scrollToBelowTopBar> then measures the real bar. */
            id={eventAnchorId(event.id)}
            className={cn(
              "scroll-mt-24 lg:scroll-mt-4",
              event.isExpired ? "opacity-60" : undefined,
              highlightedEventId === event.id ? "ring-1 ring-[var(--accent)]" : undefined,
            )}
          >
            {/* Event header */}
            <PanelHeader className="flex-col items-start sm:flex-row">
              <div className="flex w-full items-start justify-between gap-2 sm:w-auto sm:justify-start">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: event.eventType.color ?? "var(--accent)" }}
                    />
                    <span className={microLabelClasses}>{event.eventType.name}</span>
                    {event.isExpired ? <Badge tone="neutral">{copy.expired}</Badge> : null}
                  </div>
                  <SectionTitle as="h3" className="mt-0.5">{event.name}</SectionTitle>
                  <p className="text-xs text-[var(--muted)]">{formatDate(event.startDate, locale)} → {formatDate(event.endDate, locale)}</p>
                  {event.notes ? <p className="mt-1 text-xs text-[var(--muted)]">{event.notes}</p> : null}
                </div>
                <div className="shrink-0 sm:hidden">{collapseButton}</div>
              </div>
              <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto">
                {/* The event's information page. Readers only see the button
                    once there is something to read; an admin always does. */}
                <EventInfoModal
                  eventId={event.id}
                  eventName={event.name}
                  info={event.info}
                  canEdit={canManageEvents}
                  copy={{
                    eventInfo: copy.eventInfo,
                    eventInfoEmpty: copy.eventInfoEmpty,
                    eventInfoPlaceholder: copy.eventInfoPlaceholder,
                    write: copy.write,
                    preview: copy.preview,
                    nothingToPreview: copy.nothingToPreview,
                    save: shellCopy.save,
                    cancel: shellCopy.cancel,
                  }}
                />
                {/* Who hasn't replied yet — the admin's view of the feature. */}
                {isAdmin ? (
                  <EventResponsesModal
                    eventName={event.name}
                    responses={eventResponses(event, allUsers)}
                    copy={{
                      responses: copy.responses,
                      responsesAnswered: copy.responsesAnswered,
                      responsesNoAnswer: copy.responsesNoAnswer,
                      responsesShiftCount: copy.responsesShiftCount,
                      responsesUnavailableOnly: copy.responsesUnavailableOnly,
                      responsesEveryoneAnswered: copy.responsesEveryoneAnswered,
                    }}
                  />
                ) : null}
                {boardLabel ? (
                  <Link
                    href={`/events/${event.id}/board`}
                    aria-label={boardLabel}
                    title={boardLabel}
                    className={buttonClasses("secondary", "md", compactOnMobileWidths.md)}
                  >
                    <SquareKanban />
                    <span className="hidden lg:inline">{boardLabel}</span>
                  </Link>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  icon={<FileText />}
                  compactOnMobile
                  disabled={downloadingEventId === event.id}
                  onClick={() => handleDownloadPdf(event)}
                >
                  {downloadingEventId === event.id ? copy.downloadingPdf : copy.exportPdf}
                </Button>
                {/* The caller's own shifts in this event, as an .ics to import into
                    a calendar — only offered once there is at least one. */}
                {event.days.some((day) => !day.isOff && day.shifts.some((shift) => shift.assignments.some((a) => a.userId === accessId))) ? (
                  <a
                    href={`/api/events/${event.id}/my-shifts`}
                    download
                    aria-label={copy.exportMyShifts}
                    title={copy.exportMyShifts}
                    className={buttonClasses("secondary", "md", compactOnMobileWidths.md)}
                  >
                    <CalendarArrowDown />
                    <span className="hidden lg:inline">{copy.exportMyShifts}</span>
                  </a>
                ) : null}
                {/* Copies `/events#event-<id>` — the same action for everyone,
                    since reading an event is not a permission. */}
                <IconButton
                  size="md"
                  tone={copiedEventId === event.id ? "save" : "neutral"}
                  label={copiedEventId === event.id ? copy.eventLinkCopied : copy.copyEventLink}
                  onClick={() => handleCopyLink(event)}
                >
                  {copiedEventId === event.id ? <Check /> : <Link2 />}
                </IconButton>
                {canManageEvents ? (
                  <>
                    <form id={`delete-event-${event.id}`} action={deleteEventFormAction}>
                      <input type="hidden" name="id" value={event.id} />
                    </form>
                    <ConfirmDelete
                      form={`delete-event-${event.id}`}
                      trigger="button"
                      label={copy.deleteEvent}
                      subject={event.name}
                      message={cannotBeUndone}
                      cancelLabel={shellCopy.cancel}
                      disabled={isDeletingEvent}
                    />
                  </>
                ) : null}
                {/* Last in the row from `sm` up; on a phone it is already up
                    beside the title. */}
                <div className="hidden sm:block">{collapseButton}</div>
              </div>
            </PanelHeader>

            {/* Days — the header is the whole event once collapsed. */}
            {isCollapsed ? null : (
              <div className="divide-y divide-[var(--line)]">
                {pastDaysLast(event.days).map((day) => (
                  <div
                    key={day.id}
                    className={cn(
                      "px-3 py-3 sm:px-5 sm:py-4",
                      // An expired event already fades its whole panel.
                      day.isOff ? "opacity-50" : day.isPast && !event.isExpired ? "opacity-60" : undefined,
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{formatDate(day.date, locale)}</span>
                        {day.isOff ? <Badge tone="neutral">{copy.isOff}</Badge> : null}
                      </div>
                      {canManageEvents ? (
                        <div className="flex items-center gap-2">
                          {/* Reproduce this day's shift schema onto other days —
                              a copy, so later edits to either side stay separate. */}
                          {!day.isOff && day.shifts.length > 0 ? (
                            <DuplicateDayModal
                              sourceDayId={day.id}
                              sourceDate={day.date}
                              sourceShiftCount={day.shifts.length}
                              days={event.days.map((d) => ({
                                id: d.id,
                                date: d.date,
                                isOff: d.isOff,
                                shiftCount: d.shifts.length,
                              }))}
                              locale={locale}
                              copy={{
                                duplicateDay: copy.duplicateDay,
                                duplicateDayTitle: copy.duplicateDayTitle,
                                duplicateDayDescription: copy.duplicateDayDescription,
                                duplicateDayEmpty: copy.duplicateDayEmpty,
                                duplicateDayHasShifts: copy.duplicateDayHasShifts,
                                cancel: shellCopy.cancel,
                              }}
                            />
                          ) : null}
                          <form action={toggleDayOffFormAction}>
                            <input type="hidden" name="id" value={day.id} />
                            <Button type="submit" variant="ghost" size="sm" disabled={isTogglingDayOff}>
                              {day.isOff ? copy.toggleOn : copy.toggleOff}
                            </Button>
                          </form>
                        </div>
                      ) : null}
                    </div>

                    {/* Shifts */}
                    {!day.isOff ? (
                      <div className="mt-3 space-y-2">
                        {day.shifts.length === 0 ? (
                          <p className="text-xs text-[var(--muted)]">{copy.noShifts}</p>
                        ) : (
                          day.shifts.map((shift, _i, dayShifts) => {
                            const signed = shift.assignments.find((a) => a.userId === accessId);
                            const unavailable = shift.unavailabilities.some((u) => u.userId === accessId);
                            const spotsFilled = shift.assignments.length;
                            const isFull = spotsFilled >= shift.capacity;
                            const isLocked = isTimelessShiftLocked(
                              shift,
                              dayShifts.map((s) => ({ noTime: s.noTime, capacity: s.capacity, assignedCount: s.assignments.length })),
                            );

                            const isEditingShift = editingShiftId === shift.id;

                            return (
                              <div
                                key={shift.id}
                                className={cn(
                                  nestedSurfaceClasses,
                                  "overflow-hidden",
                                  isEditingShift ? "bg-[var(--panel-strong)]" : undefined,
                                )}
                              >
                                {isEditingShift ? (
                                  <div className="px-2.5 py-2.5 sm:px-4 sm:py-2.5">
                                    <EditShiftForm
                                      shift={{
                                        id: shift.id,
                                        startTime: shift.startTime,
                                        endTime: shift.endTime,
                                        noTime: shift.noTime,
                                        role: shift.role,
                                        capacity: shift.capacity,
                                        assignedCount: spotsFilled,
                                      }}
                                      otherShifts={day.shifts
                                        .filter((other) => other.id !== shift.id)
                                        .map((other) => ({ startTime: other.startTime, endTime: other.endTime, noTime: other.noTime }))}
                                      onDone={() => setEditingShiftId(null)}
                                      copy={{
                                        role: copy.role,
                                        noTime: copy.noTime,
                                        shiftOverlapWarning: copy.shiftOverlapWarning,
                                        save: shellCopy.save,
                                        cancel: shellCopy.cancel,
                                      }}
                                    />
                                  </div>
                                ) : (
                                  /* One dense line on every breakpoint: info on the left, the
                                     staff member's answer on the right (square icon buttons
                                     below lg). Admin tools wrap to their own line on a phone. */
                                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-2.5 py-2 sm:px-4 sm:py-2.5">
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <p className="text-sm font-semibold text-[var(--ink)]">{shift.role || copy.genericShiftLabel}</p>
                                      {/* The one number anyone scans this list for — or, for a
                                          timeless shift, the fact that there isn't one. */}
                                      <p className="text-xs font-semibold text-[var(--muted)]">
                                        {shift.noTime || !shift.startTime || !shift.endTime
                                          ? copy.noTime
                                          : `${formatTime(shift.startTime)}–${formatTime(shift.endTime)}`}
                                      </p>
                                      <p className="text-xs text-[var(--muted)]">
                                        {spotsFilled}/{shift.capacity}{" "}
                                        {isFull ? (
                                          <span className="font-semibold text-[var(--bad)]">{copy.full}</span>
                                        ) : isLocked ? (
                                          <span className="font-semibold">{copy.reinforcementLocked}</span>
                                        ) : null}
                                      </p>
                                      {/* Assigned staff names */}
                                      {shift.assignments.length > 0 ? (
                                        <p className="text-xs text-[var(--muted)]">
                                          {shift.assignments.map((a) => a.user.name).join(", ")}
                                        </p>
                                      ) : null}
                                    </div>

                                    <div className="flex shrink-0 items-center gap-2">
                                      {isReadOnly || event.isExpired ? null : signed ? (
                                        <form action={withdrawFormAction}>
                                          <input type="hidden" name="shiftId" value={shift.id} />
                                          <Button type="submit" variant="destructive" size="sm" disabled={isWithdrawing}>
                                            {copy.withdraw}
                                          </Button>
                                        </form>
                                      ) : canDecline && unavailable ? (
                                        <form action={clearUnavailableFormAction}>
                                          <input type="hidden" name="shiftId" value={shift.id} />
                                          <Button type="submit" variant="secondary" size="sm" disabled={isClearingUnavailable}>
                                            {copy.availableAgain}
                                          </Button>
                                        </form>
                                      ) : (
                                        <>
                                          {!isFull && !isLocked ? (
                                            <form action={signUpFormAction}>
                                              <input type="hidden" name="shiftId" value={shift.id} />
                                              <Button type="submit" variant="confirm" size="sm" icon={<Check />} compactOnMobile disabled={isSigningUp}>
                                                {copy.signUp}
                                              </Button>
                                            </form>
                                          ) : null}
                                          {canDecline ? (
                                            <form action={markUnavailableFormAction}>
                                              <input type="hidden" name="shiftId" value={shift.id} />
                                              <Button type="submit" variant="destructive" size="sm" icon={<Ban />} compactOnMobile disabled={isMarkingUnavailable}>
                                                {copy.unavailable}
                                              </Button>
                                            </form>
                                          ) : null}
                                        </>
                                      )}
                                    </div>

                                    <div className="flex w-full flex-col gap-2 empty:hidden sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                                      {/* Admin: assign someone else */}
                                      {canManageEvents && !isFull ? (
                                        <form action={adminAssignFormAction} className="flex items-center gap-2">
                                          <input type="hidden" name="shiftId" value={shift.id} />
                                          <div className="min-w-0 grow sm:w-40 sm:grow-0">
                                            <Select name="userId" defaultValue="" size="sm">
                                              <option value="" disabled>{copy.assignStaff}</option>
                                              {allUsers
                                                .filter((u) => !shift.assignments.some((a) => a.userId === u.id))
                                                .map((u) => (
                                                  <option key={u.id} value={u.id}>
                                                    {shift.unavailabilities.some((un) => un.userId === u.id)
                                                      ? `${u.name} — ${copy.unavailable}`
                                                      : u.name}
                                                  </option>
                                                ))}
                                            </Select>
                                          </div>
                                          <IconButton type="submit" tone="accent" label={copy.assignStaff} disabled={isAdminAssigning}>
                                            <Plus />
                                          </IconButton>
                                        </form>
                                      ) : null}

                                      {/* Admin: edit the shift in place, then delete it */}
                                      {canManageEvents ? (
                                        <div className="flex items-center gap-2 self-end sm:self-auto">
                                          <IconButton
                                            tone="accent"
                                            label={copy.editShift}
                                            onClick={() => setEditingShiftId(shift.id)}
                                          >
                                            <Pencil />
                                          </IconButton>
                                          <form id={`delete-shift-${shift.id}`} action={deleteShiftFormAction}>
                                            <input type="hidden" name="id" value={shift.id} />
                                          </form>
                                          <ConfirmDelete
                                            form={`delete-shift-${shift.id}`}
                                            label={copy.deleteShift}
                                            subject={shift.role || copy.genericShiftLabel}
                                            message={cannotBeUndone}
                                            cancelLabel={shellCopy.cancel}
                                            disabled={isDeletingShift}
                                          />
                                        </div>
                                      ) : null}
                                    </div>
                                  </div>
                                )}

                                {/* Admin: remove individual staff members */}
                                {canManageEvents && shift.assignments.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)] px-2.5 py-2 sm:px-4">
                                    {shift.assignments.map((a) => (
                                      <form key={a.id} action={withdrawFormAction} className="inline-flex">
                                        <input type="hidden" name="shiftId" value={shift.id} />
                                        <input type="hidden" name="userId" value={a.userId} />
                                        <Chip action={<ChipRemoveButton label={copy.withdraw} disabled={isWithdrawing} />}>
                                          {a.user.name}
                                        </Chip>
                                      </form>
                                    ))}
                                  </div>
                                ) : null}

                                {/* Admin: who declined — read-only, no retracting someone's answer */}
                                {isAdmin && shift.unavailabilities.length > 0 ? (
                                  <div className="border-t border-[var(--line)]">
                                    <button
                                      type="button"
                                      aria-expanded={!unavailableCollapsed}
                                      onClick={() => setUnavailableCollapsed((current) => !current)}
                                      className="flex w-full items-center gap-1.5 px-2.5 py-3.5 text-left sm:px-4 lg:py-2"
                                    >
                                      <ChevronDown
                                        className={cn(
                                          "h-4 w-4 shrink-0 text-[var(--muted)] transition",
                                          unavailableCollapsed ? "-rotate-90" : null,
                                        )}
                                      />
                                      <span className={microLabelClasses}>
                                        {copy.unavailableStaff} ({shift.unavailabilities.length})
                                      </span>
                                    </button>
                                    {unavailableCollapsed ? null : (
                                      <div className="flex flex-wrap items-center gap-1.5 px-2.5 pb-2 sm:px-4">
                                        {shift.unavailabilities.map((u) => (
                                          <Chip key={u.id}>{u.user.name}</Chip>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ) : null}
                              </div>
                            );
                          })
                        )}

                        {/* Admin: add shift to this day */}
                        {canManageEvents ? (
                          <AddShiftForm
                            eventDayId={day.id}
                            existingShifts={day.shifts.map((shift) => ({
                              startTime: shift.startTime,
                              endTime: shift.endTime,
                              noTime: shift.noTime,
                            }))}
                            copy={{
                              role: copy.role,
                              noTime: copy.noTime,
                              addShift: copy.addShift,
                              shiftOverlapWarning: copy.shiftOverlapWarning,
                            }}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        );
      })}
    </div>
  );
}
