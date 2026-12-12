import type { CanvasCourseUser } from "@modulo7/shared";
import { Link } from "react-router";
import { Card } from "./Card.tsx";
import { PersonAvatar } from "./PersonAvatar.tsx";

const ENROLLMENT_ROLE_PRIORITY: ReadonlyArray<{ type: string; label: string }> = [
  { type: "TeacherEnrollment", label: "Docente" },
  { type: "TaEnrollment", label: "Asistente" },
  { type: "DesignerEnrollment", label: "Diseñador" },
  { type: "StudentEnrollment", label: "Estudiante" },
  { type: "ObserverEnrollment", label: "Observador" },
];

export function getPersonRoleLabel(person: CanvasCourseUser): string | null {
  const enrollments = person.enrollments ?? [];
  for (const candidate of ENROLLMENT_ROLE_PRIORITY) {
    if (enrollments.some((enrollment) => enrollment.type === candidate.type)) {
      return candidate.label;
    }
  }
  return null;
}

interface PersonCardProps {
  person: CanvasCourseUser;
  subtitle?: string;
  href?: string;
}

export function PersonCard({ person, subtitle, href }: PersonCardProps) {
  const roleLabel = getPersonRoleLabel(person);
  const secondaryText = subtitle ?? person.email;
  const bioText = person.bio?.trim();

  const content = (
    <Card
      className={`flex items-center justify-between gap-3 ${
        href ? "transition hover:border-[var(--brand-secondary)]" : ""
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <PersonAvatar person={person} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{person.name}</p>
          {secondaryText ? (
            <p className="truncate text-xs text-[var(--text-secondary)]">{secondaryText}</p>
          ) : null}
          {bioText ? (
            <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">{bioText}</p>
          ) : null}
        </div>
      </div>
      {person.registered_in_app || roleLabel ? (
        <div className="flex shrink-0 items-center gap-1.5">
          {person.registered_in_app ? (
            <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              En la app
            </span>
          ) : null}
          {roleLabel ? (
            <span className="rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
              {roleLabel}
            </span>
          ) : null}
        </div>
      ) : null}
    </Card>
  );

  if (href) {
    return (
      <Link to={href} className="block">
        {content}
      </Link>
    );
  }

  return content;
}
