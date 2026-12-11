"use client";

import { useActionState, useState } from "react";
import { TaskType, type UserRole } from "@prisma/client";
import { Check, Circle, Pencil, Trash2 } from "lucide-react";

import { useEditionReadOnly } from "@/components/edition-read-only";
import { FormError } from "@/components/form-error";
import { useCloseOnSuccess } from "@/components/use-close-on-success";
import { Button, Card, ConfirmDelete, Field, IconButton, Input, Modal, SectionTitle, Select, Textarea, cn, microLabelClasses, nestedSurfaceClasses } from "@/components/ui";
import { getDictionary } from "@/lib/i18n";
import { initialActionState } from "@/lib/server-action-helpers";
import { decimalToNumber, formatCurrency } from "@/lib/utils";
import { APP_TIME_ZONE } from "@/lib/zurich-time";

type Copy = ReturnType<typeof getDictionary>;

import {
  deleteTodoAction,
  deleteTodoTaskAction,
  resolveTaskAction,
  setTodoTaskStatusAction,
  updateTodoAction,
} from "./actions";
import { CreateTodoTaskModal, EditTaskModal } from "./task-modals";

function TaskTypeLabel({
  type,
  copy,
}: {
  type: TaskType;
  copy: {
    generalTask: string;
    reviewExpenseReport: string;
    recordJournal: string;
    staffShift: string;
    departmentAccessRequest: string;
  };
}) {
  const labels: Record<TaskType, string> = {
    GENERAL: copy.generalTask,
    REVIEW_EXPENSE_REPORT: copy.reviewExpenseReport,
    RECORD_JOURNAL: copy.recordJournal,
    STAFF_SHIFT: copy.staffShift,
    DEPARTMENT_ACCESS_REQUEST: copy.departmentAccessRequest,
  };

  return <span className={microLabelClasses}>{labels[type]}</span>;
}

interface TasksPageClientProps {
  todos: TodoItem[];
  ungroupedTasks: StandaloneTask[];
  access: UserAccess;
  copy: Copy;
  locale: string;
  users: UserSummary[];
}

interface UserSummary {
  id: string;
  name: string;
}

interface UserAccess {
  id: string;
  role: UserRole;
}

interface ExpenseReportSummary {
  id: string;
  description: string;
  amount: { toString(): string } | number | null;
}

interface EventSummary {
  name: string;
}

interface EventDaySummary {
  date: Date | string;
  event: EventSummary | null;
}

interface ShiftSummary {
  role: string | null;
  startTime: string | null;
  endTime: string | null;
  eventDay: EventDaySummary | null;
}

interface StaffAssignmentSummary {
  shift: ShiftSummary | null;
}

interface TodoTaskItem {
  id: string;
  title: string;
  description: string | null;
  status: "PENDING" | "DONE";
  dueDate: Date | string | null;
  assignedToUser: UserSummary | null;
}

interface TodoItem {
  id: string;
  title: string;
  description: string | null;
  createdById: string;
  assignedToUserId: string | null;
  assignedToUser: UserSummary | null;
  tasks: TodoTaskItem[];
}

interface StandaloneTask {
  id: string;
  title: string;
  description: string | null;
  type: TaskType;
  status: "PENDING" | "DONE";
  dueDate: Date | string | null;
  createdById: string | null;
  assignedToUserId: string | null;
  assignedToUser: UserSummary | null;
  expenseReport: ExpenseReportSummary | null;
  staffAssignment: StaffAssignmentSummary | null;
}

