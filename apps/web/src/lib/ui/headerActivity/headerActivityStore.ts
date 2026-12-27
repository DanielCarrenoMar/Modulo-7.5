import { useEffect, useRef, useSyncExternalStore } from "react";

export interface HeaderActivityInput {
  /** ID opcional estable; si ya existe una actividad activa con ese ID, se actualiza */
  id?: string;
  /** Título base mostrado en el header (el componente añade "..." al final) */
  title: string;
  /** Detalle opcional truncado junto al título (ej. nombre de archivo o paso actual) */
  detail?: string | null;
  /** Porcentaje 0..100; null/undefined muestra barra indeterminada */
  percent?: number | null;
  /** Muestra u oculta la barra <progress> para esta actividad (default: true) */
  showProgress?: boolean;
  /** Prioridad de visualización si coexisten varias actividades (mayor gana; default: 0) */
  priority?: number;
  /** Grupo opcional para consultar o cancelar actividades de un subsistema (ej. "offline-sync") */
  group?: string | null;
}

export type HeaderActivityPatch = Partial<Omit<HeaderActivityInput, "id">>;

export interface HeaderActivity {
  readonly id: string;
  readonly title: string;
  readonly detail: string | null;
  readonly percent: number | null;
  readonly showProgress: boolean;
  readonly priority: number;
  readonly group: string | null;
  readonly sequence: number;
}

export interface HeaderActivityHandle {
  readonly id: string;
  update: (patch: HeaderActivityPatch) => void;
  finish: () => void;
}

type Listener = () => void;

let activities: HeaderActivity[] = [];
let activeSnapshot: HeaderActivity | null = null;
const groupSnapshotCache = new Map<string, HeaderActivity | null>();
const listeners = new Set<Listener>();
let nextId = 1;
let nextSequence = 1;

function normalizeTitle(raw: string): string {
  return raw.trim();
}

