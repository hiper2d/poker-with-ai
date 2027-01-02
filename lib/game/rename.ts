/**
 * Names can be changed after the characters are dealt, but the story has the old ones in it: in the scene, in what the
 * characters tell of each other, and in whom they like or hate, where a name that nobody has would be dropped. Pure.
 */
import type { GamePreview } from '@/models/preview';

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const startsSmall = (s: string): boolean => s[0] === s[0].toLowerCase() && s[0] !== s[0].toUpperCase();

/** The preview with the new names in every text. `dealt` are the names it was written with, in the same order. */
export function withNewNames(preview: GamePreview, dealt: { you: string; characters: string[] }, you: string): GamePreview {
  const names = new Map<string, string>();
  /** Names that were written small: those are names in small letters, too. */
  const small = new Set<string>();
  const changed = (from: string | undefined, to: string) => {
    if (from?.trim() && to.trim() && from.trim() !== to.trim()) {
      names.set(from.trim().toLowerCase(), to.trim());
      if (startsSmall(from.trim())) small.add(from.trim());
    }
  };
  changed(dealt.you, you);
  preview.characters.forEach((c, i) => changed(dealt.characters[i], c.name));
  if (!names.size) return preview;
  // All at once, or two people who swap their names would both get the same one. Longer names first: "Ann Lee" before "Ann".
  const any = [...names.keys()].sort((a, b) => b.length - a.length).map(escape).join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, 'giu');
  // "Will" the name, not "will" the word.
  const put = <T extends string | undefined>(text: T): T =>
    text?.replace(pattern, (found) => (startsSmall(found) && !small.has(found) ? found : names.get(found.toLowerCase())!)) as T;
  return {
    ...preview,
    scene: put(preview.scene),
    characters: preview.characters.map((c) => ({
      ...c,
      story: put(c.story),
      playStyleReason: put(c.playStyleReason),
      relations: c.relations?.map((r) => ({ ...r, toward: names.get(r.toward.trim().toLowerCase()) ?? r.toward, reason: put(r.reason) })),
    })),
  };
}
