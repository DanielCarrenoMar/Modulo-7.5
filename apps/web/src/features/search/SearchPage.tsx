import { CircleNotch, MagnifyingGlass, X } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  createOfflineSearchIndex,
  type OfflineSearchDocument,
  type OfflineSearchKind,
} from "./offlineSearch.ts";
import {
  clearRecentSearches,
  recordRecentSearch,
  useRecentSearches,
} from "./recentSearchesStore.ts";
import { useCourseDetail } from "../../lib/canvas/canvasService.ts";
import { useOfflineSearchDocuments } from "./searchService.ts";
import { usePat } from "../../lib/auth/canvasSession.ts";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { EvaluationItemRow } from "../../component/EvaluationItemRow.tsx";
import { FileItemRow } from "../../component/FileItemRow.tsx";
import { PersonCard } from "../../component/PersonCard.tsx";

const SECTION_ORDER: ReadonlyArray<{ kind: OfflineSearchKind; label: string }> = [
  { kind: "file", label: "Archivos" },
  { kind: "evaluation", label: "Evaluaciones" },
  { kind: "assignment", label: "Tareas y entregas" },
  { kind: "person", label: "Personas" },
  { kind: "module", label: "Módulos" },
  { kind: "page", label: "Páginas" },
  { kind: "course", label: "Materias" },
];

const SEARCH_DEBOUNCE_MS = 300;

