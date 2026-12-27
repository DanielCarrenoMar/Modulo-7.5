import {
  Car,
  Clock,
  Flag,
  Hamburger,
  Hash,
  Lightbulb,
  MagnifyingGlass,
  PawPrint,
  Smiley,
  SoccerBall,
  X,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";

interface RawEmojiEntry {
  emoji: string;
  name: string;
  slug: string;
}

interface RawEmojiGroup {
  name: string;
  emojis: RawEmojiEntry[];
}

export interface EmojiItem {
  emoji: string;
  name: string;
  searchText: string;
}

interface CategoryDefinition {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  sourceGroups: readonly string[];
}

interface LoadedCategory {
  id: string;
  label: string;
  emojis: EmojiItem[];
}

interface LoadedEmojiData {
  categories: LoadedCategory[];
  allEmojis: EmojiItem[];
  byChar: Map<string, EmojiItem>;
}

type VirtualItem =
  | {
      type: "header";
      key: string;
      label: string;
      categoryId: string;
      offsetTop: number;
      height: number;
    }
  | {
      type: "row";
      key: string;
      emojis: EmojiItem[];
      isRecent?: boolean;
      offsetTop: number;
      height: number;
    };

const CATEGORY_DEFINITIONS: readonly CategoryDefinition[] = [
  {
    id: "smileys-people",
    label: "Emoticonos y personas",
    icon: Smiley,
    sourceGroups: ["Smileys & Emotion", "People & Body"],
  },
  {
    id: "animals-nature",
    label: "Animales y naturaleza",
    icon: PawPrint,
    sourceGroups: ["Animals & Nature"],
  },
  {
    id: "food-drink",
    label: "Comida y bebida",
    icon: Hamburger,
    sourceGroups: ["Food & Drink"],
  },
  {
    id: "activities",
    label: "Actividades",
    icon: SoccerBall,
    sourceGroups: ["Activities"],
  },
  {
    id: "travel-places",
    label: "Viajes y lugares",
    icon: Car,
    sourceGroups: ["Travel & Places"],
  },
  {
    id: "objects",
    label: "Objetos",
    icon: Lightbulb,
    sourceGroups: ["Objects"],
  },
  {
    id: "symbols",
    label: "Símbolos",
    icon: Hash,
    sourceGroups: ["Symbols"],
  },
  {
    id: "flags",
    label: "Banderas",
    icon: Flag,
    sourceGroups: ["Flags"],
  },
];

const COLUMNS = 8;
const HEADER_HEIGHT = 28;
const ROW_HEIGHT = 38;
const DEFAULT_VIEWPORT_HEIGHT = 330;
const OVERSCAN_PX = 160;
const RECENT_EMOJIS_STORAGE_KEY = "modulo7.chat.recentEmojis";
const MAX_RECENT_EMOJIS = 24;

let cachedEmojiData: LoadedEmojiData | null = null;
let emojiDataPromise: Promise<LoadedEmojiData> | null = null;

function toEmojiItems(entries: RawEmojiEntry[]): EmojiItem[] {
  return entries.map((entry) => ({
    emoji: entry.emoji,
    name: entry.name,
    searchText: `${entry.name} ${entry.slug.replace(/_/g, " ")} ${entry.emoji}`.toLowerCase(),
  }));
}

async function loadEmojiData(): Promise<LoadedEmojiData> {
  if (cachedEmojiData) return cachedEmojiData;
  if (!emojiDataPromise) {
    emojiDataPromise = import("unicode-emoji-json/data-by-group.json").then((mod) => {
      const rawGroups = (mod.default ?? mod) as RawEmojiGroup[];
      const groupMap = new Map<string, EmojiItem[]>(
        rawGroups.map((group) => [group.name, toEmojiItems(group.emojis)]),
      );

      const categories: LoadedCategory[] = CATEGORY_DEFINITIONS.map((def) => ({
        id: def.id,
        label: def.label,
        emojis: def.sourceGroups.flatMap((groupName) => groupMap.get(groupName) ?? []),
      }));

      const allEmojis = categories.flatMap((category) => category.emojis);
      const byChar = new Map<string, EmojiItem>(allEmojis.map((item) => [item.emoji, item]));

      cachedEmojiData = { categories, allEmojis, byChar };
      return cachedEmojiData;
    });
  }
  return emojiDataPromise;
}

function loadRecentEmojis(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_EMOJIS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

function saveRecentEmoji(emoji: string, current: string[]): string[] {
  const next = [emoji, ...current.filter((item) => item !== emoji)].slice(0, MAX_RECENT_EMOJIS);
  try {
    window.localStorage.setItem(RECENT_EMOJIS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode errors
  }
  return next;
}

function appendSectionToVirtualList(
  items: VirtualItem[],
  categoryId: string,
  label: string,
  emojis: EmojiItem[],
  startOffset: number,
  isRecent?: boolean,
): number {
  let offset = startOffset;
  items.push({
    type: "header",
    key: `header-${categoryId}`,
    label,
    categoryId,
    offsetTop: offset,
    height: HEADER_HEIGHT,
  });
  offset += HEADER_HEIGHT;

  for (let i = 0; i < emojis.length; i += COLUMNS) {
    items.push({
      type: "row",
      key: `row-${categoryId}-${i}`,
      emojis: emojis.slice(i, i + COLUMNS),
      isRecent,
      offsetTop: offset,
      height: ROW_HEIGHT,
    });
    offset += ROW_HEIGHT;
  }
  return offset;
}

export interface EmojiPickerProps {
  onSelectEmoji: (emoji: string) => void;
}

export function EmojiPicker({ onSelectEmoji }: EmojiPickerProps) {
  const [emojiData, setEmojiData] = useState<LoadedEmojiData | null>(() => cachedEmojiData);
  const [search, setSearch] = useState("");
  const [activeSectionId, setActiveSectionId] = useState<string>("smileys-people");
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => loadRecentEmojis());
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    if (!emojiData) {
      void loadEmojiData().then((loaded) => {
        if (active) setEmojiData(loaded);
      });
    }
    return () => {
      active = false;
    };
  }, [emojiData]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (el.clientHeight > 0) {
      setViewportHeight(el.clientHeight);
    }
  }, [emojiData]);

  const normalizedQuery = search.trim().toLowerCase();

  const recentItems = useMemo(() => {
    const byChar = emojiData?.byChar;
    return recentEmojis.map(
      (char) =>
        byChar?.get(char) ?? {
          emoji: char,
          name: char,
          searchText: char,
        },
    );
  }, [recentEmojis, emojiData]);

  const searchResults = useMemo(() => {
    if (!normalizedQuery || !emojiData) return [];
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    return emojiData.allEmojis.filter((item) =>
      terms.every((term) => item.searchText.includes(term)),
    );
  }, [normalizedQuery, emojiData]);

  const { virtualItems, totalHeight, categoryOffsets } = useMemo(() => {
    if (!emojiData) {
      return {
        virtualItems: [] as VirtualItem[],
        totalHeight: 0,
        categoryOffsets: {} as Record<string, number>,
      };
    }

    const items: VirtualItem[] = [];
    const offsets: Record<string, number> = {};
    let offset = 0;

    if (normalizedQuery) {
      if (searchResults.length > 0) {
        offset = appendSectionToVirtualList(
          items,
          "search",
          `Resultados (${searchResults.length})`,
          searchResults,
          offset,
        );
      }
      return { virtualItems: items, totalHeight: offset, categoryOffsets: offsets };
    }

    if (recentItems.length > 0) {
      offsets.recent = offset;
      offset = appendSectionToVirtualList(
        items,
        "recent",
        "Usados recientemente",
        recentItems,
        offset,
        true,
      );
    }

    for (const category of emojiData.categories) {
      offsets[category.id] = offset;
      offset = appendSectionToVirtualList(
        items,
        category.id,
        category.label,
        category.emojis,
        offset,
      );
    }

    return { virtualItems: items, totalHeight: offset, categoryOffsets: offsets };
  }, [emojiData, normalizedQuery, searchResults, recentItems]);

  const visibleItems = useMemo(() => {
    const startPx = Math.max(0, scrollTop - OVERSCAN_PX);
    const endPx = scrollTop + viewportHeight + OVERSCAN_PX;
    return virtualItems.filter(
      (item) => item.offsetTop + item.height >= startPx && item.offsetTop <= endPx,
    );
  }, [virtualItems, scrollTop, viewportHeight]);

  function handleSelect(emoji: string) {
    setRecentEmojis((prev) => saveRecentEmoji(emoji, prev));
    onSelectEmoji(emoji);
  }

  function handleScroll(nextScrollTop: number) {
    setScrollTop(nextScrollTop);
    if (normalizedQuery) return;

    const threshold = nextScrollTop + 12;
    let current = "smileys-people";
    for (const [id, offset] of Object.entries(categoryOffsets)) {
      if (offset <= threshold) {
        current = id;
      }
    }
    if (current !== activeSectionId) {
      setActiveSectionId(current);
    }
  }

  function scrollToSection(sectionId: string) {
    setSearch("");
    setActiveSectionId(sectionId);
    const targetOffset = categoryOffsets[sectionId] ?? 0;
    setScrollTop(targetOffset);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = targetOffset;
    }
  }

  return (
    <dialog
      open
      aria-label="Selector de emojis"
      className="Menu SymbolMenu bubble menu-container right bottom absolute right-0 bottom-full left-auto z-30 m-0 mb-2 flex h-[390px] w-[352px] max-w-[calc(100vw-1.5rem)] origin-bottom-right flex-col overflow-hidden rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-0 text-[var(--text-primary)] shadow-xl"
    >
      {/* Telegram-style header with category tabs */}
      <div className="EmojiPicker-header flex shrink-0 items-center gap-1 border-b border-[var(--surface-border)] bg-[var(--surface-card)] px-2 py-1.5">
        {recentItems.length > 0 ? (
          <button
            type="button"
            onClick={() => scrollToSection("recent")}
            aria-label="Recientes"
            title="Usados recientemente"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
              activeSectionId === "recent" && !normalizedQuery
                ? "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Clock aria-hidden className="h-4.5 w-4.5" />
          </button>
        ) : null}

        <div className="flex min-w-0 flex-1 items-center justify-between gap-0.5 rounded-full bg-[var(--surface-elevated)]/70 p-0.5">
          {CATEGORY_DEFINITIONS.map((category) => {
            const Icon = category.icon;
            const isActive = activeSectionId === category.id && !normalizedQuery;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => scrollToSection(category.id)}
                aria-label={category.label}
                title={category.label}
                className={`inline-flex h-7 flex-1 items-center justify-center rounded-full transition ${
                  isActive
                    ? "bg-[var(--brand-primary-soft)] text-[var(--brand-primary)] shadow-xs"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-card)]/70 hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon aria-hidden className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Main scrollable body with sticky search bar + virtualized emoji rows */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientHeight > 0 && el.clientHeight !== viewportHeight) {
            setViewportHeight(el.clientHeight);
          }
          handleScroll(el.scrollTop);
        }}
        className="EmojiPicker-main custom-scroll flex-1 overflow-y-auto px-2.5 pb-2.5"
      >
        {/* Search input */}
        <div className="sticky top-0 z-10 bg-[var(--surface-card)] pt-2 pb-1.5">
          <div className="relative flex items-center">
            <MagnifyingGlass
              weight="fill"
              aria-hidden="true"
              className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-secondary)]"
            />
            <input
              type="text"
              dir="auto"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setScrollTop(0);
                if (scrollContainerRef.current) {
                  scrollContainerRef.current.scrollTop = 0;
                }
              }}
              placeholder="Buscar emoji..."
              aria-label="Buscar emoji"
              className="h-8.5 w-full rounded-full border border-[var(--surface-border)] bg-[var(--surface-elevated)]/80 pr-8 pl-8.5 text-xs text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-secondary)] focus:border-[var(--brand-primary)] focus:bg-[var(--surface-bg)]"
            />
            {search.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setScrollTop(0);
                  if (scrollContainerRef.current) {
                    scrollContainerRef.current.scrollTop = 0;
                  }
                }}
                aria-label="Limpiar búsqueda"
                title="Limpiar"
                className="absolute right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-secondary)] transition hover:bg-[var(--surface-border)]/50 hover:text-[var(--text-primary)]"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Loading, empty search, or virtualized emoji list */}
        {!emojiData ? (
          <div className="flex h-48 items-center justify-center text-xs text-[var(--text-secondary)]">
            Cargando emojis...
          </div>
        ) : normalizedQuery && searchResults.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
            No se encontraron emojis para "{search.trim()}"
          </p>
        ) : (
          <div className="relative w-full" style={{ height: totalHeight }}>
            {visibleItems.map((item) =>
              item.type === "header" ? (
                <div
                  key={item.key}
                  style={{ top: item.offsetTop, height: item.height }}
                  className="symbol-set-header absolute right-0 left-0 flex items-center px-1"
                >
                  <p className="symbol-set-name text-xs font-semibold text-[var(--text-secondary)]">
                    {item.label}
                  </p>
                </div>
              ) : (
                <div
                  key={item.key}
                  style={{ top: item.offsetTop, height: item.height }}
                  className="absolute right-0 left-0 grid grid-cols-8 gap-0.5"
                >
                  {item.emojis.map((emojiItem) => (
                    <button
                      key={`${item.key}-${emojiItem.emoji}`}
                      type="button"
                      title={emojiItem.name}
                      aria-label={item.isRecent ? `Reciente ${emojiItem.name}` : undefined}
                      onClick={() => handleSelect(emojiItem.emoji)}
                      className="EmojiButton flex h-9 w-full items-center justify-center rounded-lg text-[22px] leading-none transition hover:bg-[var(--surface-elevated)] active:scale-95"
                    >
                      {emojiItem.emoji}
                    </button>
                  ))}
                </div>
              ),
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
