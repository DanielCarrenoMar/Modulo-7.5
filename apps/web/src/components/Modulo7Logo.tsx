interface Modulo7LogoProps {
  className?: string;
}

export function Modulo7Logo({ className = "h-8 w-8" }: Modulo7LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="Logo de Módulo 7"
      className={className}
    >
      <rect width="64" height="64" rx="16" className="fill-slate-900 dark:fill-slate-100" />
      <path
        d="M14 45V19h6.2l6.8 13.8L33.8 19H40v26h-5.6V28.7l-5.7 11.4h-3.4l-5.7-11.4V45H14Z"
        className="fill-slate-50 dark:fill-slate-950"
      />
      <path
        d="M42.5 24.4V19H53v4.4L46.4 45h-5.9l6.6-20.6h-4.6Z"
        className="fill-sky-400 dark:fill-sky-600"
      />
    </svg>
  );
}
