import { useState } from "react";
import {
  Alpha,
  Wheel,
  hexToHsva,
  hsvaToHex,
  hsvaToRgba,
  rgbaToHsva,
  type HsvaColor,
  type PointerProps,
} from "@uiw/react-color";
import { BottomSheetDialog } from "../../../../component/BottomSheetDialog.tsx";

export interface PaletteColorPickerModalProps {
  isOpen: boolean;
  label: string;
  initialColor: string;
  defaultColor: string;
  onCancel: () => void;
  onSave: (hexColor: string) => void;
}

function safeHexToHsva(hex: string): HsvaColor {
  try {
    return { ...hexToHsva(hex), a: 1 };
  } catch {
    return { h: 215, s: 69, v: 65, a: 1 };
  }
}

function clampByte(value: number): number {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.max(0, Math.min(255, Math.round(value)));
}

function SliderThumb({ left, top }: PointerProps) {
  return (
    <div
      style={{
        position: "absolute",
        left: left ?? "50%",
        top: top ?? 0,
        transform: "translate(-50%, -50%)",
      }}
      className="pointer-events-none h-5 w-5 rounded-full border-2 border-white bg-neutral-950 shadow-md"
    />
  );
}

export function PaletteColorPickerModal({
  isOpen,
  label,
  initialColor,
  defaultColor,
  onCancel,
  onSave,
}: PaletteColorPickerModalProps) {
  const [hsva, setHsva] = useState<HsvaColor>(() => safeHexToHsva(initialColor));

  if (!isOpen) {
    return null;
  }

  const rgba = hsvaToRgba(hsva);

  function updateChannel(channel: "r" | "g" | "b", rawValue: string) {
    const parsed = rawValue === "" ? 0 : Number.parseInt(rawValue, 10);
    const clamped = clampByte(parsed);
    const nextRgba = {
      r: channel === "r" ? clamped : clampByte(rgba.r),
      g: channel === "g" ? clamped : clampByte(rgba.g),
      b: channel === "b" ? clamped : clampByte(rgba.b),
      a: 1,
    };
    setHsva(rgbaToHsva(nextRgba));
  }

  function handleSave() {
    onSave(hsvaToHex({ ...hsva, a: 1 }));
  }

  function handleResetDefault() {
    setHsva(safeHexToHsva(defaultColor));
  }

  const rgbFields: ReadonlyArray<{
    key: "r" | "g" | "b";
    ariaLabel: string;
    value: number;
  }> = [
    { key: "r", ariaLabel: "Rojo (R)", value: clampByte(rgba.r) },
    { key: "g", ariaLabel: "Verde (G)", value: clampByte(rgba.g) },
    { key: "b", ariaLabel: "Azul (B)", value: clampByte(rgba.b) },
  ];

  return (
    <BottomSheetDialog
      isOpen={isOpen}
      ariaLabel={`Selector de color para ${label}`}
      closeAriaLabel="Cerrar selector de color"
      onClose={onCancel}
      className="touch-none"
    >
      <div className="px-6 pt-2 text-center">
        <p className="text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
          {label}
        </p>
      </div>

      <div className="flex items-center gap-3 px-6 pt-3 pb-4">
        <div
          aria-label="Color seleccionado"
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
          role="img"
          className="h-9 w-9 shrink-0 rounded-lg border border-[var(--surface-border)] shadow-inner"
          style={{
            backgroundColor: `rgb(${clampByte(rgba.r)}, ${clampByte(rgba.g)}, ${clampByte(rgba.b)})`,
          }}
        />
        <div className="grid flex-1 grid-cols-3 gap-3">
          {rgbFields.map((field) => (
            <input
              key={field.key}
              type="number"
              min={0}
              max={255}
              inputMode="numeric"
              aria-label={field.ariaLabel}
              value={field.value}
              onChange={(event) => {
                updateChannel(field.key, event.target.value);
              }}
              className="w-full border-b border-[var(--surface-border)] bg-transparent pb-1.5 text-center text-base font-medium tabular-nums text-[var(--text-primary)] outline-none transition focus:border-[var(--brand-primary)]"
            />
          ))}
        </div>
      </div>

      <div
        data-sheet-drag-ignore="true"
        className="flex touch-none items-center justify-center gap-5 px-5 py-3"
      >
        <Wheel
          color={hsva}
          width={220}
          height={220}
          style={{ touchAction: "none" }}
          onChange={(color) => {
            setHsva((prev) => ({
              ...color.hsva,
              v: prev.v,
              a: prev.a,
            }));
          }}
        />

        <Alpha
          aria-label="Brillo"
          hsva={{ ...hsva, a: hsva.v / 100 }}
          direction="vertical"
          width={10}
          height={220}
          radius={999}
          background={`linear-gradient(to bottom, ${hsvaToHex({ ...hsva, v: 100, a: 1 })}, rgb(0, 0, 0))`}
          innerProps={{ style: { touchAction: "none" } }}
          pointer={SliderThumb}
          onChange={(newBrightness) => {
            setHsva((prev) => ({ ...prev, v: newBrightness.a * 100 }));
          }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-[var(--surface-border)] px-5 py-3.5">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg px-2 py-1 text-xs font-semibold tracking-wide text-[var(--brand-secondary)] uppercase transition hover:bg-[var(--surface-elevated)]"
        >
          Cancelar
        </button>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={handleResetDefault}
            className="rounded-lg px-2 py-1 text-xs font-semibold tracking-wide text-[var(--brand-secondary)] uppercase transition hover:bg-[var(--surface-elevated)]"
          >
            Por defecto
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg px-2 py-1 text-xs font-semibold tracking-wide text-[var(--brand-secondary)] uppercase transition hover:bg-[var(--surface-elevated)]"
          >
            Guardar
          </button>
        </div>
      </div>
    </BottomSheetDialog>
  );
}
