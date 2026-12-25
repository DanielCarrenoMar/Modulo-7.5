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
import { useEffect, useState, type FormEvent } from "react";
import { getStoredFilesForCourses, getStoredPagesForCourses } from "../../lib/sync/db.ts";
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

interface CalendarEventFormSubmission {
  title: string;
  weightPercent: number | null;
  description: string | null;
  dueAt: string;
  dateInput: string;
  courseId: number | null;
  courseName: string | null;
}

interface CalendarEventDetailFormProps {
  mode: "create" | "edit";
  defaultDateInput?: string;
  event?: CalendarDeadlineEvent;
  fileOriginDisplay?: { label: string; link: string | null } | null;
  calendarAction?: CalendarIntegrationAction;
  favoriteCourses: readonly CourseOption[];
  scheduleBlocks: readonly ScheduleBlock[];
  onDelete?: () => void;
  onSubmit: (submission: CalendarEventFormSubmission) => Promise<void>;
}

function resolveCourseForSchedule(
  courseIdValue: string,
  favoriteCourses: readonly CourseOption[],
  fallbackName?: string,
): CanvasCourse | null {
  if (!courseIdValue) {
    return null;
  }
  const parsedId = Number(courseIdValue);
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    return null;
  }
  const course = favoriteCourses.find((item) => item.id === parsedId);
  if (course) {
    return {
      id: course.id,
      name: course.name,
      course_code:
        "course_code" in course && typeof course.course_code === "string"
          ? course.course_code
          : "",
    };
  }
  if (fallbackName && fallbackName.trim().length > 0) {
    return {
      id: parsedId,
      name: fallbackName,
      course_code: "",
    };
  }
  return null;
}

