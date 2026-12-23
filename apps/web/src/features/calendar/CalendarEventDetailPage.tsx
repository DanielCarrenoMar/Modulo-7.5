import {
  formatCalendarDueDate,
  formatUtcMinus4DateInput,
  formatUtcMinus4TimeInput,
  isCustomEventUid,
  normalizeDateOnlyToUtcMinus4,
  prependCalendarDaysRemaining,
  resolveScheduleTimeForCourseDate,
  type CalendarDeadlineEvent,
  type CanvasCourse,
  type CustomCalendarEvent,
  type ScheduleBlock,
} from "@modulo7/shared";
import { Trash } from "@phosphor-icons/react";
import { useState, type FormEvent } from "react";
import { useScheduleData } from "../schedule/scheduleService.ts";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { getSafeBackToPath } from "../../app/layout/AppShell.tsx";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Button, getButtonClassName } from "../../component/Button.tsx";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { useCalendarUndo } from "./CalendarUndoContext.tsx";
import {
  resolveCalendarAction,
  type CalendarIntegrationAction,
} from "../../lib/domain/calendarIntegrationStrategy.ts";
import { useCalendarEvents, type EditedCalendarEventFields } from "./useCalendarEvents.ts";

const INPUT_CLASS =
  "mt-1 w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-2 text-sm text-[var(--text-primary)]";

const DELETE_BUTTON_CLASS =
  "inline-flex min-h-9 shrink-0 items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] p-2 text-[var(--text-secondary)] transition hover:text-red-600";

interface CourseOption {
  id: number;
  name: string;
}

type CalendarEventDetailFormProps =
  | {
      mode: "edit";
      event: CalendarDeadlineEvent;
      calendarAction: CalendarIntegrationAction;
      onDelete: () => void;
      onSave: (fields: EditedCalendarEventFields) => Promise<void>;
    }
  | {
      mode: "create";
      favoriteCourses: readonly CourseOption[];
      scheduleBlocks?: readonly ScheduleBlock[];
      onCreate: (newEvent: Omit<CustomCalendarEvent, "id">) => Promise<void>;
    };

