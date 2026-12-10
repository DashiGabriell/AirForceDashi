import type { ReactNode } from "react";

/**
 * Bandeiras em SVG (grade 60×40) das origens da frota. Emoji de bandeira não
 * serve: o Windows não tem os glifos e mostra só as letras ("RU", "US").
 */

/** Estrela de 5 pontas, uma ponta para cima. */
function star(cx: number, cy: number, r: number): string {
  const points = Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 === 0 ? r : r * 0.382;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  });
  return `M${points.join("L")}Z`;
}

const US_STRIPE = 40 / 13;
const US_CANTON = { w: 26, h: US_STRIPE * 7 };

/** 50 estrelas em 9 fileiras alternadas de 6 e 5. */
const US_STARS = Array.from({ length: 9 }, (_, row) =>
  Array.from({ length: row % 2 === 0 ? 6 : 5 }, (_, col) =>
    star(
      (US_CANTON.w / 12) * (col * 2 + 1 + (row % 2)),
      (US_CANTON.h / 10) * (row + 1),
      1.15,
    ),
  ).join(""),
).join("");

/** 12 estrelas em círculo, todas de ponta para cima. */
const EU_STARS = Array.from({ length: 12 }, (_, i) => {
  const angle = (Math.PI / 6) * i;
  return star(30 + (40 / 3) * Math.sin(angle), 20 - (40 / 3) * Math.cos(angle), 40 / 18);
}).join("");

const FLAGS: Record<string, ReactNode> = {
  US: (
    <>
      <path fill="#fff" d="M0 0h60v40H0z" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} fill="#b22234" y={i * 2 * US_STRIPE} width="60" height={US_STRIPE} />
      ))}
      <rect fill="#3c3b6e" width={US_CANTON.w} height={US_CANTON.h} />
      <path fill="#fff" d={US_STARS} />
    </>
  ),
  RU: (
    <>
      <path fill="#fff" d="M0 0h60v40H0z" />
      <path fill="#0039a6" d="M0 13.33h60v13.34H0z" />
      <path fill="#d52b1e" d="M0 26.67h60V40H0z" />
    </>
  ),
  FR: (
    <>
      <path fill="#0055a4" d="M0 0h20v40H0z" />
      <path fill="#fff" d="M20 0h20v40H20z" />
      <path fill="#ef4135" d="M40 0h20v40H40z" />
    </>
  ),
  EU: (
    <>
      <path fill="#039" d="M0 0h60v40H0z" />
      <path fill="#fc0" d={EU_STARS} />
    </>
  ),
  SE: (
    <>
      <path fill="#006aa7" d="M0 0h60v40H0z" />
      <path fill="#fecc02" d="M18.75 0h7.5v40h-7.5zM0 16h60v8H0z" />
    </>
  ),
  JP: (
    <>
      <path fill="#fff" d="M0 0h60v40H0z" />
      <circle fill="#bc002d" cx="30" cy="20" r="12" />
    </>
  ),
};

export function CountryFlag({ code, className }: { code: string; className?: string }) {
  const art = FLAGS[code];
  // Origem nova sem desenho: mostra o código em vez de um quadro vazio.
  if (!art) return <span className={className}>{code}</span>;
  return (
    <svg className={className} viewBox="0 0 60 40" aria-hidden focusable="false">
      {art}
    </svg>
  );
}
