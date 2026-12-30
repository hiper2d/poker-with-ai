/**
 * What a browser says about the computer it runs on, and the key made of it. Taken over from
 * werewolf (`browser-signals.ts`) without the parts its data showed to be useless here: the drawn
 * canvas, versions, fonts. Shared by the page and the server, so no DOM and no Node here.
 *
 * It comes from the client, so it is cleaned and never trusted. The raw values are not stored:
 * the server keeps a hash of the machine key, the system and the timezone (lib/duplicates/check.ts).
 * What is read here has to be listed on /privacy.
 */
export interface BrowserSignals {
  /** The graphics card, as the driver names it. */
  gpu?: string;
  screenW?: number;
  screenH?: number;
  /** devicePixelRatio, two decimals. */
  dpr?: number;
  colorDepth?: number;
  /** The family of the operating system, without its version. */
  platform?: string;
  /** The computer's own timezone, which a VPN doesn't change. */
  timezone?: string;
  languages?: string[];
  cores?: number;
  memory?: number;
  touchPoints?: number;
  mobile?: boolean;
}

const TEXTS = ['gpu', 'platform', 'timezone'] as const;
const NUMBERS = ['screenW', 'screenH', 'dpr', 'colorDepth', 'cores', 'memory', 'touchPoints'] as const;

export function cleanSignals(raw: unknown): BrowserSignals {
  if (!raw || typeof raw !== 'object') return {};
  const input = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of TEXTS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) out[key] = value.trim().slice(0, 160);
  }
  for (const key of NUMBERS) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100_000) out[key] = Math.round(value * 100) / 100;
  }
  if (Array.isArray(input.languages)) {
    out.languages = input.languages.filter((l): l is string => typeof l === 'string').slice(0, 8).map((l) => l.slice(0, 20));
  }
  if (typeof input.mobile === 'boolean') out.mobile = input.mobile;
  return out as BrowserSignals;
}

/** The same for two browsers on one computer. Null when too little is known to tell computers apart. */
export function machineKey(s: BrowserSignals): string | null {
  if (!s.gpu || !s.screenW || !s.screenH || !s.timezone) return null;
  return [s.gpu, s.screenW, s.screenH, s.dpr, s.colorDepth, s.platform, s.timezone, s.languages?.join(','), s.cores, s.memory, s.touchPoints, s.mobile].join('|');
}

/**
 * How much a machine key says. A PC names its graphics card. Every Mac of one model looks the same,
 * and so does any browser that hides or invents the card. Two phones of one model are identical.
 */
export type MachineKind = 'pc' | 'common' | 'phone';

export function machineKind(s: BrowserSignals): MachineKind {
  if (s.mobile || (s.touchPoints ?? 0) > 0) return 'phone';
  return !s.gpu || /apple|brave|swiftshader|llvmpipe|software|mesa|virtualbox|vmware|parallels/i.test(s.gpu) ? 'common' : 'pc';
}
