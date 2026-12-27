interface GraderLogoProps {
  className?: string;
  variant?: "solid" | "outline";
}

/**
 * Birrete monocromático de Grader (`currentColor`).
 * Usa `variant="outline"` para iconos clickeables (ej. filas de Ajustes)
 * y `variant="solid"` para usos no clickeables (ej. cabeceras).
 */
export function GraderLogo({ className = "h-5 w-5", variant = "solid" }: GraderLogoProps) {
  if (variant === "outline") {
    return (
      <svg
        viewBox="28 115 459 274"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={className}
      >
        {/* Borla lateral */}
        <path
          d="M66.92 253.98V294.29"
          stroke="currentColor"
          strokeWidth="26"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M48.18 294.3h38.7v64.12L67.54 339.06 48.18 358.42Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="22"
          strokeLinejoin="round"
        />
        {/* Banda inferior del birrete */}
        <path
          d="M392.67 279.79v52.22c-87.24 59.63-193.13 59.39-278.1 0v-53.83l136.19 67.72Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="26"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Copa superior del birrete */}
        <path
          d="M87.62 160.7 253.26 133.43 466.76 239.72 250.76 345.9 44.57 237.25 140.81 188.71Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="26"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="32 117 451 270"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      {/* Borla lateral */}
      <path
        d="M66.92 253.98V294.29"
        stroke="currentColor"
        strokeWidth="24"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M48.18 294.3h38.7v64.12L67.54 339.06 48.18 358.42Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="12"
        strokeLinejoin="round"
      />
      {/* Banda inferior del birrete */}
      <path
        d="M392.67 279.79v52.22c-87.24 59.63-193.13 59.39-278.1 0v-53.83l136.19 67.72Z"
        fill="currentColor"
      />
      {/* Copa superior del birrete (silueta unificada con la visera) */}
      <path
        d="M87.62 160.7 253.26 133.43 466.76 239.72 250.76 345.9 44.57 237.25 140.81 188.71Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