export function TasksPageClient({
  todos,
  ungroupedTasks,
  access,
  copy,
  locale,
  users,
}: TasksPageClientProps) {
  const isReadOnly = useEditionReadOnly();
  const [resolveState, resolveFormAction, isResolving] = useActionState(resolveTaskAction, initialActionState);
  const [statusState, statusFormAction, isTogglingStatus] = useActionState(
    setTodoTaskStatusAction,
    initialActionState
  );
  const [deleteTaskState, deleteTaskFormAction, isDeletingTask] = useActionState(
    deleteTodoTaskAction,
    initialActionState
  );

  if (todos.length === 0 && ungroupedTasks.length === 0) {
    return <Card dashed>{copy.tasks.noPendingTasks}</Card>;
  }

  return (
    <div className="space-y-3">
      {todos.map((todo) => (
        <TodoCard
          key={todo.id}
          todo={todo}
          users={users}
          isAdmin={access.role === "ADMIN"}
          access={access}
          copy={copy}
          locale={locale}
        />
      ))}

      {ungroupedTasks.length > 0 ? (
        <Card as="div" className="space-y-2">
          <SectionTitle as="h3">{copy.tasks.standaloneTasks}</SectionTitle>
          <FormError message={statusState.error} />
          <FormError message={deleteTaskState.error} />
          <FormError message={resolveState.error} />
          {ungroupedTasks.map((task) => {
            const expenseReport = task.expenseReport;
            const shift = task.staffAssignment?.shift;
            const eventDay = shift?.eventDay;
            const event = eventDay?.event;
            const isGeneral = task.type === "GENERAL";
            const canManageTask = task.createdById === access.id && !isReadOnly;

            return (
              <div key={task.id} className={cn(nestedSurfaceClasses, "p-2 sm:p-3")}>
                <TaskTypeLabel type={task.type} copy={copy.tasks} />

                {isGeneral ? (
                  <>
                    <div className="mt-2 flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-medium break-words">{task.title}</p>
                        {task.description ? (
                          <p className="text-sm text-[var(--muted)] whitespace-pre-wrap break-words">{task.description}</p>
                        ) : null}
                        {task.dueDate ? (
                          <p className="text-xs text-[var(--muted)]">
                            {new Date(task.dueDate).toLocaleString(locale === "fr" ? "fr-CH" : "en-CH", {
                              timeZone: APP_TIME_ZONE,
                            })}
                          </p>
                        ) : null}
                      </div>
                      {canManageTask ? (
                        <EditTaskModal
                          task={task}
                          copy={copy.tasks}
                          cancelLabel={copy.shell.cancel}
                          users={users}
                          isAdmin={access.role === "ADMIN"}
                        />
                      ) : null}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                      <span>
                        {copy.tasks.statusLabel}: {task.status === "DONE" ? copy.tasks.done : copy.tasks.pending}
                      </span>
                      <span>•</span>
                      <span>
                        {copy.tasks.assignedTo}: {task.assignedToUser?.name ?? copy.tasks.unassigned}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-2">
                      {isReadOnly ? null : (
                      <form action={statusFormAction}>
                        <input type="hidden" name="todoTaskId" value={task.id} />
                        <input
                          type="hidden"
                          name="status"
                          value={task.status === "DONE" ? "PENDING" : "DONE"}
                        />
                        <Button type="submit" variant="primary" size="sm" disabled={isTogglingStatus}>
                          {task.status === "DONE" ? copy.tasks.markPending : copy.tasks.markDone}
                        </Button>
                      </form>
                      )}
                      {canManageTask ? (
                        <>
                          <form id={`delete-task-card-${task.id}`} action={deleteTaskFormAction}>
                            <input type="hidden" name="todoTaskId" value={task.id} />
                          </form>
                          <ConfirmDelete
                            form={`delete-task-card-${task.id}`}
                            trigger="button"
                            size="sm"
                            label={copy.tasks.deleteTask}
                            subject={task.title}
                            message={copy.common.cannotBeUndone}
                            cancelLabel={copy.shell.cancel}
                            disabled={isDeletingTask}
                          />
                        </>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mt-2 font-medium">
                      {task.type === "STAFF_SHIFT" && shift ? `${copy.tasks.shiftPrefix}: ${shift.role || copy.tasks.staffShift}` : task.title}
                    </p>
                    {expenseReport ? (
                      <p className="text-xs text-[var(--muted)]">
                        {copy.tasks.linkedTo}:{" "}
                        <a href="/expense-reports" className="underline hover:text-[var(--ink)]">
                          {expenseReport.description} — {formatCurrency(decimalToNumber(expenseReport.amount))}
                        </a>
                      </p>
                    ) : null}
                    {task.type === "DEPARTMENT_ACCESS_REQUEST" && access.role === "ADMIN" ? (
                      <a
                        href="/users"
                        className="inline-block text-xs font-semibold text-[var(--accent)] hover:underline"
                      >
                        → {copy.tasks.reviewDepartments}
                      </a>
                    ) : null}
                    {task.type === "RECORD_JOURNAL" && expenseReport ? (
                      <a
                        href={`/journal?fromExpenseReport=${expenseReport.id}`}
                        className="inline-block text-xs font-semibold text-[var(--accent)] hover:underline"
                      >
                        → {copy.tasks.recordJournal}
                      </a>
                    ) : null}
                    {shift && event && eventDay ? (
                      <p className="text-xs text-[var(--muted)]">
                        {event.name} —{" "}
                        {new Date(eventDay.date).toLocaleDateString(
                          locale === "fr" ? "fr-CH" : "en-CH"
                        )}
                        {shift.startTime && shift.endTime ? ` ${shift.startTime}–${shift.endTime}` : ""}
                      </p>
                    ) : null}
                    {task.dueDate ? (
                      <p className="text-xs text-[var(--muted)]">
                        {new Date(task.dueDate).toLocaleString(locale === "fr" ? "fr-CH" : "en-CH", {
                              timeZone: APP_TIME_ZONE,
                            })}
                      </p>
                    ) : null}

                    {isReadOnly ? null : (
                      <form action={resolveFormAction} className="mt-2">
                        <input type="hidden" name="taskId" value={task.id} />
                        <Button type="submit" variant="primary" size="sm" disabled={isResolving}>
                          {copy.tasks.markDone}
                        </Button>
                      </form>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </Card>
      ) : null}
    </div>
  );
}

interface TodoCardProps {
  todo: TodoItem;
  users: UserSummary[];
  isAdmin: boolean;
  access: UserAccess;
  copy: Copy;
  locale: string;
}

function TodoCard({ todo, users, isAdmin, access, copy, locale }: TodoCardProps) {
  const isReadOnly = useEditionReadOnly();
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const canManageTodoTasks = todo.createdById === access.id && !isReadOnly;

  const isEditing = editingTodoId === todo.id;

  const [updateTodoState, updateTodoFormAction, isSavingTodo] = useActionState(updateTodoAction, initialActionState);
  const markUpdateSubmitted = useCloseOnSuccess(updateTodoState, isSavingTodo, () => setEditingTodoId(null));
  const [deleteTodoState, deleteTodoFormAction, isDeletingTodo] = useActionState(deleteTodoAction, initialActionState);
  const markDeleteSubmitted = useCloseOnSuccess(deleteTodoState, isDeletingTodo, () => setIsDeleting(false));
  const [statusState, statusFormAction, isTogglingStatus] = useActionState(
    setTodoTaskStatusAction,
    initialActionState
  );
  const [deleteTaskState, deleteTaskFormAction, isDeletingTask] = useActionState(
    deleteTodoTaskAction,
    initialActionState
  );

  return (
    <Card as="article" className="space-y-2 sm:space-y-3">
      {isEditing ? (
        <form action={updateTodoFormAction} onSubmit={markUpdateSubmitted} className="grid gap-3 sm:grid-cols-2">
          <FormError message={updateTodoState.error} className="sm:col-span-2" />
          <input type="hidden" name="todoId" value={todo.id} />
          <Field required label={copy.tasks.todoTitle} className="sm:col-span-2">
            <Input type="text" name="title" required defaultValue={todo.title} />
          </Field>
          <Field label={copy.tasks.todoDescription} className="sm:col-span-2">
            <Textarea name="description" rows={2} defaultValue={todo.description ?? ""} />
          </Field>
          {isAdmin ? (
            <Field label={copy.tasks.assignTodoTo} className="sm:col-span-2">
              <Select name="assignedToUserId" defaultValue={todo.assignedToUserId ?? ""}>
                <option value="">{copy.tasks.unassigned}</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="sm:col-span-2 flex gap-2">
            <Button type="submit" variant="primary" disabled={isSavingTodo}>
              {copy.tasks.saveTodo}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setEditingTodoId(null)}>
              {copy.shell.cancel}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold break-words">{todo.title}</h3>
            {todo.description ? (
              <p className="mt-1 text-sm text-[var(--muted)] whitespace-pre-wrap break-words">
                {todo.description}
              </p>
            ) : null}
            <p className="mt-2 text-xs text-[var(--muted)]">
              {copy.tasks.assignedTo}: {todo.assignedToUser?.name ?? copy.tasks.unassigned}
            </p>
          </div>
          <div className="flex shrink-0 gap-1">
            {isAdmin && todo.createdById === access.id && !isReadOnly ? (
              <>
                <IconButton type="button" tone="accent" label={copy.tasks.editTodo} onClick={() => setEditingTodoId(todo.id)}>
                  <Pencil />
                </IconButton>
                <IconButton type="button" tone="delete" label={copy.tasks.deleteTodo} onClick={() => setIsDeleting(true)}>
                  <Trash2 />
                </IconButton>
              </>
            ) : null}
          </div>
        </div>
      )}

      <Modal
        open={isDeleting}
        onClose={() => setIsDeleting(false)}
        title={copy.tasks.deleteTodo}
        size="sm"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setIsDeleting(false)}>
              {copy.shell.cancel}
            </Button>
            <Button type="submit" form={`delete-todo-${todo.id}`} variant="destructive" disabled={isDeletingTodo}>
              {copy.tasks.deleteTodo}
            </Button>
          </>
        }
      >
        <form
          id={`delete-todo-${todo.id}`}
          action={deleteTodoFormAction}
          onSubmit={markDeleteSubmitted}
          className="space-y-4"
        >
          <FormError message={deleteTodoState.error} />
          <input type="hidden" name="todoId" value={todo.id} />
          <Field required label={copy.tasks.typeDeleteToConfirm}>
            <Input type="text" name="confirmDelete" tone="danger" required placeholder="delete" autoFocus />
          </Field>
        </form>
      </Modal>

      <div className={cn(nestedSurfaceClasses, "space-y-2 p-2 sm:p-3")}>
        <div className="flex items-center justify-between gap-2">
          <SectionTitle>{copy.tasks.todoTasks}</SectionTitle>
          {canManageTodoTasks ? (
            <CreateTodoTaskModal
              todoId={todo.id}
              copy={copy.tasks}
              cancelLabel={copy.shell.cancel}
              users={users}
              isAdmin={isAdmin}
            />
          ) : null}
        </div>

        <FormError message={statusState.error} />
        <FormError message={deleteTaskState.error} />

        {todo.tasks.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{copy.tasks.noTodoTasks}</p>
        ) : (
          <ul className="space-y-2">
            {todo.tasks.map((task) => (
              <li
                key={task.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-2 sm:gap-3 sm:p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{task.title}</p>
                  {task.description ? (
                    <p className="mt-0.5 text-xs text-[var(--muted)] line-clamp-2">{task.description}</p>
                  ) : null}
                  <div className="mt-1 flex flex-wrap gap-2 text-xs text-[var(--muted)]">
                    <span>{task.status === "DONE" ? copy.tasks.done : copy.tasks.pending}</span>
                    {task.assignedToUser?.name && (
                      <>
                        <span>•</span>
                        <span>{task.assignedToUser.name}</span>
                      </>
                    )}
                    {task.dueDate && (
                      <>
                        <span>•</span>
                        <span>
                          {new Date(task.dueDate).toLocaleDateString(
                            locale === "fr" ? "fr-CH" : "en-CH",
                            { timeZone: APP_TIME_ZONE }
                          )}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  {isReadOnly ? null : (
                  <form action={statusFormAction} className="inline">
                    <input type="hidden" name="todoTaskId" value={task.id} />
                    <input
                      type="hidden"
                      name="status"
                      value={task.status === "DONE" ? "PENDING" : "DONE"}
                    />
                    <IconButton
                      type="submit"
                      tone="neutral"
                      label={task.status === "DONE" ? copy.tasks.markPending : copy.tasks.markDone}
                      disabled={isTogglingStatus}
                    >
                      {task.status === "DONE" ? <Check /> : <Circle />}
                    </IconButton>
                  </form>
                  )}
                  {canManageTodoTasks ? (
                    <>
                      <EditTaskModal
                        task={task}
                        copy={copy.tasks}
                        cancelLabel={copy.shell.cancel}
                        users={users}
                        isAdmin={isAdmin}
                      />
                      <form id={`delete-task-${task.id}`} action={deleteTaskFormAction}>
                        <input type="hidden" name="todoTaskId" value={task.id} />
                      </form>
                      <ConfirmDelete
                        form={`delete-task-${task.id}`}
                        label={copy.tasks.deleteTask}
                        subject={task.title}
                        message={copy.common.cannotBeUndone}
                        cancelLabel={copy.shell.cancel}
                        disabled={isDeletingTask}
                      />
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
