import { useSyncExternalStore } from "react";

export type ToastVariant = "error" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  id?: string;
  title?: string;
  variant?: ToastVariant;
  durationMs?: number;
  action?: ToastAction;
}

export interface ToastInput extends ToastOptions {
  message: string;
}

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title?: string;
  message: string;
  durationMs: number;
  action?: ToastAction;
  createdAt: number;
}

const DEFAULT_DURATION_MS = 5000;
const MAX_VISIBLE_TOASTS = 3;

let nextSequence = 0;
let toasts: readonly ToastItem[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function clearTimer(id: string): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

function scheduleAutoDismiss(item: ToastItem): void {
  clearTimer(item.id);
  if (item.durationMs <= 0) {
    return;
  }
  const timer = setTimeout(() => {
    dismissToast(item.id);
  }, item.durationMs);
  timers.set(item.id, timer);
}

/**
 * Normalizes an unknown thrown value into a user-facing error message.
 */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return error.trim();
  }
  return fallback;
}

/**
 * Shows a toast notification, deduplicating active items with the same id or (variant, message)
 * and capping the visible stack to MAX_VISIBLE_TOASTS.
 */
export function showToast(input: ToastInput): string {
  const message = input.message.trim();
  if (message.length === 0) {
    return "";
  }

  const variant: ToastVariant = input.variant ?? "error";
  const durationMs = input.durationMs ?? DEFAULT_DURATION_MS;
  const now = Date.now();

  const existing = toasts.find(
    (item) =>
      (input.id !== undefined && item.id === input.id) ||
      (item.variant === variant && item.message === message),
  );

  if (existing) {
    const updated: ToastItem = {
      ...existing,
      title: input.title ?? existing.title,
      durationMs,
      action: input.action ?? existing.action,
      createdAt: now,
    };
    toasts = toasts.map((item) => (item.id === existing.id ? updated : item));
    scheduleAutoDismiss(updated);
    notify();
    return existing.id;
  }

  nextSequence += 1;
  const id = input.id ?? `toast-${now}-${nextSequence}`;
  const item: ToastItem = {
    id,
    variant,
    title: input.title,
    message,
    durationMs,
    action: input.action,
    createdAt: now,
  };

  let nextList = [...toasts, item];
  while (nextList.length > MAX_VISIBLE_TOASTS) {
    const evicted = nextList.shift();
    if (evicted) {
      clearTimer(evicted.id);
    }
  }

  toasts = nextList;
  scheduleAutoDismiss(item);
  notify();
  return id;
}

export function dismissToast(id: string): void {
  clearTimer(id);
  const next = toasts.filter((item) => item.id !== id);
  if (next.length === toasts.length) {
    return;
  }
  toasts = next;
  notify();
}

export function pauseToastTimer(id: string): void {
  clearTimer(id);
}

export function resumeToastTimer(id: string): void {
  const item = toasts.find((entry) => entry.id === id);
  if (item) {
    scheduleAutoDismiss(item);
  }
}

export function clearToasts(): void {
  for (const id of timers.keys()) {
    clearTimer(id);
  }
  if (toasts.length === 0) {
    return;
  }
  toasts = [];
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): readonly ToastItem[] {
  return toasts;
}

export const toast = {
  show: showToast,
  error: (message: string, options?: Omit<ToastOptions, "variant">) =>
    showToast({ ...options, message, variant: "error" }),
  info: (message: string, options?: Omit<ToastOptions, "variant">) =>
    showToast({ ...options, message, variant: "info" }),
  dismiss: dismissToast,
  clear: clearToasts,
};

export function useToastStore(): readonly ToastItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
