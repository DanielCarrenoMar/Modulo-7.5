import type { CanvasCourse, CanvasCourseUser } from "@modulo7/shared";
import { BookOpen, ChatCircleText } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Button } from "../../component/Button.tsx";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { PersonAvatar } from "../../component/PersonAvatar.tsx";
import { getPersonRoleLabel } from "../../component/PersonCard.tsx";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import {
  getStoredFavoriteCourses,
  getStoredPersonEntriesById,
  saveCoursePeople,
  type StoredPerson,
} from "../../lib/sync/db.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { createCanvasRepository } from "../../lib/canvas/canvasRepository.ts";
import { useUserColors } from "../../lib/canvas/canvasService.ts";
import { useCourseColorsPreference } from "../../lib/ui/preferences/preferencesStore.ts";
import { useChatConversations } from "../../lib/domain/chatSharedService.ts";
import { getOtherParticipant, isGroupConversation } from "../../lib/domain/chatUtils.ts";
import { useUserProfile } from "../chat/chatService.ts";
import { resolveCourseColor } from "../../lib/domain/courseVisuals.ts";

interface SharedCourseEntry {
  course: CanvasCourse;
  roleLabel: string | null;
}

interface PersonProfileData {
  person: CanvasCourseUser;
  sharedCourses: SharedCourseEntry[];
}

function buildMergedPerson(entries: readonly StoredPerson[]): CanvasCourseUser {
  const first = entries[0]!;
  const merged: CanvasCourseUser = {
    id: first.id,
    name: first.name,
    short_name: first.short_name,
    sortable_name: first.sortable_name,
    avatar_url: first.avatar_url,
    email: first.email,
    bio: first.bio,
    registered_in_app: first.registered_in_app,
    enrollments: [],
  };

  const allEnrollments = [];
  for (const entry of entries) {
    if (!merged.short_name && entry.short_name) merged.short_name = entry.short_name;
    if (!merged.sortable_name && entry.sortable_name) merged.sortable_name = entry.sortable_name;
    if (!merged.avatar_url && entry.avatar_url) merged.avatar_url = entry.avatar_url;
    if (!merged.email && entry.email) merged.email = entry.email;
    if (!merged.bio && entry.bio) merged.bio = entry.bio;
    if (entry.registered_in_app) merged.registered_in_app = true;
    if (entry.enrollments) {
      allEnrollments.push(...entry.enrollments);
    }
  }
  merged.enrollments = allEnrollments;
  return merged;
}

function buildPersonProfileData(
  entries: readonly StoredPerson[],
  favoriteCourses: readonly CanvasCourse[],
): PersonProfileData {
  const courseById = new Map<number, CanvasCourse>(
    favoriteCourses.map((course) => [course.id, course]),
  );

  const sharedCourses: SharedCourseEntry[] = [];
  const seenCourseIds = new Set<number>();
  for (const entry of entries) {
    if (seenCourseIds.has(entry.courseId)) {
      continue;
    }
    seenCourseIds.add(entry.courseId);
    const course = courseById.get(entry.courseId) ?? {
      id: entry.courseId,
      name: `Materia ${entry.courseId}`,
      course_code: "",
    };
    sharedCourses.push({
      course,
      roleLabel: getPersonRoleLabel(entry),
    });
  }

  return {
    person: buildMergedPerson(entries),
    sharedCourses,
  };
}

async function loadPersonProfile(
  token: string,
  personId: number,
  onRevalidated?: (fresh: PersonProfileData) => void,
): Promise<PersonProfileData | null> {
  const [entriesInitial, storedFavoriteCourses] = await Promise.all([
    getStoredPersonEntriesById(personId),
    getStoredFavoriteCourses(),
  ]);
  let entries = entriesInitial;
  let favoriteCourses: CanvasCourse[] = storedFavoriteCourses;

  if (entries.length === 0 && getNavigatorOnline() && token) {
    const client = createCanvasRepository(token);
    if (favoriteCourses.length === 0) {
      try {
        favoriteCourses = await client.getFavoriteCourses();
      } catch {
        // Ignore and use whatever is cached.
      }
    }

    await Promise.all(
      favoriteCourses.map(async (course) => {
        try {
          const people = await client.getCoursePeople(course.id);
          await saveCoursePeople(course.id, people);
        } catch {
          // Skip courses without people access.
        }
      }),
    );

    entries = await getStoredPersonEntriesById(personId);
  } else if (entries.length > 0 && getNavigatorOnline() && token && onRevalidated) {
    const courseIdsToRefresh = Array.from(new Set(entries.map((entry) => entry.courseId)));
    const coursesSnapshot = favoriteCourses;
    void (async () => {
      const client = createCanvasRepository(token);
      await Promise.all(
        courseIdsToRefresh.map(async (courseId) => {
          try {
            const people = await client.getCoursePeople(courseId);
            await saveCoursePeople(courseId, people);
          } catch {
            // Skip courses without people access or transient errors.
          }
        }),
      );
      const refreshedEntries = await getStoredPersonEntriesById(personId);
      if (refreshedEntries.length > 0) {
        onRevalidated(buildPersonProfileData(refreshedEntries, coursesSnapshot));
      }
    })();
  }

  if (entries.length === 0) {
    return null;
  }

  return buildPersonProfileData(entries, favoriteCourses);
}

