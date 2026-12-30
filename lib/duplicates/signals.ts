/**
 * What a browser says about the computer it runs on, and the key made of it. Shared by the page and the
 * server, so no DOM and no Node here.
 *
 * Only what two browsers on one computer agree on: memory, pixel ratio, languages, cores and the
 * drawn canvas that werewolf reads differ between Chrome, Firefox and Safari, or change with the zoom.
 * Such a key is shared by many computers, so it never links anybody alone (rules.ts).
 *
 * It comes from the client, so it is cleaned and never trusted. The values are not stored, except the
 * system and the timezone. What is read here has to be listed on /privacy.
 */
export interface BrowserSignals {
  /** The graphics card, as the driver names it. */
  gpu?: string;
  screenW?: number;
  screenH?: number;
  /** The family of the operating system, without its version. */
  platform?: string;
  /** The computer's own timezone, which a VPN doesn't change. */
  timezone?: string;
  touchPoints?: number;
  mobile?: boolean;
}

const TEXTS = ['gpu', 'platform', 'timezone'] as const;
const NUMBERS = ['screenW', 'screenH', 'touchPoints'] as const;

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
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100_000) out[key] = Math.round(value);
  }
  if (typeof input.mobile === 'boolean') out.mobile = input.mobile;
  return out as BrowserSignals;
}

/** The model alone: "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x2786) Direct3D11 ...)" and "GeForce RTX 4070/PCIe/SSE2" are one card. */
export function cardModel(gpu: string | undefined): string | null {
  if (!gpu) return null;
  if (/apple/i.test(gpu)) return 'apple';
  const model = gpu.match(/(geforce|radeon|quadro|rtx|gtx|arc|uhd|iris|hd graphics|adreno|mali)[^,()/]*/i)?.[0] ?? gpu;
  return model.toLowerCase().replace(/ (direct3d|opengl|or similar|0x).*$/, '').replace(/\s+/g, ' ').trim();
}

/** The same for two browsers on one computer. Null when too little is known to tell computers apart. */
export function machineKey(s: BrowserSignals): string | null {
  const card = cardModel(s.gpu);
  if (!card || !s.screenW || !s.screenH || !s.timezone) return null;
  // A turned phone swaps the two.
  const screen = [s.screenW, s.screenH].sort((a, b) => a - b).join('x');
  return [card, screen, s.platform, s.timezone].join('|');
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
