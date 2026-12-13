// Framework identity colours and language logos, ported from
// benchmark-app/lib/utils/colors.dart and widgets/calm.dart (LanguageLogo).

const KNOWN: Record<string, string> = {
  'rust-actix-web': '#F2773A',
  'go-mux': '#2FC6E0',
  'javascript-express-bun': '#F472B6',
  'javascript-express-node': '#FBB6D8',
  'c_sharp-dot-net': '#BB22AA',
  'java-spring-boot': '#7C93FF',
  'java-foam3-embedded': '#B9C6FF',
  'java-foam3-postgres': '#5468D4',
  'python-fast-api': '#2EC4A0',
  'python-django-sync': '#8DEBC6',
  'python-django-async': '#13917A',
  'dart-server-pod': '#D9A066',
};

const LANGUAGE: [string, string][] = [
  ['rust', '#F2773A'],
  ['go', '#2FC6E0'],
  ['javascript', '#F472B6'],
  ['typescript', '#F472B6'],
  ['c_sharp', '#BB22AA'],
  ['java', '#7C93FF'],
  ['kotlin', '#7C93FF'],
  ['python', '#2EC4A0'],
  ['dart', '#D9A066'],
  ['zig', '#B5E853'],
];

const FALLBACK = ['#4DD0E1', '#E879F9', '#9AA5FF', '#F0ABFC', '#67E8F9', '#D8B4FE'];

/** A framework's identity colour (bars, lines). */
export function backendColor(key: string): string {
  const known = KNOWN[key];
  if (known) return known;
  for (const [lang, c] of LANGUAGE) if (key.startsWith(`${lang}-`)) return c;
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) & 0x7fffffff;
  return FALLBACK[hash % FALLBACK.length];
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hex = (c: number[]) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;

/** [color] mixed [t] of the way to black: 0.25 is the light theme's
 * identity colour, 0.22 a bar's edge. */
export function towardBlack(color: string, t: number): string {
  return hex(rgb(color).map((x) => x * (1 - t)));
}

/** The identity colour on the light theme, a quarter of the way to black,
 * so pale hues stay visible (identityColor). */
export const lightIdentity = (key: string) => towardBlack(backendColor(key), 0.25);

/** Relative luminance, for picking the monogram's ink. */
export function luminance(color: string): number {
  const [r, g, b] = rgb(color).map((x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Languages with a logo in public/logos, and whether its tile is dark
 * (the tone is fixed per logo, measured with site/scripts/logo_contrast.py). */
export const LOGO_DARK_TILE: Record<string, boolean> = {
  cpp: true,
  dart: true,
  go: true,
  javascript: true,
  python: true,
  swift: true,
  zig: true,
  c_sharp: false,
  elixir: false,
  java: false,
  kotlin: false,
  php: false,
  ruby: false,
  rust: false,
};
