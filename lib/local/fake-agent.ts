/**
 * A stand-in for a model in local play (lib/local/mode.ts). It answers every schema the game
 * asks for: it plays its cards roughly like a loose beginner and says canned lines. Good enough
 * to see the flow, the pace and the money; useless for judging how well the characters talk.
 */
import { PLAY_STYLES, type PlayStyle } from '@/lib/game/play-style';
import type { AbstractAgent, TokenUsage } from '@hiper2d/ai-agents';
import { PERSONAS } from '@/config/personas';
import { StoryGenSchema } from '@/lib/ai/prompts/story-gen';
import { BotTurnSchema, type BotTurnAnswer } from '@/lib/ai/bot-turn';
import { handAppeal, NERVE } from '@/lib/game/quick-move';
import { ChatRoutingSchema } from '@/lib/ai/types';

interface Message {
  role: string;
  content: string;
}

const LINES = [
  'That bet smells like a story you want me to finish.',
  'I have folded better hands than the one you are proud of.',
  'Go on, put the rest in. Nobody is watching but everybody.',
  'You blinked. I will remember that.',
  'My grandmother raised bigger than that, and she was robbing the house.',
  'Slow down. The cards are not going anywhere.',
];
const LAST_LINES = [
  'Keep the coat. You will need it when they come for you.',
  'I have lost better tables than this one.',
  'Enjoy the chips. They never stay with anybody.',
];
const NAMES = ['Mara', 'Silas', 'Odette', 'Bruno', 'Wren'];

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)];

/** What a claim does to somebody who believes it or not. A strong hand that is believed makes them careful, a caught liar's makes them curious. */
function belief(prompt: string): number {
  const claim = prompt.match(/^- .+: claims a (strong|weak) hand now\.(.*)$/m);
  if (!claim) return 0;
  const weight = claim[2].includes('mostly believe') ? 0.3 : claim[2].includes('no reason') ? -0.15 : 0.12;
  return claim[1] === 'strong' ? -weight : weight;
}

/** Is somebody of whom the turn says this still in the hand? */
const inHand = (prompt: string, line: RegExp): boolean =>
  [...prompt.matchAll(line)].some(([, a, b]) => prompt.split('\n').some((l) => l.startsWith(`- ${a ?? b}: `) && / in the pot(?!, folded)/.test(l)));

/** Reads the turn's options out of the turn (buildMoveTail) and picks one. */
export function fakeDecision(prompt: string, random: () => number = Math.random): BotTurnAnswer {
  const cards = (label: string) => prompt.match(new RegExp(`${label}: (.*)`))?.[1].match(/[2-9TJQKA][shdc]/g) ?? [];
  const options = prompt.split('## Your options\n')[1]?.split('\n')[0] ?? '';
  const can = (action: string) => new RegExp(`(^|, )${action}\\b`).test(options.split(';')[0]);
  const toCall = Number(options.match(/(\d+) to call/)?.[1] ?? 0);
  const [min, max] = (options.match(/between (\d+) and (\d+)/) ?? []).slice(1).map(Number);
  const pot = Number(prompt.match(/Pot: (\d+)/)?.[1] ?? 0);

  // The moods have to show without a model, too, or nobody can judge them in local play.
  const style = prompt.match(/You are (\w+) (?:right now|tonight)/)?.[1] as PlayStyle | undefined;
  const mood = handAppeal(cards('Your hole cards'), cards('Board')) + (NERVE[style ?? 'steady'] ?? 0) + belief(prompt) + (random() - 0.5) * 0.4;
  const friend = inHand(prompt, /^- (?:You like (.+?)\.|(.+?) is a close friend\.)/gm);
  const spite = inHand(prompt, /^- You (?:hate|dislike) (.+?)\./gm) ? 0.15 : 0;
  const price = toCall / (pot + toCall || 1);
  const comment = random() < 0.3 ? pick(LINES, random) : '';
  const act = (action: string, amount = 0): BotTurnAnswer => ({ action, amount, comment });

  // A friend's chips are left alone about every second time.
  const gentle = friend && cards('Board').length > 0 && random() < 0.5;
  if (mood > 0.75 && !gentle && min && (can('raise') || can('bet'))) {
    const size = Math.min(max, Math.max(min, Math.round((toCall + pot * (0.4 + random() * 0.5)) / 50) * 50));
    return act(can('raise') ? 'raise' : 'bet', size);
  }
  if (can('check')) return act('check');
  if (mood + spite > 0.25 + price * 0.8 && can('call')) return act('call');
  return act('fold');
}

