import { classifyModuleItem, type CanvasModuleItem } from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import {
  courseAnnouncementsQueryOptions,
  courseDetailQueryOptions,
  courseModulesQueryOptions,
} from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { SanitizedHtml } from "../../ui/SanitizedHtml.tsx";

type CourseSection = "modules" | "syllabus" | "announcements";

interface ModuleItemRowProps {
  courseId: number;
  item: CanvasModuleItem;
}

function ModuleItemRow({ courseId, item }: ModuleItemRowProps) {
  const action = classifyModuleItem(item, courseId);

  switch (action.kind) {
    case "subheader":
      return (
        <li className="pt-2 text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          {item.title}
        </li>
      );

    case "in_app_page":
      return (
        <li>
          <Link
            to={`/courses/${courseId}/pages/${encodeURIComponent(action.pageUrl)}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span>{item.title}</span>
            <span className="text-xs font-medium text-[var(--brand-secondary)]">Página</span>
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
            <span>{item.title}</span>
            <span className="text-xs font-medium text-[var(--brand-secondary)]">Tarea</span>
          </Link>
        </li>
      );

    case "in_app_file":
      return (
        <li className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] px-3 py-2.5 text-sm text-[var(--text-primary)]">
          <span>{item.title}</span>
          <span className="text-xs text-[var(--text-secondary)]">Archivo</span>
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
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            <span>{item.title}</span>
            <span className="shrink-0 text-xs font-medium text-[var(--brand-secondary)]">
              {action.label} ↗
            </span>
          </a>
        </li>
      );
  }
}

export function CourseDetailPage() {
  const token = usePat() ?? "";
  const params = useParams();
  const courseId = Number(params.courseId);
  const [activeSection, setActiveSection] = useState<CourseSection>("modules");

  const courseQuery = useQuery(courseDetailQueryOptions(token, courseId));
  const modulesQuery = useQuery(courseModulesQueryOptions(token, courseId));
  const announcementsQuery = useQuery({
    ...courseAnnouncementsQueryOptions(token, courseId),
    enabled: activeSection === "announcements" && Number.isFinite(courseId),
  });

  const sortedModules = [...(modulesQuery.data ?? [])].sort((a, b) => a.position - b.position);

  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <Link to="/" className="text-xs font-medium text-[var(--brand-secondary)] hover:underline">
          ← Mis materias
        </Link>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          {courseQuery.data?.name ?? "Materia"}
        </h2>
        {courseQuery.data?.course_code ? (
          <p className="text-xs text-[var(--text-secondary)]">{courseQuery.data.course_code}</p>
        ) : null}
      </div>

      <div className="flex gap-2" role="tablist" aria-label="Secciones del curso">
        {(
          [
            { id: "modules", label: "Módulos" },
            { id: "syllabus", label: "Programa" },
            { id: "announcements", label: "Anuncios" },
          ] as const
        ).map((tab) => {
          const isSelected = activeSection === tab.id;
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

      {activeSection === "modules" ? (
        modulesQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando módulos...</p>
        ) : sortedModules.length === 0 ? (
          <EmptyState title="Este curso aún no tiene módulos publicados" />
        ) : (
          <div className="space-y-4">
            {sortedModules.map((courseModule) => {
              const sortedItems = [...(courseModule.items ?? [])].sort(
                (a, b) => a.position - b.position,
              );
              return (
                <Card key={courseModule.id} className="space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {courseModule.name}
                  </h3>
                  {sortedItems.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">Sin contenidos.</p>
                  ) : (
                    <ul className="space-y-2">
                      {sortedItems.map((item) => (
                        <ModuleItemRow key={item.id} courseId={courseId} item={item} />
                      ))}
                    </ul>
                  )}
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {activeSection === "syllabus" ? (
        courseQuery.isPending ? (
          <p className="text-sm text-[var(--text-secondary)]">Cargando programa...</p>
        ) : courseQuery.data?.syllabus_body ? (
          <Card>
            <SanitizedHtml html={courseQuery.data.syllabus_body} />
          </Card>
        ) : (
          <EmptyState title="Esta materia no tiene programa publicado" />
        )
      ) : null}

      {activeSection === "announcements" ? (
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
    </section>
  );
}