export function SearchPage() {
  const token = usePat() ?? "";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const recentSearches = useRecentSearches();

  const rawCourseId = searchParams.get("courseId");
  const parsedCourseId = rawCourseId ? Number(rawCourseId) : NaN;
  const selectedCourseId =
    rawCourseId && Number.isInteger(parsedCourseId) && parsedCourseId > 0 ? parsedCourseId : null;

  useEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    input.select();
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      return;
    }

    const timerId = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [query]);

  const documentsQuery = useOfflineSearchDocuments(token);

  const courseQuery = useCourseDetail(token, selectedCourseId ?? 0, {
    enabled: selectedCourseId !== null,
  });

  const selectedCourseName = useMemo(() => {
    if (selectedCourseId === null) {
      return null;
    }
    const indexedCourse = (documentsQuery.data ?? []).find(
      (doc) => doc.courseId === selectedCourseId,
    );
    return courseQuery.data?.name ?? indexedCourse?.courseName ?? `Materia ${selectedCourseId}`;
  }, [courseQuery.data?.name, documentsQuery.data, selectedCourseId]);

  function clearCourseFilter() {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("courseId");
    setSearchParams(nextParams, { replace: true });
  }

  const searchIndex = useMemo(
    () => createOfflineSearchIndex(documentsQuery.data ?? []),
    [documentsQuery.data],
  );

  const trimmedInputQuery = query.trim();
  const trimmedQuery = trimmedInputQuery ? debouncedQuery.trim() : "";
  const isDebouncing = trimmedInputQuery !== "" && trimmedInputQuery !== trimmedQuery;
  const matches = useMemo(() => {
    if (!trimmedQuery) {
      return [];
    }
    const results = searchIndex.search(trimmedQuery);
    if (selectedCourseId === null) {
      return results;
    }
    return results.filter((item) =>
      item.courseIds
        ? item.courseIds.includes(selectedCourseId)
        : item.courseId === selectedCourseId,
    );
  }, [searchIndex, selectedCourseId, trimmedQuery]);

  const groupedResults: Record<OfflineSearchKind, OfflineSearchDocument[]> = {
    course: [],
    file: [],
    evaluation: [],
    assignment: [],
    person: [],
    module: [],
    page: [],
  };
  for (const item of matches) {
    groupedResults[item.kind].push(item);
  }

  useEffect(() => {
    if (!trimmedQuery || isDebouncing || matches.length === 0) {
      return;
    }
    recordRecentSearch(trimmedQuery);
  }, [isDebouncing, matches.length, trimmedQuery]);

  const recentSuggestions = useMemo(() => {
    if (!trimmedInputQuery) {
      return [];
    }
    const lowerInput = trimmedInputQuery.toLocaleLowerCase();
    return recentSearches
      .filter((term) => {
        const lowerTerm = term.toLocaleLowerCase();
        return lowerTerm !== lowerInput && lowerTerm.includes(lowerInput);
      })
      .slice(0, 4);
  }, [recentSearches, trimmedInputQuery]);

  function applySearchTerm(term: string) {
    setQuery(term);
    setDebouncedQuery(term);
    recordRecentSearch(term);
    inputRef.current?.focus();
  }

  function clearQuery() {
    setQuery("");
    setDebouncedQuery("");
    inputRef.current?.focus();
  }

  return (
    <PageLayout title="Buscar" isSubmodule backTo="/" hideSearch>
      <section className="space-y-4">
        {selectedCourseId !== null && selectedCourseName ? (
          <div className="flex flex-wrap items-center gap-2" aria-label="Filtros de búsqueda">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Filtrar por:</span>
            <button
              type="button"
              onClick={clearCourseFilter}
              aria-label={`Quitar filtro de ${selectedCourseName}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--brand-secondary)] transition hover:brightness-95 active:scale-95"
            >
              <span className="truncate">{selectedCourseName}</span>
              <X weight="bold" aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>
        ) : null}

        <div className="space-y-2">
          <form
            className="relative"
            onSubmit={(event) => {
              event.preventDefault();
              setDebouncedQuery(query);
              if (query.trim()) {
                recordRecentSearch(query);
              }
            }}
          >
            <label htmlFor="global-search-input" className="sr-only">
              Búsqueda general
            </label>
            <MagnifyingGlass
              weight="bold"
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
            />
            <input
              ref={inputRef}
              id="global-search-input"
              type="search"
              value={query}
              onChange={(event) => {
                const nextValue = event.target.value;
                setQuery(nextValue);
                if (!nextValue.trim()) {
                  setDebouncedQuery("");
                }
              }}
              placeholder="Buscar archivos, evaluaciones, tareas, personas, módulos o páginas..."
              className="w-full rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] py-2.5 pr-10 pl-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                onClick={clearQuery}
                aria-label="Limpiar búsqueda"
                className="absolute top-1/2 right-3 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-[var(--text-secondary)]/25 text-[var(--text-primary)] transition hover:bg-[var(--text-secondary)]/40 active:scale-95"
              >
                <X weight="bold" aria-hidden="true" className="h-3 w-3" />
              </button>
            ) : null}
          </form>

          {recentSuggestions.length > 0 ? (
            <div
              aria-label="Sugerencias de búsquedas recientes"
              className="overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] shadow-sm"
            >
              <ul className="divide-y divide-[var(--surface-border)]/60">
                {recentSuggestions.map((term) => {
                  const lowerTerm = term.toLocaleLowerCase();
                  const lowerInput = trimmedInputQuery.toLocaleLowerCase();
                  const startsWithMatch = lowerTerm.startsWith(lowerInput);
                  return (
                    <li key={term}>
                      <button
                        type="button"
                        onClick={() => {
                          applySearchTerm(term);
                        }}
                        className="flex w-full cursor-pointer items-center px-4 py-2.5 text-left text-sm transition hover:bg-[var(--surface-elevated)]"
                      >
                        {startsWithMatch ? (
                          <span>
                            <span className="text-[var(--text-secondary)]">
                              {term.slice(0, trimmedInputQuery.length)}
                            </span>
                            <span className="font-semibold text-[var(--text-primary)]">
                              {term.slice(trimmedInputQuery.length)}
                            </span>
                          </span>
                        ) : (
                          <span className="font-medium text-[var(--text-primary)]">{term}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>

        {!trimmedInputQuery ? (
          recentSearches.length > 0 ? (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Búsquedas recientes
                </h2>
                <button
                  type="button"
                  onClick={clearRecentSearches}
                  className="cursor-pointer text-xs font-medium text-[var(--brand-secondary)] underline underline-offset-2 transition hover:opacity-80"
                >
                  Limpiar todo
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      applySearchTerm(term);
                    }}
                    className="cursor-pointer rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)] active:scale-95"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <MagnifyingGlass
                weight="bold"
                aria-hidden="true"
                className="search-empty-icon-enter h-14 w-14 text-[var(--text-secondary)]/40"
              />
              <p className="mt-3 text-sm font-medium text-[var(--text-secondary)]">Sin búsquedas</p>
            </div>
          )
        ) : isDebouncing || (documentsQuery.isPending && matches.length === 0) ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3.5 py-3 text-sm text-[var(--text-secondary)]"
          >
            <CircleNotch
              weight="bold"
              aria-hidden="true"
              className="h-4 w-4 shrink-0 animate-spin text-[var(--brand-secondary)]"
            />
            <span>
              {documentsQuery.isPending && documentsQuery.progressLabel
                ? documentsQuery.progressLabel
                : selectedCourseName
                  ? `Buscando en ${selectedCourseName}...`
                  : "Buscando en materias y contenido guardado..."}
            </span>
          </div>
        ) : matches.length === 0 ? (
          <EmptyState
            title="Sin resultados"
            description={
              selectedCourseName
                ? `No encontramos contenido en «${selectedCourseName}» que coincida con «${trimmedQuery}».`
                : `No encontramos contenido en tus materias favoritas que coincida con «${trimmedQuery}».`
            }
          />
        ) : (
          <div className="space-y-5">
            {SECTION_ORDER.map(({ kind, label }) => {
              const items = groupedResults[kind];
              if (items.length === 0) {
                return null;
              }
              return (
                <div key={kind} className="space-y-2.5">
                  <h2 className="text-xs font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                    {label} ({items.length})
                  </h2>
                  <ul className="space-y-2.5 md:grid md:grid-cols-2 md:gap-2.5 md:space-y-0">
                    {items.map((item) => {
                      if (item.kind === "file") {
                        return (
                          <FileItemRow
                            key={item.id}
                            title={item.title}
                            subtitle={item.subtitle}
                            href={item.href}
                          />
                        );
                      }

                      if (item.kind === "evaluation") {
                        return (
                          <EvaluationItemRow
                            key={item.id}
                            title={item.title}
                            subtitle={item.subtitle}
                            href={item.externalUrl ? undefined : item.href}
                            externalUrl={item.externalUrl}
                            externalLabel="Abrir evaluación en Módulo 7"
                          />
                        );
                      }

                      if (item.kind === "person") {
                        const courseLabel =
                          selectedCourseId !== null && selectedCourseName
                            ? selectedCourseName
                            : (item.courseNames?.join(" • ") ?? item.subtitle);
                        const personSubtitle = item.person?.email
                          ? `${courseLabel} • ${item.person.email}`
                          : courseLabel;
                        return (
                          <li key={item.id}>
                            <PersonCard
                              person={
                                item.person ?? {
                                  id: 0,
                                  name: item.title,
                                }
                              }
                              subtitle={personSubtitle}
                              href={item.href}
                            />
                          </li>
                        );
                      }

                      return (
                        <li key={item.id}>
                          <Link to={item.href} className="block">
                            <Card className="transition hover:border-[var(--brand-secondary)]">
                              <p className="text-sm font-semibold text-[var(--text-primary)]">
                                {item.title}
                              </p>
                              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                {item.subtitle}
                              </p>
                            </Card>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </PageLayout>
  );
}