export function PersonDetailPage() {
  const token = usePat() ?? "";
  const navigate = useNavigate();
  const { personId: rawPersonId } = useParams();
  const parsedPersonId = rawPersonId ? Number(rawPersonId) : NaN;
  const personId = Number.isInteger(parsedPersonId) && parsedPersonId > 0 ? parsedPersonId : null;

  const personQuery = useQuery({
    queryKey: ["person-detail", token, personId],
    enabled: personId !== null,
    queryFn: ({ client, queryKey }) =>
      loadPersonProfile(token, personId!, (fresh) => {
        client.setQueryData(queryKey, fresh);
      }),
  });

  const profileQuery = useUserProfile(token);
  const selfId = profileQuery.data?.id;
  const conversationsQuery = useChatConversations(token, {
    enabled: Boolean(token),
  });
  const colorsQuery = useUserColors(token);
  const localCourseColors = useCourseColorsPreference();

  const data = personQuery.data;
  const person = data?.person;

  function renderContent() {
    if (personId === null) {
      return (
        <EmptyState
          title="Persona no encontrada"
          description="El identificador de la persona no es válido."
        />
      );
    }

    if (personQuery.isPending) {
      return <LoadingState label="Cargando perfil..." />;
    }

    if (!data || !person) {
      return (
        <EmptyState
          title="Persona no encontrada"
          description="No encontramos información de esta persona en tus materias sincronizadas."
        />
      );
    }

    const primaryRole = getPersonRoleLabel(person);
    const isSelf = selfId !== undefined && selfId === person.id;

    function handleMessagePerson() {
      if (!person) {
        return;
      }
      const existingConv = (conversationsQuery.data ?? []).find(
        (conv) => !isGroupConversation(conv) && getOtherParticipant(conv, selfId)?.id === person.id,
      );
      if (existingConv) {
        void navigate(`/chat/${existingConv.id}`);
        return;
      }
      void navigate(
        `/chat/new?recipientId=${encodeURIComponent(String(person.id))}&name=${encodeURIComponent(person.name)}`,
      );
    }

    return (
      <div className="space-y-5">
      <Card className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <PersonAvatar person={person} />
            <div className="min-w-0 space-y-1">
              <h2 className="truncate text-lg font-bold text-[var(--text-primary)]">
                {person.name}
              </h2>
              {person.email ? (
                <p className="truncate text-xs text-[var(--text-secondary)]">{person.email}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {person.registered_in_app ? (
                  <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    En la app
                  </span>
                ) : null}
                {primaryRole ? (
                  <span className="rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                    {primaryRole}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {!isSelf ? (
            <Button
              variant="primary"
              icon={<ChatCircleText weight="bold" className="h-4 w-4" />}
              onClick={handleMessagePerson}
              className="shrink-0"
            >
              Escribir mensaje
            </Button>
          ) : null}
        </div>

        {person.bio?.trim() ? (
          <p className="border-t border-[var(--surface-border)]/70 pt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
            {person.bio.trim()}
          </p>
        ) : null}
      </Card>

      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          Cursos en común ({data.sharedCourses.length})
        </h3>
        <ul className="space-y-2.5 md:grid md:grid-cols-2 md:gap-2.5 md:space-y-0">
          {data.sharedCourses.map(({ course, roleLabel }) => {
            const accentColor = resolveCourseColor(
              course.id,
              colorsQuery.data?.custom_colors,
              localCourseColors,
            );
            return (
              <li key={course.id}>
                <Link to={`/courses/${course.id}`} className="block">
                  <Card className="flex items-center justify-between gap-3 transition hover:border-[var(--brand-secondary)]">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                        style={{ backgroundColor: accentColor }}
                      >
                        <BookOpen weight="fill" className="h-4.5 w-4.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {course.name}
                        </p>
                        {course.course_code ? (
                          <p className="truncate text-xs text-[var(--text-secondary)]">
                            {course.course_code}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    {roleLabel ? (
                      <span className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
                        {roleLabel}
                      </span>
                    ) : null}
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
    );
  }

  return (
    <PageLayout title={person?.name ?? "Persona"} isSubmodule backTo="/" contentWidth="medium">
      {renderContent()}
    </PageLayout>
  );
}
