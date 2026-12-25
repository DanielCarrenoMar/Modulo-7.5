import { CaretDown, Check } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";

export type CourseFilterKey = "custom" | number;

export interface CourseFilterOption {
  key: string;
  value: CourseFilterKey;
  label: string;
  color?: string;
}

export interface CourseFilterDropdownProps {
  options: readonly CourseFilterOption[];
  selectedKeys: readonly CourseFilterKey[];
  isWeekView?: boolean;
  weekLabel?: string;
  onToggleKey: (key: CourseFilterKey) => void;
  onSelectAll: () => void;
  onSelectWeekView?: () => void;
}

export function CourseFilterDropdown({
  options,
  selectedKeys,
  isWeekView = false,
  weekLabel = "Esta semana",
  onToggleKey,
  onSelectAll,
  onSelectWeekView,
}: CourseFilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const isAllSelected = selectedKeys.length === 0;
  const isAllOptionActive = !isWeekView && isAllSelected;
  const isWeekOptionActive = isWeekView && isAllSelected;
  const selectedOptions = options.filter((option) => selectedKeys.includes(option.value));

  const hasCustomSelected = selectedKeys.includes("custom");
  const defaultTriggerLabel = isWeekView ? weekLabel : "Todas las materias";
  const triggerLabel = isAllSelected
    ? defaultTriggerLabel
    : selectedOptions.length === 1
      ? (selectedOptions[0]?.label ?? defaultTriggerLabel)
      : hasCustomSelected
        ? `${selectedOptions.length} seleccionados`
        : `${selectedOptions.length} materias`;

  return (
    <div className="min-w-0">
      {isOpen ? (
        <div
          aria-hidden="true"
          data-testid="course-filter-backdrop"
          onClick={() => {
            setIsOpen(false);
          }}
          className="fixed inset-0 z-30"
        />
      ) : null}

      <div ref={containerRef} className="relative inline-block max-w-full">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label="Filtrar por materias"
          onClick={() => {
            setIsOpen((open) => !open);
          }}
          className="relative z-40 inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg py-0.5 text-left text-[17px] font-bold tracking-tight text-[var(--text-primary)] transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]"
        >
          {selectedOptions.length === 1 && selectedOptions[0]?.color ? (
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: selectedOptions[0].color }}
            />
          ) : selectedOptions.length > 1 ? (
            <span aria-hidden="true" className="flex shrink-0 items-center -space-x-1">
              {selectedOptions.slice(0, 3).map((option) => (
                <span
                  key={option.key}
                  className="h-2.5 w-2.5 rounded-full ring-1 ring-[var(--surface-bg)]"
                  style={{ backgroundColor: option.color ?? "var(--brand-primary)" }}
                />
              ))}
            </span>
          ) : null}
          <span className="truncate">{triggerLabel}</span>
          <CaretDown
            weight="bold"
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {isOpen ? (
          <div
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="listbox"
            aria-label="Seleccionar materias"
            aria-multiselectable="true"
            className="absolute top-full left-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-1.5 shadow-xl"
          >
            <div className="space-y-0.5">
              <button
                type="button"
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                role="option"
                aria-selected={isAllOptionActive}
                onClick={() => {
                  onSelectAll();
                  setIsOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                  isAllOptionActive
                    ? "bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]"
                    : "text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                }`}
              >
                <span>Todas las materias</span>
                {isAllOptionActive ? (
                  <Check weight="bold" aria-hidden="true" className="h-4 w-4 shrink-0" />
                ) : null}
              </button>

              {onSelectWeekView ? (
                <button
                  type="button"
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                  role="option"
                  aria-selected={isWeekOptionActive}
                  onClick={() => {
                    onSelectWeekView();
                    setIsOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                    isWeekOptionActive
                      ? "bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                  }`}
                >
                  <span>{weekLabel}</span>
                  {isWeekOptionActive ? (
                    <Check weight="bold" aria-hidden="true" className="h-4 w-4 shrink-0" />
                  ) : null}
                </button>
              ) : null}
            </div>

            {options.length > 0 ? (
              <>
                <div aria-hidden="true" className="my-1 h-px bg-[var(--surface-border)]/70" />
                <div className="max-h-60 space-y-0.5 overflow-y-auto">
                  {options.map((option) => {
                    const isSelected = selectedKeys.includes(option.value);
                    return (
                      <button
                        key={option.key}
                        type="button"
                        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          onToggleKey(option.value);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                          isSelected
                            ? "bg-[var(--brand-primary)]/12 font-semibold text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: option.color ?? "var(--brand-primary)" }}
                          />
                          <span className="truncate">{option.label}</span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                            isSelected
                              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                              : "border-[var(--surface-border)] bg-transparent"
                          }`}
                        >
                          {isSelected ? <Check weight="bold" className="h-3 w-3" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
