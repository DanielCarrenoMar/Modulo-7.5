import {
  MODULO7_ORIGIN,
  classifyModuleItem,
  sanitizeExternalUrl,
  type CanvasConference,
  type CanvasCourseTab,
  type CanvasCourseUser,
  type CanvasModule,
  type CanvasModuleItem,
} from "@modulo7/shared";
import { ArrowUpRight } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { useHeaderTitle } from "../../app/layout/AppShell.tsx";
import {
  courseAnnouncementsQueryOptions,
  courseConferencesQueryOptions,
  courseDetailQueryOptions,
  courseFrontPageQueryOptions,
  courseModulesQueryOptions,
  coursePeopleQueryOptions,
  courseTabsQueryOptions,
} from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { BackLink } from "../../ui/BackLink.tsx";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { ExternalRedirectCard } from "../../ui/ExternalRedirectCard.tsx";
import { SanitizedHtml } from "../../ui/SanitizedHtml.tsx";
import { ChevronDownIcon, ModuleItemIcon } from "./ModuleItemIcon.tsx";

type ConditionalCourseSection = "modules" | "announcements" | "people" | "conferences";
type CourseSection = "home" | ConditionalCourseSection;

const CONDITIONAL_COURSE_SECTIONS: ReadonlyArray<{
  id: ConditionalCourseSection;
  label: string;
}> = [
  { id: "modules", label: "Módulos" },
  { id: "announcements", label: "Anuncios" },
  { id: "people", label: "Personas" },
  { id: "conferences", label: "Conferencias" },
];

const ENROLLMENT_ROLE_PRIORITY: ReadonlyArray<{ type: string; label: string }> = [
  { type: "TeacherEnrollment", label: "Docente" },
  { type: "TaEnrollment", label: "Asistente" },
  { type: "DesignerEnrollment", label: "Diseñador" },
  { type: "StudentEnrollment", label: "Estudiante" },
  { type: "ObserverEnrollment", label: "Observador" },
];

function findAvailableTab(
  tabs: readonly CanvasCourseTab[] | undefined,
  sectionId: ConditionalCourseSection,
): CanvasCourseTab | undefined {
  return tabs?.find(
    (tab) =>
      tab.id.toLowerCase() === sectionId &&
      tab.hidden !== true &&
      tab.visibility !== "admins" &&
      tab.visibility !== "none",
  );
}

function getPersonRoleLabel(person: CanvasCourseUser): string | null {
  const enrollments = person.enrollments ?? [];
  for (const candidate of ENROLLMENT_ROLE_PRIORITY) {
    if (enrollments.some((enrollment) => enrollment.type === candidate.type)) {
      return candidate.label;
    }
  }
  return null;
}

function getConferenceStatusLabel(conference: CanvasConference): string {
  if (conference.ended_at) {
    return "Finalizada";
  }
  if (conference.started_at) {
    return "En curso";
  }
  return "Programada";
}

interface ModuleItemRowProps {
  courseId: number;
  item: CanvasModuleItem;
}

