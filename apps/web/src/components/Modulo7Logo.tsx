interface Modulo7LogoProps {
  className?: string;
}

export function Modulo7Logo({ className = "h-8 w-8" }: Modulo7LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 850 850"
      role="img"
      aria-label="Logo de modulo 7.5"
      className={`${className} text-[var(--text-primary)]`}
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="m176.04 95.33l102.7 154.33v351.24l-102.7 154.31v94.99h-29.7v-97.03l-101.34-152.27v-351.24l101.34-152.29v-97.37h29.7zm264.09 1.03l102 153.29v351.24l-102 153.28v96.03h-29.7v-96.03l-102-153.28v-351.24l102-153.31v-96.34h29.7zm263.36-0.07l102.02 153.36v351.24l-102.02 153.33v95.97h-29.7v-96.07l-102-153.23v-351.24l102-153.26v-96.4h29.7z"
      />
    </svg>
  );
}