function CalendarEventDetailForm({
  mode,
  defaultDateInput,
  event,
  fileOriginDisplay,
  calendarAction,
  favoriteCourses,
  scheduleBlocks,
  onDelete,
  onSubmit,
}: CalendarEventDetailFormProps) {
  const location = useLocation();
  const isCreateMode = mode === "create";
  const initialDateInput = event
    ? formatUtcMinus4DateInput(event.dueAt)
    : defaultDateInput && /^\d{4}-\d{2}-\d{2}$/.test(defaultDateInput)
      ? defaultDateInput
      : "";
  const initialTimeInput = event ? formatUtcMinus4TimeInput(event.dueAt) : "";
  const initialCourseIdValue = event && event.courseId > 0 ? String(event.courseId) : "";
  const initialScheduleTime = (() => {
    if (!event || !initialCourseIdValue || !initialDateInput || scheduleBlocks.length === 0) {
      return null;
    }
    const fullCourse = resolveCourseForSchedule(
      initialCourseIdValue,
      favoriteCourses,
      event.courseName,
    );
    if (!fullCourse) {
      return null;
    }
    return resolveScheduleTimeForCourseDate(fullCourse, initialDateInput, scheduleBlocks)
      .exactDayStartTime;
  })();
  const [title, setTitle] = useState(event?.title ?? "");
  const [weightInput, setWeightInput] = useState(
    typeof event?.weightPercent === "number" ? String(event.weightPercent) : "",
  );
  const [description, setDescription] = useState(event?.description ?? "");
  const [dateInput, setDateInput] = useState(initialDateInput);
  const [timeInput, setTimeInput] = useState(initialTimeInput);
  const [timeManuallyEdited, setTimeManuallyEdited] = useState(
    () =>
      !isCreateMode &&
      initialTimeInput.length > 0 &&
      initialTimeInput !== initialScheduleTime,
  );
  const [selectedCourseId, setSelectedCourseId] = useState(initialCourseIdValue);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const courseOptions: CourseOption[] =
    event &&
    event.courseId > 0 &&
    !favoriteCourses.some((course) => course.id === event.courseId)
      ? [{ id: event.courseId, name: event.courseName }, ...favoriteCourses]
      : [...favoriteCourses];

  function applyScheduleDefaultTime(courseIdValue: string, nextDateValue: string) {
    if (timeManuallyEdited) {
      return;
    }
    if (scheduleBlocks.length === 0 || !courseIdValue || !nextDateValue) {
      setTimeInput("");
      return;
    }
    const fallbackName =
      event && String(event.courseId) === courseIdValue ? event.courseName : undefined;
    const fullCourse = resolveCourseForSchedule(courseIdValue, favoriteCourses, fallbackName);
    if (!fullCourse) {
      setTimeInput("");
      return;
    }
    const { exactDayStartTime } = resolveScheduleTimeForCourseDate(
      fullCourse,
      nextDateValue,
      scheduleBlocks,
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
      const parsedCourseId = selectedCourseId ? Number(selectedCourseId) : null;
      const matchedCourse =
        typeof parsedCourseId === "number" && Number.isInteger(parsedCourseId) && parsedCourseId > 0
          ? courseOptions.find((course) => course.id === parsedCourseId)
          : undefined;
      const nextDueAt =
        event && trimmedDate === initialDateInput && trimmedTime === initialTimeInput
          ? event.dueAt
          : trimmedTime.length > 0
            ? dateValue
            : normalizeDateOnlyToUtcMinus4(trimmedDate);
      await onSubmit({
        title: trimmedTitle,
        weightPercent: parsedWeight,
        description: trimmedDescription.length > 0 ? trimmedDescription : null,
        dueAt: nextDueAt,
        dateInput: dateValue,
        courseId: matchedCourse ? matchedCourse.id : null,
        courseName: matchedCourse ? matchedCourse.name : null,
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
        {event && calendarAction && onDelete ? (
          <>
            <button
              type="button"
              aria-label={`Eliminar ${event.title}`}
              title="Eliminar"
              onClick={onDelete}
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
        {event && typeof event.fileOrigin === "string" && event.fileOrigin.trim().length > 0 ? (
          <div className="rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <p className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              {event.color ? (
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: event.color }}
                />
              ) : null}
              {(() => {
                const originName = fileOriginDisplay?.label || event.fileOrigin.trim();
                const courseLabel = event.courseName.trim();
                const originLabel = courseLabel ? `${courseLabel}/${originName}` : originName;
                if (fileOriginDisplay?.link) {
                  return (
                    <span>
                      Este evento fue extraído de{" "}
                      <Link
                        to={fileOriginDisplay.link}
                        state={{ backTo: location.pathname }}
                        className="text-[var(--brand-primary)] underline underline-offset-2 hover:opacity-80"
                      >
                        {originLabel}
                      </Link>
                    </span>
                  );
                }
                return <span>Este evento fue extraído de {originLabel}</span>;
              })()}
            </p>
          </div>
        ) : null}

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          <span className="flex items-center gap-1.5">
            {event?.color && String(event.courseId) === selectedCourseId ? (
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: event.color }}
              />
            ) : null}
            <span>Materia asociada (opcional)</span>
          </span>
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
            {courseOptions.map((course) => (
              <option key={course.id} value={String(course.id)}>
                {course.name}
              </option>
            ))}
          </select>
        </label>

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

  const [fileOriginDisplay, setFileOriginDisplay] = useState<{
    label: string;
    link: string | null;
  } | null>(null);

  const eventFileOrigin = typeof event?.fileOrigin === "string" ? event.fileOrigin.trim() : "";
  const eventCourseId = event?.courseId ?? 0;
  const hasEventForOrigin = Boolean(event);

  useEffect(() => {
    const originValue = eventFileOrigin;
    const courseId = eventCourseId;

    if (!hasEventForOrigin || !originValue || !Number.isInteger(courseId) || courseId <= 0) {
      return;
    }

    let cancelled = false;
    const fileIdMatch = /^file-(\d+)$/.exec(originValue);
    const pageUrlMatch = /^page-(.+)$/.exec(originValue);
    const normalizedOrigin = originValue.toLowerCase();

    void (async () => {
      try {
        const [files, pages] = await Promise.all([
          getStoredFilesForCourses([courseId]),
          getStoredPagesForCourses([courseId]),
        ]);
        if (cancelled) {
          return;
        }

        const matchedFile = fileIdMatch
          ? files.find((file) => file.id === Number(fileIdMatch[1]))
          : (files.find(
              (file) =>
                file.display_name?.trim().toLowerCase() === normalizedOrigin ||
                file.filename.trim().toLowerCase() === normalizedOrigin,
            ) ??
            files.find(
              (file) =>
                file.display_name?.trim().toLowerCase().includes(normalizedOrigin) ||
                file.filename.trim().toLowerCase().includes(normalizedOrigin),
            ));

        if (matchedFile) {
          setFileOriginDisplay({
            label: matchedFile.display_name?.trim() || matchedFile.filename,
            link: `/courses/${courseId}/files/${matchedFile.id}`,
          });
          return;
        }

        if (originValue === "front-page") {
          setFileOriginDisplay({
            label: "Página de inicio",
            link: `/courses/${courseId}`,
          });
          return;
        }

        const matchedPage = pageUrlMatch
          ? pages.find((page) => page.url === pageUrlMatch[1])
          : pages.find((page) => page.title.trim().toLowerCase() === normalizedOrigin);
        if (matchedPage) {
          setFileOriginDisplay({
            label: matchedPage.title,
            link: `/courses/${courseId}/pages/${encodeURIComponent(matchedPage.url)}`,
          });
          return;
        }

        setFileOriginDisplay({ label: originValue, link: null });
      } catch {
        if (!cancelled) {
          setFileOriginDisplay({ label: originValue, link: null });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hasEventForOrigin, eventCourseId, eventFileOrigin]);

  const effectiveFileOriginDisplay =
    !hasEventForOrigin || !eventFileOrigin || !Number.isInteger(eventCourseId) || eventCourseId <= 0
      ? null
      : fileOriginDisplay;

  const pageTitle = isCreateMode ? "Nuevo evento" : (event?.title ?? "Evento");

  const defaultDateFromState =
    typeof location.state === "object" &&
    location.state !== null &&
    "defaultDate" in location.state &&
    typeof (location.state as { defaultDate?: unknown }).defaultDate === "string"
      ? (location.state as { defaultDate: string }).defaultDate
      : undefined;

  function renderContent() {
    if (isCreateMode) {
      return (
        <section>
          <CalendarEventDetailForm
            key={defaultDateFromState ?? "new"}
            mode="create"
            defaultDateInput={defaultDateFromState}
            favoriteCourses={favoriteCourses}
            scheduleBlocks={scheduleBlocks}
            onSubmit={async (submission) => {
              const newEvent: Omit<CustomCalendarEvent, "id"> = {
                title: submission.title,
                date: submission.dateInput,
                weightPercent: submission.weightPercent,
                ...(submission.description ? { description: submission.description } : {}),
                ...(submission.courseId !== null && submission.courseName
                  ? { courseId: submission.courseId, courseName: submission.courseName }
                  : {}),
              };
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
          fileOriginDisplay={effectiveFileOriginDisplay}
          calendarAction={calendarAction}
          favoriteCourses={favoriteCourses}
          scheduleBlocks={scheduleBlocks}
          onDelete={() => {
            requestDeleteEvent(event);
            void navigate(backTo, { replace: true });
          }}
          onSubmit={async (submission) => {
            const fields: EditedCalendarEventFields = {
              title: submission.title,
              weightPercent: submission.weightPercent,
              description: submission.description,
              dueAt: submission.dueAt,
              dateInput: submission.dateInput,
              courseId: submission.courseId,
              courseName: submission.courseName,
            };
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