function ModuleItemRow({ courseId, item }: ModuleItemRowProps) {
  const action = classifyModuleItem(item, courseId);

  if (action.kind === "subheader" || item.type === "SubHeader") {
    return (
      <li className="pt-2 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
        {item.title}
      </li>
    );
  }

  switch (action.kind) {
    case "in_app_page":
      return (
        <li>
          <Link
            to={`/courses/${courseId}/pages/${encodeURIComponent(action.pageUrl)}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <ModuleItemIcon type={item.type} />
              <span>{item.title}</span>
            </span>
            <span className="shrink-0 text-xs font-medium text-[var(--brand-secondary)]">
              Página
            </span>
          </Link>
        </li>
      );

    case "in_app_assignment":
      return (
        <li>
          <Link
            to={`/courses/${courseId}/assignments/${action.assignmentId}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <ModuleItemIcon type={item.type} />
              <span>{item.title}</span>
            </span>
            <span className="shrink-0 text-xs font-medium text-[var(--brand-secondary)]">
              Tarea
            </span>
          </Link>
        </li>
      );

    case "in_app_file":
      return (
        <li className="flex items-center gap-2.5 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm text-[var(--text-primary)]">
          <ModuleItemIcon
            type={item.type}
            title={item.title}
            className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
          />
          <span className="min-w-0 flex-1">{item.title}</span>
        </li>
      );

    case "external_quiz":
    case "external_discussion":
    case "external_link":
      return (
        <li>
          <a
            href={action.url}
            target="_blank"
            rel="noopener noreferrer"
            title={action.label}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span className="flex min-w-0 flex-1 items-center gap-2.5">
              <ModuleItemIcon type={item.type} title={item.title} />
              <span>{item.title}</span>
            </span>
            <ArrowUpRight
              weight="bold"
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-[var(--brand-secondary)]"
            />
          </a>
        </li>
      );
  }
}

interface ModuleGroupCardProps {
  courseId: number;
  courseModule: CanvasModule;
  isExpanded: boolean;
  onToggle: (moduleId: number) => void;
}

function ModuleGroupCard({ courseId, courseModule, isExpanded, onToggle }: ModuleGroupCardProps) {
  const sortedItems = [...(courseModule.items ?? [])].sort((a, b) => a.position - b.position);
  const panelId = `course-module-panel-${courseModule.id}`;
  const itemsLabel = sortedItems.length === 1 ? "1 elemento" : `${sortedItems.length} elementos`;

  return (
    <Card>
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={() => {
          onToggle(courseModule.id);
        }}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDownIcon
            className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200 ${
              isExpanded ? "rotate-0" : "-rotate-90"
            }`}
          />
          <span className="text-sm font-semibold text-[var(--text-primary)]">
            {courseModule.name}
          </span>
        </span>
        <span className="shrink-0 text-xs text-[var(--text-secondary)]">{itemsLabel}</span>
      </button>

      {isExpanded ? (
        <div id={panelId} className="mt-3">
          {sortedItems.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">Sin contenidos.</p>
          ) : (
            <ul className="space-y-2">
              {sortedItems.map((item) => (
                <ModuleItemRow key={item.id} courseId={courseId} item={item} />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Card>
  );
}

export function CourseDetailPage() {
  const token = usePat() ?? "";
  const params = useParams();
  const courseId = Number(params.courseId);
  const [activeSection, setActiveSection] = useState<CourseSection>("home");
  const [expandedModuleIds, setExpandedModuleIds] = useState<ReadonlySet<number>>(() => new Set());

  function toggleModule(moduleId: number) {
    setExpandedModuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) {
        next.delete(moduleId);
      } else {
        next.add(moduleId);
      }
      return next;
    });
  }

  const courseQuery = useQuery(courseDetailQueryOptions(token, courseId));
  const frontPageQuery = useQuery(courseFrontPageQueryOptions(token, courseId));
  const tabsQuery = useQuery({
    ...courseTabsQueryOptions(token, courseId),
    enabled: Number.isFinite(courseId),
  });

  const visibleSections: ReadonlyArray<{ id: CourseSection; label: string }> = [
    { id: "home", label: "Inicio" },
    ...CONDITIONAL_COURSE_SECTIONS.filter((section) =>
      Boolean(findAvailableTab(tabsQuery.data, section.id)),
    ),
  ];

  const currentSection: CourseSection = visibleSections.some(
    (section) => section.id === activeSection,
  )
    ? activeSection
    : "home";

  const peopleTab = findAvailableTab(tabsQuery.data, "people");
  const conferencesTab = findAvailableTab(tabsQuery.data, "conferences");

  const modulesQuery = useQuery({
    ...courseModulesQueryOptions(token, courseId),
    enabled: currentSection === "modules" && Number.isFinite(courseId),
  });
  const announcementsQuery = useQuery({
    ...courseAnnouncementsQueryOptions(token, courseId),
    enabled: currentSection === "announcements" && Number.isFinite(courseId),
  });
  const peopleQuery = useQuery({
    ...coursePeopleQueryOptions(token, courseId),
    enabled: currentSection === "people" && Number.isFinite(courseId),
  });
  const conferencesQuery = useQuery({
    ...courseConferencesQueryOptions(token, courseId),
    enabled: currentSection === "conferences" && Number.isFinite(courseId),
  });

  useHeaderTitle(courseQuery.data?.name);

  const sortedModules = [...(modulesQuery.data ?? [])].sort((a, b) => a.position - b.position);
  const peopleFallbackUrl = peopleTab?.full_url ?? `${MODULO7_ORIGIN}/courses/${courseId}/users`;
  const conferencesFallbackUrl =
    conferencesTab?.full_url ?? `${MODULO7_ORIGIN}/courses/${courseId}/conferences`;

  return (
    <section className="space-y-4">
      <div>
        <BackLink to="/" label="Mis materias" />
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Secciones del curso">
        {visibleSections.map((tab) => {
          const isSelected = currentSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setActiveSection(tab.id);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                isSelected
                  ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--brand-secondary)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {currentSection === "home" ? (
        frontPageQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando página principal...</p>
        ) : frontPageQuery.data?.body ? (
          <Card>
            <SanitizedHtml html={frontPageQuery.data.body} />
          </Card>
        ) : courseQuery.data?.public_description ? (
          <Card>
            <p className="text-sm leading-relaxed text-[var(--text-primary)]">
              {courseQuery.data.public_description}
            </p>
          </Card>
        ) : (
          <EmptyState title="Esta materia no tiene una página principal publicada" />
        )
      ) : null}

      {currentSection === "modules" ? (
        modulesQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando módulos...</p>
        ) : sortedModules.length === 0 ? (
          <EmptyState title="Este curso aún no tiene módulos publicados" />
        ) : (
          <div className="space-y-4">
            {sortedModules.map((courseModule) => (
              <ModuleGroupCard
                key={courseModule.id}
                courseId={courseId}
                courseModule={courseModule}
                isExpanded={expandedModuleIds.has(courseModule.id)}
                onToggle={toggleModule}
              />
            ))}
          </div>
        )
      ) : null}

      {currentSection === "announcements" ? (
        announcementsQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando anuncios...</p>
        ) : (announcementsQuery.data?.length ?? 0) === 0 ? (
          <EmptyState title="No hay anuncios recientes en esta materia" />
        ) : (
          <div className="space-y-3">
            {announcementsQuery.data?.map((announcement) => (
              <Card key={announcement.id} className="space-y-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {announcement.title}
                  </h3>
                  {announcement.author?.display_name ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      {announcement.author.display_name}
                    </p>
                  ) : null}
                </div>
                <SanitizedHtml html={announcement.message} />
              </Card>
            ))}
          </div>
        )
      ) : null}

      {currentSection === "people" ? (
        peopleQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando personas...</p>
        ) : peopleQuery.isError ? (
          <ExternalRedirectCard
            title="No se pudo cargar la lista de personas"
            description="Puedes consultar los integrantes directamente en Módulo 7."
            url={peopleFallbackUrl}
            actionLabel="Abrir Personas en Módulo 7"
          />
        ) : (peopleQuery.data?.length ?? 0) === 0 ? (
          <EmptyState title="No hay personas visibles en esta materia" />
        ) : (
          <div className="space-y-2.5">
            {peopleQuery.data?.map((person) => {
              const roleLabel = getPersonRoleLabel(person);
              return (
                <Card key={person.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {person.name}
                    </p>
                    {person.email ? (
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {person.email}
                      </p>
                    ) : null}
                  </div>
                  {roleLabel ? (
                    <span className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
                      {roleLabel}
                    </span>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {currentSection === "conferences" ? (
        conferencesQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando conferencias...</p>
        ) : conferencesQuery.isError ? (
          <ExternalRedirectCard
            title="No se pudieron cargar las conferencias"
            description="Puedes abrir la sección de conferencias directamente en Módulo 7."
            url={conferencesFallbackUrl}
            actionLabel="Abrir Conferencias en Módulo 7"
          />
        ) : (conferencesQuery.data?.length ?? 0) === 0 ? (
          <EmptyState title="No hay conferencias disponibles en esta materia" />
        ) : (
          <div className="space-y-3">
            {conferencesQuery.data?.map((conference) => {
              const conferenceUrl = sanitizeExternalUrl(
                conference.join_url ?? conference.url ?? conferencesFallbackUrl,
              );
              return (
                <Card key={conference.id} className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {conference.title}
                    </h3>
                    <span className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                      {getConferenceStatusLabel(conference)}
                    </span>
                  </div>
                  {conference.description ? (
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {conference.description}
                    </p>
                  ) : null}
                  <div>
                    <a
                      href={conferenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
                    >
                      <span>Abrir en Módulo 7</span>
                      <ArrowUpRight
                        weight="bold"
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0 text-[var(--brand-secondary)]"
                      />
                    </a>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}
    </section>
  );
}
