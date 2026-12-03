import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  createOfflineSearchIndex,
  loadOfflineSearchDocuments,
  type OfflineSearchDocument,
  type OfflineSearchKind,
} from "../../lib/search/offlineSearch.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { EvaluationItemRow } from "../../ui/EvaluationItemRow.tsx";
import { FileItemRow } from "../../ui/FileItemRow.tsx";
import { PersonCard } from "../../ui/PersonCard.tsx";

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
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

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

  const documentsQuery = useQuery({
    queryKey: ["offline", "search-index", token],
    queryFn: () => loadOfflineSearchDocuments(token),
  });

  const searchIndex = useMemo(
    () => createOfflineSearchIndex(documentsQuery.data ?? []),
    [documentsQuery.data],
  );

  const trimmedInputQuery = query.trim();
  const trimmedQuery = trimmedInputQuery ? debouncedQuery.trim() : "";
  const isDebouncing = trimmedInputQuery !== "" && trimmedInputQuery !== trimmedQuery;
  const matches = useMemo(
    () => (trimmedQuery ? searchIndex.search(trimmedQuery) : []),
    [searchIndex, trimmedQuery],
  );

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

  return (
    <section className="space-y-4">
      <form
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          setDebouncedQuery(query);
        }}
      >
        <label htmlFor="global-search-input" className="sr-only">
          Búsqueda general
        </label>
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
          className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20 focus:outline-none"
        />
      </form>

      {!trimmedInputQuery ? (
        <EmptyState
          title="Búsqueda general"
          description="Busca al instante y sin conexión en tus materias favoritas: archivos, evaluaciones, tareas, personas, módulos y páginas."
        />
      ) : isDebouncing || (documentsQuery.isPending && matches.length === 0) ? (
        <p className="text-sm text-[var(--text-secondary)]">Buscando...</p>
      ) : matches.length === 0 ? (
        <EmptyState
          title="Sin resultados"
          description={`No encontramos contenido en tus materias favoritas que coincida con «${trimmedQuery}».`}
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
                      return (
                        <li key={item.id}>
                          <PersonCard
                            person={
                              item.person ?? {
                                id: 0,
                                name: item.title,
                              }
                            }
                            subtitle={
                              item.person?.email
                                ? `${item.courseName} • ${item.person.email}`
                                : item.subtitle
                            }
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
  );
}
