/**
 * When two accounts count as one person. Pure. Taken over from werewolf (`decideSignupCredit`,
 * docs/plan-duplicate-detection.md there), whose data says that the browser id finds nearly
 * everybody. The rest needs two signs that point at the SAME account, because a wrong link takes
 * free play from an honest player:
 *
 *   the same browser                          one person
 *   the same computer + the same address      one person, never for phones
 *   the same address + a numbered twin        one person (anna1@, anna2@, made within a month)
 *   the same PC + a numbered twin             one person. Not Macs and phones: anybody could claim to have the same one
 *   anything alone                            nothing: homes share an address, Macs look alike
 */
import type { MachineKind } from './signals';

const HOUR = 60 * 60 * 1000;
/** How long an address says something. Macs look alike, and some share an address with strangers (Apple's relay). */
const ADDRESS_MS: Record<MachineKind, number> = { pc: 7 * 24 * HOUR, common: 24 * HOUR, phone: 24 * HOUR };
const TWINS_MS = 30 * 24 * HOUR;
const MIN_STEM = 5;

/** What is kept of one browser. The keys are hashes. */
export interface Device {
  machine?: string;
  kind: MachineKind;
  /** The address it was last seen from. */
  ip?: string;
  system?: string;
  timezone?: string;
  seenAt: number;
}

export interface Person {
  email: string;
  createdAt: number;
}

export type LinkReason = 'browser' | 'computer and address' | 'computer and name' | 'address and name';

/** What numbered accounts share: `r.eqacc4+x@gmail.com` is `reqacc@gmail.com`. Null without a number or when too short. */
export function numberedStem(email: string): string | null {
  const [name, domain = ''] = email.toLowerCase().split('@');
  const local = name.split('+')[0];
  const google = /^(gmail|googlemail)\.com$/.test(domain);
  const plain = google ? local.replace(/\./g, '') : local;
  const stem = plain.replace(/\d+$/, '');
  return stem === plain || stem.length < MIN_STEM ? null : `${stem}@${google ? 'gmail.com' : domain}`;
}

function twins(a: Person, b: Person): boolean {
  const stem = numberedStem(a.email);
  return !!stem && stem === numberedStem(b.email) && Math.abs(a.createdAt - b.createdAt) <= TWINS_MS;
}

/** Two accounts seen on two browsers. (On one browser there is nothing to ask.) */
export function samePerson(me: Person, mine: Device, other: Person, theirs: Device): LinkReason | null {
  const computer = !!mine.machine && mine.machine === theirs.machine;
  const near = !!mine.ip && mine.ip === theirs.ip && Math.abs(mine.seenAt - theirs.seenAt) <= ADDRESS_MS[mine.kind];
  const differ = (a?: string, b?: string) => !!a && !!b && a !== b;
  // Two people in one home usually differ in one of these.
  const address = near && !differ(mine.system, theirs.system) && !differ(mine.timezone, theirs.timezone);
  if (computer && address && mine.kind !== 'phone') return 'computer and address';
  if (!twins(me, other)) return null;
  if (address) return 'address and name';
  return computer && mine.kind === 'pc' ? 'computer and name' : null;
}