function normalizeDetail(raw: string | null | undefined): string | null {
  if (raw == null) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizePercent(raw: number | null | undefined): number | null {
  if (raw == null || !Number.isFinite(raw)) {
    return null;
  }
  return Math.max(0, Math.min(100, raw));
}

function normalizeGroup(raw: string | null | undefined): string | null {
  if (raw == null) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizePriority(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return 0;
  }
  return raw;
}

/**
 * Formats a header activity title ensuring it always ends with a single "...".
 */
export function formatHeaderActivityTitle(title: string): string {
  const cleaned = title.trim().replace(/\.+$/, "");
  return cleaned.length > 0 ? `${cleaned}...` : "...";
}

function pickTopActivity(items: readonly HeaderActivity[]): HeaderActivity | null {
  let best: HeaderActivity | null = null;
  for (const item of items) {
    if (
      !best ||
      item.priority > best.priority ||
      (item.priority === best.priority && item.sequence > best.sequence)
    ) {
      best = item;
    }
  }
  return best;
}

function notify(): void {
  activeSnapshot = pickTopActivity(activities);
  groupSnapshotCache.clear();
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function createHandle(id: string): HeaderActivityHandle {
  let finished = false;
  return {
    id,
    update(patch) {
      if (finished) {
        return;
      }
      updateHeaderActivity(id, patch);
    },
    finish() {
      if (finished) {
        return;
      }
      finished = true;
      finishHeaderActivity(id);
    },
  };
}

export function startHeaderActivity(input: HeaderActivityInput): HeaderActivityHandle {
  const id = input.id?.trim() || `header-activity-${nextId++}`;
  const existingIndex = activities.findIndex((item) => item.id === id);

  if (existingIndex !== -1) {
    const existing = activities[existingIndex]!;
    const updated: HeaderActivity = {
      ...existing,
      title: normalizeTitle(input.title),
      detail: normalizeDetail(input.detail),
      percent: normalizePercent(input.percent),
      showProgress: input.showProgress ?? existing.showProgress,
      priority: input.priority !== undefined ? normalizePriority(input.priority) : existing.priority,
      group: input.group !== undefined ? normalizeGroup(input.group) : existing.group,
    };
    activities = activities.map((item) => (item.id === id ? updated : item));
    notify();
    return createHandle(id);
  }

  const entry: HeaderActivity = {
    id,
    title: normalizeTitle(input.title),
    detail: normalizeDetail(input.detail),
    percent: normalizePercent(input.percent),
    showProgress: input.showProgress ?? true,
    priority: normalizePriority(input.priority),
    group: normalizeGroup(input.group),
    sequence: nextSequence++,
  };
  activities = [...activities, entry];
  notify();
  return createHandle(id);
}

export function updateHeaderActivity(id: string, patch: HeaderActivityPatch): void {
  let changed = false;
  activities = activities.map((item) => {
    if (item.id !== id) {
      return item;
    }
    const next: HeaderActivity = {
      ...item,
      title: patch.title !== undefined ? normalizeTitle(patch.title) : item.title,
      detail: patch.detail !== undefined ? normalizeDetail(patch.detail) : item.detail,
      percent: patch.percent !== undefined ? normalizePercent(patch.percent) : item.percent,
      showProgress: patch.showProgress !== undefined ? patch.showProgress : item.showProgress,
      priority: patch.priority !== undefined ? normalizePriority(patch.priority) : item.priority,
      group: patch.group !== undefined ? normalizeGroup(patch.group) : item.group,
    };
    if (
      next.title === item.title &&
      next.detail === item.detail &&
      next.percent === item.percent &&
      next.showProgress === item.showProgress &&
      next.priority === item.priority &&
      next.group === item.group
    ) {
      return item;
    }
    changed = true;
    return next;
  });
  if (changed) {
    notify();
  }
}

export function finishHeaderActivity(id: string): void {
  const next = activities.filter((item) => item.id !== id);
  if (next.length === activities.length) {
    return;
  }
  activities = next;
  notify();
}

export function clearHeaderActivities(group?: string): void {
  if (activities.length === 0) {
    return;
  }
  if (group === undefined) {
    activities = [];
    notify();
    return;
  }
  const normalizedGroup = normalizeGroup(group);
  const next = activities.filter((item) => item.group !== normalizedGroup);
  if (next.length === activities.length) {
    return;
  }
  activities = next;
  notify();
}

export async function withHeaderActivity<T>(
  input: HeaderActivityInput,
  task: (handle: HeaderActivityHandle) => Promise<T>,
): Promise<T> {
  const handle = startHeaderActivity(input);
  try {
    return await task(handle);
  } finally {
    handle.finish();
  }
}

export function getActiveHeaderActivity(): HeaderActivity | null {
  return activeSnapshot;
}

export function getHeaderActivityByGroup(group: string): HeaderActivity | null {
  if (groupSnapshotCache.has(group)) {
    return groupSnapshotCache.get(group) ?? null;
  }
  const normalizedGroup = normalizeGroup(group);
  const top = pickTopActivity(activities.filter((item) => item.group === normalizedGroup));
  groupSnapshotCache.set(group, top);
  return top;
}

export function useActiveHeaderActivity(): HeaderActivity | null {
  return useSyncExternalStore(subscribe, getActiveHeaderActivity, () => null);
}

export function useHeaderActivityByGroup(group: string): HeaderActivity | null {
  return useSyncExternalStore(
    subscribe,
    () => getHeaderActivityByGroup(group),
    () => null,
  );
}

/**
 * Declarative hook for React components to publish a header activity while mounted.
 */
export function useHeaderActivity(input: HeaderActivityInput | null): void {
  const handleRef = useRef<HeaderActivityHandle | null>(null);
  const active = input !== null;
  const id = input?.id;
  const title = input?.title ?? "";
  const detail = input?.detail ?? null;
  const percent = input?.percent ?? null;
  const showProgress = input?.showProgress ?? true;
  const priority = input?.priority;
  const group = input?.group ?? null;

  useEffect(() => {
    if (!active) {
      if (handleRef.current) {
        handleRef.current.finish();
        handleRef.current = null;
      }
      return;
    }

    if (!handleRef.current) {
      handleRef.current = startHeaderActivity({
        id,
        title,
        detail,
        percent,
        showProgress,
        priority,
        group,
      });
    } else {
      handleRef.current.update({
        title,
        detail,
        percent,
        showProgress,
        priority,
        group,
      });
    }
  }, [active, id, title, detail, percent, showProgress, priority, group]);

  useEffect(() => {
    return () => {
      if (handleRef.current) {
        handleRef.current.finish();
        handleRef.current = null;
      }
    };
  }, []);
}
