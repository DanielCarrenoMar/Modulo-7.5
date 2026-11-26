interface Modulo7LogoProps {
  className?: string;
}

export function Modulo7Logo({ className = "h-8 w-8" }: Modulo7LogoProps) {
  return (
    <img
      src="/logo.svg"
      alt="Logo de modulo 7.5"
      className={`${className} object-contain invert dark:invert-0`}
    />
  );
}
