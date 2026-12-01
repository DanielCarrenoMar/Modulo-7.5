interface Modulo7LogoProps {
  className?: string;
}

export function Modulo7Logo({
  className = "h-8 w-8",
}: Modulo7LogoProps) {
  return (
    <img
      src="/logo-ucab3.png"
      alt="Logo de modulo 7.5"
      className={`${className} object-contain`}
    />
  );
}
