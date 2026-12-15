import { clearToasts, dismissToast, toast, useToastStore, type ToastItem } from "./toastStore.ts";

export interface UseToastResult {
  toasts: readonly ToastItem[];
  toast: typeof toast;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

/**
 * Subscribes to the global toast queue and returns helpers to emit or dismiss notifications.
 */
export function useToast(): UseToastResult {
  const toasts = useToastStore();
  return {
    toasts,
    toast,
    dismissToast,
    clearToasts,
  };
}
