import type { CalendarDeadlineEvent } from "@modulo7/shared";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePat } from "../../lib/storage/preferences.ts";
import { commitCalendarEventDeletion } from "./useCalendarEvents.ts";

const UNDO_TIMEOUT_MS = 5000;

interface PendingDeletion {
  event: CalendarDeadlineEvent;
  token: string;
}

interface CalendarUndoContextValue {
  pendingDeletion: CalendarDeadlineEvent | null;
  pendingDeletionUids: ReadonlySet<string>;
  requestDeleteEvent: (event: CalendarDeadlineEvent) => void;
  undoDelete: () => void;
}

const CalendarUndoContext = createContext<CalendarUndoContextValue | null>(null);

export function CalendarUndoProvider({ children }: { children: ReactNode }) {
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletion | null>(null);
  const pendingRef = useRef<PendingDeletion | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flushPending = useCallback(() => {
    clearTimer();
    const current = pendingRef.current;
    if (!current) {
      return;
    }
    pendingRef.current = null;
    setPendingDeletion(null);
    void commitCalendarEventDeletion(current.event.uid, current.token, queryClient);
  }, [clearTimer, queryClient]);

  const requestDeleteEvent = useCallback(
    (event: CalendarDeadlineEvent) => {
      if (pendingRef.current) {
        flushPending();
      }
      const next: PendingDeletion = { event, token };
      pendingRef.current = next;
      setPendingDeletion(next);
      clearTimer();
      timerRef.current = setTimeout(() => {
        flushPending();
      }, UNDO_TIMEOUT_MS);
    },
    [clearTimer, flushPending, token],
  );

  const undoDelete = useCallback(() => {
    clearTimer();
    pendingRef.current = null;
    setPendingDeletion(null);
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      clearTimer();
      const current = pendingRef.current;
      if (current) {
        pendingRef.current = null;
        void commitCalendarEventDeletion(current.event.uid, current.token, queryClient);
      }
    };
  }, [clearTimer, queryClient]);

  const pendingDeletionUids = useMemo(() => {
    const set = new Set<string>();
    if (pendingDeletion) {
      set.add(pendingDeletion.event.uid);
    }
    return set;
  }, [pendingDeletion]);

  const value = useMemo<CalendarUndoContextValue>(
    () => ({
      pendingDeletion: pendingDeletion?.event ?? null,
      pendingDeletionUids,
      requestDeleteEvent,
      undoDelete,
    }),
    [pendingDeletion, pendingDeletionUids, requestDeleteEvent, undoDelete],
  );

  return (
    <CalendarUndoContext value={value}>
      {children}
      {pendingDeletion ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6 lg:pl-64 xl:pl-72"
        >
          <div className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-4 py-3 shadow-lg">
            <p className="truncate text-xs font-medium text-[var(--text-primary)]">
              Eliminado:{" "}
              <span className="font-semibold">{pendingDeletion.event.title}</span>
            </p>
            <button
              type="button"
              onClick={undoDelete}
              className="shrink-0 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)]"
            >
              Deshacer
            </button>
          </div>
        </div>
      ) : null}
    </CalendarUndoContext>
  );
}

export function useCalendarUndo(): CalendarUndoContextValue {
  const context = useContext(CalendarUndoContext);
  if (!context) {
    throw new Error("useCalendarUndo must be used within a CalendarUndoProvider");
  }
  return context;
}
