/** The judge's stand-in for local play: a few words it knows, for the person who is named, or for everybody. */
import type { ChoiceAnswer } from '@hiper2d/ai-agents/decisions';
import type { TalkCase } from '@/lib/game/talk';

const HEARD: [RegExp, string, string][] = [
  [/\b(idiots?|losers?|cowards?|cowardly|cheat(er|ing)?|stupid|pathetic|hate|fools?|clowns?|chicken|donkeys?|fish|amateurs?|dumb|boring|ugly|worst player|shut up|gutless|spineless|embarrass(ing|ment)|terrible player|(are|such) a joke)\b/i, 'provokes', 'colder'],
  [/\b(crush|destroy|careful|afraid|scared|broke|nuts|regret|bury|finish you|take (it all|everything|your)|last chance|no mercy|fold now|better fold|should fold)\b/i, 'frightens', 'nothing'],
  [/\b(relax|easy|sorry|breathe|calm|no worries|take your time|apologi[sz]e)\b/i, 'calms', 'warmer'],
  [/\b(nice|great|love|friends?|well (played|done)|good (play|call|game)|brilliant|brave|smart|clever|impress(ed|ive)|beautiful|charming|best player|compliments?|respect|kind|glad|class|thanks?|like you|admire)\b/i, 'encourages', 'warmer'],
];

const CLAIMS: [RegExp, string][] = [
  [/\b(don't|do not|no|not|isn't|never)\b.*\b(strong|good|great|big|monster|pair|aces|kings|hand)\b/i, 'weak'],
  [/\b(bluffing|nothing|nada|zilch|squat|garbage|rubbish|trash|weak|(terrible|bad|worst) (cards|hand))\b/i, 'weak'],
  [/\b(aces|kings|queens|jacks|tens|nines|eights|sevens|sixes|monster|nuts|strong|unbeatable|flush|straight|full house|trips|pocket pair|(great|good|big) hand|i have it|like my cards|got you (beat|crushed))\b/i, 'strong'],
];

/** What somebody says about the other's cards is no claim about their own: "You have nothing, chicken." */
const aboutMine = (words: string): string =>
  words
    .split(/(?<=[.!?])\s+/)
    .filter((said) => !/\b(you|your|you're)\b/i.test(said) || /\b(i|i'm|i've|my|me|got you)\b/i.test(said))
    .join(' ');

export function fakeAnswers({ evidence, pairs, claims }: TalkCase): Record<string, ChoiceAnswer> {
  const now = evidence.now as { speaker: string; words: string }[];
  const listeners = (evidence.listeners as { name: string }[]).map((l) => l.name);
  const answer = (choice: string): ChoiceAnswer => ({ choice, probabilities: { [choice]: 0.9 }, confidence: 0.9 });
  const claimed = claims.map(({ claim, words }) => [claim, answer(CLAIMS.find(([pattern]) => pattern.test(aboutMine(words)))?.[1] ?? 'nothing')] as const);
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