function fakeStory(prompt: string) {
  const count = Number(prompt.match(/exactly (\d+) bot/)?.[1] ?? 3);
  const theme = prompt.match(/Theme: (.*)/)?.[1] ?? 'the back room';
  const human = prompt.match(/Human player: (.*)/)?.[1] ?? 'You';
  const names = NAMES.filter((n) => n.toLowerCase() !== human.toLowerCase());
  return {
    scene: `Rain on the windows and one lamp over the felt. Everyone here owes somebody, and ${human} has just taken the last chair. (${theme})`,
    players: Array.from({ length: count }, (_, i) => ({
      name: names[i] ?? `Guest ${i + 1}`,
      gender: i % 2 ? 'male' : 'female',
      story: `You are ${names[i] ?? 'a guest'}. You came for the money and stayed for the company. You never explain a fold.`,
      personaId: PERSONAS[i % PERSONAS.length].id,
      visualDescription: 'A tired face, a good coat, one silver ring.',
      playStyle: PLAY_STYLES[(i + 1) % PLAY_STYLES.length],
      playStyleReason: `${names[i] ?? 'This guest'} had a long day before sitting down.`,
      relations:
        i === 1
          ? [{ toward: names[0], relation: 'dislikes', reason: `${names[0]} never paid ${names[1]} back for the boat.` }]
          : i === 0
            ? [{ toward: human, relation: 'likes', reason: `${human} once lent ${names[0]} a coat.` }]
            : [],
    })),
  };
}

export class FakeAgent {
  maxOutputTokens = 8192;
  gameId?: string;
  userId?: string;

  constructor(readonly name: string, private beforeAsk: () => Promise<void>) {}

  /** `POKER_LOCAL_COST` (dollars per call) reaches the spending limits quickly; `POKER_LOCAL_DELAY` is the thinking time in ms. */
  private async usage(): Promise<TokenUsage> {
    await this.beforeAsk();
    const durationMs = Number(process.env.POKER_LOCAL_DELAY ?? 600);
    await new Promise((done) => setTimeout(done, durationMs));
    return { inputTokens: 2000, outputTokens: 150, totalTokens: 2150, costUSD: Number(process.env.POKER_LOCAL_COST ?? 0.002), durationMs };
  }

  async askText(): Promise<[string, string, TokenUsage]> {
    return [pick(LINES, Math.random), '', await this.usage()];
  }

  async askWithZodSchema(schema: unknown, messages: Message[]): Promise<[unknown, string, TokenUsage]> {
    const prompt = messages[messages.length - 1].content;
    return [this.answer(schema, prompt), '', await this.usage()];
  }

  private answer(schema: unknown, prompt: string): unknown {
    if (schema === BotTurnSchema) {
      if (prompt.includes('## Your options')) return fakeDecision(prompt);
      return { action: '', amount: 0, comment: pick(prompt.includes('## Your last words') ? LAST_LINES : LINES, Math.random) };
    }
    if (schema === StoryGenSchema) return fakeStory(prompt);
    if (schema === ChatRoutingSchema) {
      const names = prompt.match(/## Candidates\n(.*)/)?.[1].split(', ') ?? [];
      return { reasoning: 'local stand-in', speakers: prompt.includes('at most') ? [] : [pick(names, Math.random)] };
    }
    throw new Error('The local stand-in has no answer for this schema: add one to lib/local/fake-agent.ts');
  }
}

export function createFakeAgent(name: string, beforeAsk: () => Promise<void>): AbstractAgent {
  return new FakeAgent(name, beforeAsk) as unknown as AbstractAgent;
}
