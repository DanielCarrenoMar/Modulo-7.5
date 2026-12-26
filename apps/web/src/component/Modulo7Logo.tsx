import { useId } from "react";

interface Modulo7LogoProps {
  className?: string;
  seasonal?: boolean;
}

export function isChristmasSeason(date = new Date()): boolean {
  const month = date.getMonth();
  const day = date.getDate();
  return (month === 11 && day >= 1) || (month === 0 && day <= 6);
}

const logoMaskStyle = {
  WebkitMaskImage: "url(/logo.svg)",
  maskImage: "url(/logo.svg)",
  WebkitMaskSize: "contain",
  maskSize: "contain",
  WebkitMaskRepeat: "no-repeat",
  maskRepeat: "no-repeat",
  WebkitMaskPosition: "center",
  maskPosition: "center",
} as const;

export function Modulo7Logo({
  className = "h-8 w-8 text-[var(--text-primary)]",
  seasonal = true,
}: Modulo7LogoProps) {
  const idPrefix = useId().replace(/:/g, "");

  if (!seasonal || !isChristmasSeason()) {
    return (
      <span
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label="Logo de Módulo 7.5"
        className={`inline-block bg-current ${className}`}
        style={logoMaskStyle}
      />
    );
  }

  const hatRedId = `${idPrefix}-hat-red`;
  const hatFurId = `${idPrefix}-hat-fur`;
  const hatPomId = `${idPrefix}-hat-pom`;

  return (
    <span
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="img"
      aria-label="Logo de Módulo 7.5"
      className={`relative inline-block ${className}`}
    >
      <span
        aria-hidden="true"
        className="absolute bg-current"
        style={{
          ...logoMaskStyle,
          left: "12%",
          top: "23.294%",
          width: "76%",
          height: "76%",
        }}
      />
      <svg
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 850 850"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id={hatRedId} x1="25%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stopColor="#ef233c" />
            <stop offset="55%" stopColor="#d90429" />
            <stop offset="100%" stopColor="#9b0a1f" />
          </linearGradient>
          <linearGradient id={hatFurId} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="72%" stopColor="#f4f7fb" />
            <stop offset="100%" stopColor="#dce4f0" />
          </linearGradient>
          <radialGradient id={hatPomId} cx="38%" cy="32%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#f4f7fb" />
            <stop offset="100%" stopColor="#d6dfec" />
          </radialGradient>
        </defs>
        <g id="santa-hat">
          <path
            fill={`url(#${hatRedId})`}
            d="M205 222 C238 82 395 20 545 55 C658 82 728 158 738 254 C720 266 688 265 672 252 C648 212 628 176 594 156 C604 186 608 214 608 244 Z"
          />
          <path
            fill="#7a0618"
            fillOpacity="0.45"
            d="M594 156 C572 136 538 122 505 118 C545 138 575 162 590 194 C600 182 602 168 594 156 Z"
          />
          <path
            fill="#ff6b81"
            fillOpacity="0.28"
            d="M256 188 C288 106 392 58 498 68 C406 72 322 114 282 192 Z"
          />
          <path
            fill="#0b0e14"
            fillOpacity="0.32"
            d="M174 234 C174 210 216 196 268 198 C352 190 466 194 556 214 C608 224 646 242 644 266 C642 292 602 302 545 292 C455 272 345 268 255 276 C198 280 172 264 174 234 Z"
          />
          <path
            fill={`url(#${hatFurId})`}
            d="M170 218 C170 194 212 180 265 182 C350 174 465 178 555 198 C608 208 646 226 644 252 C642 278 602 288 545 278 C455 258 345 254 255 262 C198 266 168 250 170 218 Z"
          />
          <circle cx="718" cy="288" r="52" fill="#0b0e14" fillOpacity="0.24" />
          <circle cx="718" cy="278" r="52" fill={`url(#${hatPomId})`} />
        </g>
      </svg>
    </span>
  );
}
