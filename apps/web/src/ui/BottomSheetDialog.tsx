import type { ReactNode } from "react";

export interface BottomSheetDialogProps {
  isOpen: boolean;
  ariaLabel: string;
  closeAriaLabel?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}

/** Shared bottom-sheet modal dialog (slides from bottom on mobile, centered on sm+). */
export function BottomSheetDialog({
  isOpen,
  ariaLabel,
  closeAriaLabel = "Cerrar",
  onClose,
  className = "",
  children,
}: BottomSheetDialogProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <dialog
      open
      aria-modal="true"
      aria-label={ariaLabel}
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-end justify-center border-0 bg-transparent p-0 sm:items-center sm:p-4"
    >
      <button
        type="button"
        aria-label={closeAriaLabel}
        onClick={onClose}
        className="fixed inset-0 bg-black/45"
      />
      <div
        className={`relative z-10 w-full max-w-md rounded-t-3xl bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl sm:rounded-3xl ${className}`.trim()}
      >
        {children}
      </div>
    </dialog>
  );
}
