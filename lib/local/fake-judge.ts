/** The judge's stand-in for local play: a few words it knows, for the person who is named, or for everybody. */
import type { ChoiceAnswer } from '@hiper2d/ai-agents/decisions';
import type { TalkCase } from '@/lib/game/talk';

const HEARD: [RegExp, string, string][] = [
  [/\b(idiot|loser|coward|cheat|stupid|pathetic|hate)\b/i, 'provokes', 'colder'],
  [/\b(crush|destroy|careful|afraid|broke|nuts)\b/i, 'frightens', 'nothing'],
  [/\b(relax|easy|sorry|breathe)\b/i, 'calms', 'warmer'],
  [/\b(nice|great|love|friend|well played|respect|kind|glad|class|thanks?|like you|admire)\b/i, 'encourages', 'warmer'],
];

const CLAIMS: [RegExp, string][] = [
  [/\b(don't|do not|no|not|isn't|never)\b.*\b(strong|good|great|big|monster|pair|aces|kings|hand)\b/i, 'weak'],
  [/\b(bluffing|nothing|nada|zilch|squat|garbage|rubbish|trash|weak|(terrible|bad|worst) (cards|hand))\b/i, 'weak'],
  [/\b(aces|kings|queens|jacks|tens|nines|eights|sevens|sixes|monster|nuts|strong|unbeatable|flush|straight|full house|trips|pocket pair|(great|good|big) hand|i have it|like my cards|got you (beat|crushed))\b/i, 'strong'],
];

export function fakeAnswers({ evidence, pairs, claims }: TalkCase): Record<string, ChoiceAnswer> {
  const now = evidence.now as { speaker: string; words: string }[];
  const listeners = (evidence.listeners as { name: string }[]).map((l) => l.name);
  const answer = (choice: string): ChoiceAnswer => ({ choice, probabilities: { [choice]: 0.9 }, confidence: 0.9 });
  const claimed = claims.map(({ claim, words }) => [claim, answer(CLAIMS.find(([pattern]) => pattern.test(words))?.[1] ?? 'nothing')] as const);
  return Object.fromEntries([
    ...claimed,
    ...pairs.flatMap(({ listener, speaker, style, relation }) => {
      const words = now
        .filter((l) => l.speaker === speaker)
        .map((l) => l.words)
        .filter((w) => w.includes(listener) || !listeners.some((name) => w.includes(name)))
        .join(' ');
      const heard = HEARD.find(([pattern]) => pattern.test(words));
      return [[style, answer(heard?.[1] ?? 'nothing')], [relation, answer(heard?.[2] ?? 'nothing')]];
    }),
  ]);
}