function CalendarEventDetailForm(props: CalendarEventDetailFormProps) {
  const isCreateMode = props.mode === "create";
  const event = props.mode === "edit" ? props.event : undefined;
  const initialDateInput = event ? formatUtcMinus4DateInput(event.dueAt) : "";
  const initialTimeInput = event ? formatUtcMinus4TimeInput(event.dueAt) : "";
  const [title, setTitle] = useState(event?.title ?? "");
  const [weightInput, setWeightInput] = useState(
    typeof event?.weightPercent === "number" ? String(event.weightPercent) : "",
  );
  const [description, setDescription] = useState(event?.description ?? "");
  const [dateInput, setDateInput] = useState(initialDateInput);
  const [timeInput, setTimeInput] = useState(initialTimeInput);
  const [timeManuallyEdited, setTimeManuallyEdited] = useState(false);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function applyScheduleDefaultTime(courseIdValue: string, nextDateValue: string) {
    if (props.mode !== "create" || timeManuallyEdited) {
      return;
    }
    const blocks = props.scheduleBlocks ?? [];
    if (blocks.length === 0 || !courseIdValue || !nextDateValue) {
      setTimeInput("");
      return;
    }
    const parsedId = Number(courseIdValue);
    const course = props.favoriteCourses.find((item) => item.id === parsedId);
    if (!course) {
      setTimeInput("");
      return;
    }
    const fullCourse: CanvasCourse = {
      id: course.id,
      name: course.name,
      course_code:
        "course_code" in course && typeof course.course_code === "string"
          ? course.course_code
          : "",
    };
    const { exactDayStartTime } = resolveScheduleTimeForCourseDate(
      fullCourse,
      nextDateValue,
      blocks,
    );
    setTimeInput(exactDayStartTime ?? "");
  }

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("El nombre del evento es obligatorio.");
      return;
    }

    const trimmedDate = dateInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      setError("Selecciona una fecha válida.");
      return;
    }

    const trimmedTime = timeInput.trim();
    if (trimmedTime.length > 0 && !/^\d{2}:\d{2}$/.test(trimmedTime)) {
      setError("Selecciona una hora válida.");
      return;
    }

    const dateValue =
      trimmedTime.length > 0 ? `${trimmedDate}T${trimmedTime}:00-04:00` : trimmedDate;

    const trimmedWeight = weightInput.trim();
    let parsedWeight: number | null = null;
    if (trimmedWeight.length > 0) {
      const numericWeight = Number(trimmedWeight);
      if (!Number.isFinite(numericWeight) || numericWeight < 0 || numericWeight > 100) {
        setError("La ponderación debe ser un número entre 0 y 100.");
        return;
      }
      parsedWeight = numericWeight;
    }

    const trimmedDescription = description.trim();

    setError(null);
    setIsSaving(true);
    try {
      if (props.mode === "create") {
        const parsedCourseId = selectedCourseId ? Number(selectedCourseId) : undefined;
        const matchedCourse =
          typeof parsedCourseId === "number"
            ? props.favoriteCourses.find((course) => course.id === parsedCourseId)
            : undefined;
        await props.onCreate({
          title: trimmedTitle,
          date: dateValue,
          weightPercent: parsedWeight,
          ...(trimmedDescription.length > 0 ? { description: trimmedDescription } : {}),
          ...(matchedCourse ? { courseId: matchedCourse.id, courseName: matchedCourse.name } : {}),
        });
        return;
      }

      const nextDueAt =
        trimmedDate === initialDateInput && trimmedTime === initialTimeInput
          ? props.event.dueAt
          : trimmedTime.length > 0
            ? dateValue
            : normalizeDateOnlyToUtcMinus4(trimmedDate);
      await props.onSave({
        title: trimmedTitle,
        weightPercent: parsedWeight,
        description: trimmedDescription.length > 0 ? trimmedDescription : null,
        dueAt: nextDueAt,
        dateInput: dateValue,
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form
      onSubmit={(submitEvent) => void handleSubmit(submitEvent)}
      noValidate
      className="space-y-4"
    >
      <div
        className={isCreateMode ? "flex items-center justify-end gap-2" : "flex items-center gap-2"}
      >
        {props.mode === "edit" ? (
          <>
            <button
              type="button"
              aria-label={`Eliminar ${props.event.title}`}
              title="Eliminar"
              onClick={props.onDelete}
              className={DELETE_BUTTON_CLASS}
            >
              <Trash weight="bold" aria-hidden="true" className="h-4 w-4" />
            </button>

            {props.calendarAction.kind === "link" ? (
              <a
                href={props.calendarAction.href}
                target={props.calendarAction.openInNewTab ? "_blank" : undefined}
                rel={props.calendarAction.openInNewTab ? "noopener noreferrer" : undefined}
                className={getButtonClassName("secondary", "flex-1")}
              >
                <span className="inline-flex items-center leading-none">Agregar al calendario</span>
              </a>
            ) : (
              (() => {
                const action = props.calendarAction;
                return (
                  <Button
                    variant="secondary"
                    className="flex-1"
                    onClick={() => {
                      void action.execute();
                    }}
                  >
                    Agregar al calendario
                  </Button>
                );
              })()
            )}
          </>
        ) : null}

        <Button type="submit" variant="primary" disabled={isSaving} className="shrink-0">
          {isSaving
            ? isCreateMode
              ? "Creando..."
              : "Guardando..."
            : isCreateMode
              ? "Crear"
              : "Guardar"}
        </Button>
      </div>

      <Card className="space-y-3">
        {props.mode === "edit" ? (
          <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            {props.event.color ? (
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: props.event.color }}
              />
            ) : null}
            <span>{props.event.courseName}</span>
          </p>
        ) : (
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Materia asociada (opcional)
            <select
              value={selectedCourseId}
              onChange={(changeEvent) => {
                const nextCourseId = changeEvent.target.value;
                setSelectedCourseId(nextCourseId);
                applyScheduleDefaultTime(nextCourseId, dateInput);
              }}
              className={INPUT_CLASS}
            >
              <option value="">Sin materia asociada</option>
              {props.favoriteCourses.map((course) => (
                <option key={course.id} value={String(course.id)}>
                  {course.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Nombre
          <input
            type="text"
            value={title}
            onChange={(changeEvent) => {
              setTitle(changeEvent.target.value);
            }}
            className={INPUT_CLASS}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Fecha
            <input
              type="date"
              value={dateInput}
              onChange={(changeEvent) => {
                const nextDate = changeEvent.target.value;
                setDateInput(nextDate);
                applyScheduleDefaultTime(selectedCourseId, nextDate);
              }}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Hora (opcional)
            <input
              type="time"
              value={timeInput}
              onChange={(changeEvent) => {
                setTimeManuallyEdited(true);
                setTimeInput(changeEvent.target.value);
              }}
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Ponderación (%)
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            placeholder="Ej. 20"
            value={weightInput}
            onChange={(changeEvent) => {
              setWeightInput(changeEvent.target.value);
            }}
            className={INPUT_CLASS}
          />
        </label>

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Descripción
          <textarea
            rows={6}
            value={description}
            onChange={(changeEvent) => {
              setDescription(changeEvent.target.value);
            }}
            placeholder="Agrega notas o detalles de la evaluación..."
            className={INPUT_CLASS}
          />
        </label>

        {error ? (
          <p role="alert" className="text-xs font-medium text-red-600">
            {error}
          </p>
        ) : null}
      </Card>
    </form>
  );
}

export function CalendarEventDetailPage({ mode = "edit" }: { mode?: "create" | "edit" }) {
  const isCreateMode = mode === "create";
  const { eventUid = "" } = useParams<{ eventUid: string }>();
  const decodedUid = decodeURIComponent(eventUid);
  const location = useLocation();
  const navigate = useNavigate();
  const backTo = getSafeBackToPath(location.state) ?? "/calendar";
  const { events, nowMs, strategy, favoriteCourses, isLoading, saveEventEdit, createCustomEvent } =
    useCalendarEvents();
  const scheduleQuery = useScheduleData();
  const scheduleBlocks = scheduleQuery.data?.blocks ?? [];
  const { pendingDeletionUids, requestDeleteEvent } = useCalendarUndo();

  const event = isCreateMode
    ? undefined
    : events.find(
        (candidate) => candidate.uid === decodedUid && !pendingDeletionUids.has(candidate.uid),
      );

  const pageTitle = isCreateMode ? "Nuevo evento" : (event?.title ?? "Evento");

  function renderContent() {
    if (isCreateMode) {
      return (
        <section>
          <CalendarEventDetailForm
            key="new"
            mode="create"
            favoriteCourses={favoriteCourses}
            scheduleBlocks={scheduleBlocks}
            onCreate={async (newEvent) => {
              await createCustomEvent(newEvent);
              void navigate(backTo, { replace: true });
            }}
          />
        </section>
      );
    }

    if (isLoading) {
      return <LoadingState label="Cargando evento..." />;
    }

    if (!event) {
      return (
        <div className="space-y-4">
          <EmptyState
            title="Evento no encontrado"
            description="Este evento ya no está disponible o fue eliminado."
          />
          <div className="flex justify-center">
            <Link
              to={backTo}
              className="inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)]"
            >
              Volver al calendario
            </Link>
          </div>
        </div>
      );
    }

    const calendarAction = resolveCalendarAction(event, strategy);
    const isCustomEvent = isCustomEventUid(event.uid);

    if (!isCustomEvent) {
      const courseLabel = event.courseName.trim() || "Canvas";
      return (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Eliminar ${event.title}`}
              title="Eliminar"
              onClick={() => {
                requestDeleteEvent(event);
                void navigate(backTo, { replace: true });
              }}
            className={DELETE_BUTTON_CLASS}
          >
            <Trash weight="bold" aria-hidden="true" className="h-4 w-4" />
          </button>

          {calendarAction.kind === "link" ? (
            <a
              href={calendarAction.href}
              target={calendarAction.openInNewTab ? "_blank" : undefined}
              rel={calendarAction.openInNewTab ? "noopener noreferrer" : undefined}
              className={getButtonClassName("secondary", "flex-1")}
            >
              <span className="inline-flex items-center leading-none">Agregar al calendario</span>
            </a>
          ) : (
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                void calendarAction.execute();
              }}
            >
              Agregar al calendario
            </Button>
          )}
        </div>

        <Card className="space-y-3">
          <div className="rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <p className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              {event.color ? (
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: event.color }}
                />
              ) : null}
              <span>Este evento fue creado por {courseLabel}</span>
            </p>
          </div>

          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">Nombre</p>
            <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">{event.title}</p>
          </div>

          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">Fecha y hora</p>
            <p className="mt-1 text-sm text-[var(--text-primary)]">
              {prependCalendarDaysRemaining(formatCalendarDueDate(event.dueAt), event.dueAt, nowMs)}
            </p>
          </div>

          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">Ponderación (%)</p>
            <p className="mt-1 text-sm text-[var(--text-primary)]">
              {typeof event.weightPercent === "number"
                ? `${event.weightPercent}%`
                : "Sin ponderación"}
            </p>
          </div>

          <div>
            <p className="text-xs font-medium text-[var(--text-secondary)]">Descripción</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--text-primary)]">
              {event.description?.trim() ? event.description : "Sin descripción"}
            </p>
          </div>
        </Card>
      </section>
    );
  }

    return (
      <section>
        <CalendarEventDetailForm
          key={event.uid}
          mode="edit"
          event={event}
          calendarAction={calendarAction}
          onDelete={() => {
            requestDeleteEvent(event);
            void navigate(backTo, { replace: true });
          }}
          onSave={async (fields) => {
            await saveEventEdit(event, fields);
            void navigate(backTo, { replace: true });
          }}
        />
      </section>
    );
  }

  return (
    <PageLayout title={pageTitle} isSubmodule backTo={backTo} contentWidth="medium">
      {renderContent()}
    </PageLayout>
  );
}
