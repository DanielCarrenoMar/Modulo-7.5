import { Info, WarningCircle, X, type Icon } from "@phosphor-icons/react";
import { useEffect } from "react";
import {
  dismissToast,
  pauseToastTimer,
  resumeToastTimer,
  useToastStore,
  type ToastItem,
  type ToastVariant,
} from "../../lib/ui/toast/toastStore.ts";

interface VariantStyle {
  icon: Icon;
  containerClass: string;
  iconWrapperClass: string;
  titleClass: string;
  actionClass: string;
}

const VARIANT_STYLES: Record<ToastVariant, VariantStyle> = {
  error: {
    icon: WarningCircle,
    containerClass:
      "border-[var(--danger-border)] bg-[var(--surface-card)] text-[var(--text-primary)]",
    iconWrapperClass: "bg-[var(--danger-soft)] text-[var(--danger)]",
    titleClass: "text-[var(--danger)]",
    actionClass: "bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger-border)]/40",
  },
  info: {
    icon: Info,
    containerClass:
      "border-[var(--brand-secondary-border)] bg-[var(--surface-card)] text-[var(--text-primary)]",
    iconWrapperClass: "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]",
    titleClass: "text-[var(--brand-secondary)]",
    actionClass: "bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)] hover:opacity-85",
  },
};

function ToastCard({ item }: { item: ToastItem }) {
  const style = VARIANT_STYLES[item.variant];
  const IconComponent = style.icon;
  const isAssertive = item.variant === "error";

  return (
    <div
      role={isAssertive ? "alert" : "status"}
      aria-live={isAssertive ? "assertive" : "polite"}
      aria-atomic="true"
      data-toast-variant={item.variant}
      onMouseEnter={() => pauseToastTimer(item.id)}
      onMouseLeave={() => resumeToastTimer(item.id)}
      onFocus={() => pauseToastTimer(item.id)}
      onBlur={() => resumeToastTimer(item.id)}
      className={`modulo7-toast-enter pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border p-3.5 shadow-lg backdrop-blur-md lg:max-w-sm ${style.containerClass}`}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${style.iconWrapperClass}`}
      >
        <IconComponent weight="fill" className="h-4 w-4" />
      </span>

      <div className="flex min-h-7 min-w-0 flex-1 flex-col justify-center gap-1">
        {item.title ? (
          <p className={`text-xs font-bold leading-snug ${style.titleClass}`}>{item.title}</p>
        ) : null}
        <p className="text-xs leading-snug font-medium text-[var(--text-primary)] break-words">
          {item.message}
        </p>
        {item.action ? (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                item.action?.onClick();
                dismissToast(item.id);
              }}
              className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-semibold transition ${style.actionClass}`}
            >
              {item.action.label}
            </button>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        aria-label="Cerrar mensaje"
        onClick={() => dismissToast(item.id)}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
      >
        <X weight="bold" aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}

/**
 * Global responsive toast container:
 * - Mobile (< lg): top-center respecting safe-area-inset-top, avoiding BottomNav & virtual keyboards.
 * - Desktop (>= lg): bottom-right corner, stacked upward away from sidebar & top header actions.
 */
export function ToastViewport() {
  const toasts = useToastStore();

  useEffect(() => {
    if (toasts.length === 0) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const latest = toasts[toasts.length - 1];
        if (latest) {
          dismissToast(latest.id);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [toasts]);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Notificaciones"
      data-testid="toast-viewport"
      className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex flex-col items-center gap-2 px-4 lg:inset-x-auto lg:top-auto lg:right-6 lg:bottom-6 lg:w-full lg:max-w-sm lg:items-end lg:px-0"
    >
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </section>
  );
}
