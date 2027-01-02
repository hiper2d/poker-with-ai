import { describe, expect, it } from 'vitest';
import type { BettingAction, Card, HandState } from '@/lib/engine/types';
import type { Game } from '@/models/game';
import { botShows, canShow, showHand, showOffer, worthOf } from './show';
import { viewGame } from './players';
import { gameWith } from './test-fixtures';

const RAISED: BettingAction[] = [
  { player: 'Vex', type: 'call', street: 'preflop' },
  { player: 'Paul', type: 'bet', amount: 400, street: 'flop' },
  { player: 'Vex', type: 'fold', street: 'flop' },
];
const FLOP: Card[] = ['9s', '3h', 'Kd'];

/** A hand that `winner` won because the other one folded. */
function uncalled(cards: [Card, Card], over: { winner?: string; board?: Card[]; log?: BettingAction[]; won?: number; persona?: string; game?: Partial<Game> } = {}): Game {
  const { winner = 'Paul', board = FLOP, log = RAISED, won = 600, persona = 'rock' } = over;
  const player = (name: string) => ({ name, holeCards: name === winner ? cards : (['2c', '2d'] as [Card, Card]), startingStack: 1000, streetCommitted: 0, totalCommitted: 0, folded: name !== winner, allIn: false });
  const base = gameWith({});
  return gameWith({
    bots: base.bots.map((b) => ({ ...b, personaId: persona })),
    hand: { handNumber: 4, board, players: [player('Paul'), player('Vex')], actionLog: log, complete: true, bigBlind: 100, deck: [] } as unknown as HandState,
    handHistory: [{ handNumber: 4, winners: [{ name: winner, amountWon: won }], potSize: won, board, keyActions: '', eliminated: [] }],
    ...over.game,
  });
}
const styled = (style: 'scared' | 'cautious' | 'steady' | 'bold' | 'reckless') => ({ playStyles: { Vex: { style, since: 1 } } });

describe('worthOf', () => {
  const worth = (cards: Card[], board: Card[], actionLog = RAISED) => worthOf({ actionLog, board }, 'Paul', cards);
  it('tells a bluff from a hand', () => {
    expect(worth(['7c', '2d'], FLOP)).toBe('bluff');
    expect(worth(['Ac', 'Qd'], FLOP)).toBe('bluff');
    expect(worth(['9c', '2d'], FLOP)).toBe('plain');
    expect(worth(['9c', '3d'], FLOP)).toBe('strong');
  });
  it('gives nobody credit for the board', () => {
    expect(worth(['7c', '2d'], ['9s', '9h', 'Kd'])).toBe('bluff');
    expect(worth(['7c', '2d'], ['9s', '9h', 'Kd', 'Ks'])).toBe('bluff');
  });
  it('knows a good start before the flop, and that a bluff takes a bet', () => {
    expect(worth(['7c', '2d'], [])).toBe('bluff');
    expect(worth(['Kc', '2d'], [])).toBe('plain');
    expect(worth(['Ac', 'Kd'], [])).toBe('strong');
    expect(worth(['4c', '4d'], [])).toBe('plain');
    expect(worth(['7c', '2d'], FLOP, [{ player: 'Vex', type: 'fold' }])).toBe('plain');
  });
});

describe('showing', () => {
  it('is for the winner nobody called, once', () => {
    const game = uncalled(['7c', '2d']);
    expect(canShow(game, 'Paul')).not.toBeNull();
    expect(canShow(game, 'Vex')).toBeNull();
    expect(canShow({ ...game, status: 'BETTING' }, 'Paul')).toBeNull();
    expect(canShow({ ...game, handHistory: [{ ...game.handHistory[0], showdown: [] }] }, 'Paul')).toBeNull();
    expect(canShow({ ...game, handHistory: [showHand(game, 'Paul')!.record] }, 'Paul')).toBeNull();
  });

  it('makes whoever folded to a bluff bolder, and only hot characters reckless', () => {
    const shown = showHand(uncalled(['7c', '2d']), 'Paul')!;
    expect(shown.text).toBe('Paul shows a bluff (7c 2d).');
    expect(shown.record.shown).toEqual({ name: 'Paul', cards: ['7c', '2d'], hand: 'A bluff', bluff: true });
    expect(shown.styles.map((s) => s.text)).toEqual(["Vex folded to Paul's bluff and is bold now."]);
    expect(shown.folder).toBe('Vex');
    expect(showHand(uncalled(['7c', '2d'], { game: styled('bold') }), 'Paul')!.styles).toEqual([]);
    expect(showHand(uncalled(['7c', '2d'], { game: styled('bold'), persona: 'maniac' }), 'Paul')!.styles[0].style).toBe('reckless');
    expect(showHand(uncalled(['7c', '2d'], { game: styled('cautious') }), 'Paul')!.styles[0].text).toBe("Vex folded to Paul's bluff and is no longer cautious.");
  });

  it('makes them careful when the hand was strong, and leaves them alone when it was neither', () => {
    const strong = showHand(uncalled(['9c', '9d']), 'Paul')!;
    expect(strong.styles.map((s) => s.text)).toEqual(['Vex saw how strong Paul was and is cautious now.']);
    expect(strong.record.shown?.bluff).toBeUndefined();
    expect(showHand(uncalled(['9c', '2d']), 'Paul')!.styles).toEqual([]);
  });

  it('touches nobody over stolen blinds', () => {
    const game = uncalled(['7c', '2d'], { won: 250 });
    expect(showHand(game, 'Paul')).toMatchObject({ styles: [], folder: undefined });
    expect(showOffer(game, 'Paul')).toEqual({ label: 'Show the bluff', hint: 'Just for fun: the pot was too small to change anybody' });
    // Once explained is enough.
    const again = { ...game, handHistory: [{ ...game.handHistory[0], handNumber: 1 }, ...game.handHistory] };
    expect(showOffer(again, 'Paul')).toEqual({ label: 'Show the bluff', hint: '' });
  });

  it('says beforehand what it will do, and promises nothing else', () => {
    const hint = (cards: [Card, Card], over = {}) => showOffer(uncalled(cards, over), 'Paul')!.hint;
    expect(hint(['7c', '2d'])).toBe('Vex gets bolder if you show');
    expect(hint(['9c', '9d'])).toBe('Vex gets more careful if you show');
    expect(hint(['9c', '2d'])).toBe('An ordinary hand changes nobody');
    expect(hint(['7c', '2d'], { game: styled('bold') })).toBe('They are as bold as a bluff makes them');
  });

  it('offers the same from the view that reaches the page', () => {
    const view = viewGame(uncalled(['7c', '2d']), 'u');
    expect(showOffer(view, 'Paul')!.label).toBe('Show the bluff');
  });
});

it('writes the sentences that the dares look for', () => {
  expect(showHand(uncalled(['7c', '2d'], { game: styled('bold'), persona: 'maniac' }), 'Paul')!.styles[0].text).toBe("Vex folded to Paul's bluff and is reckless now.");
  expect(showHand(uncalled(['9c', '9d'], { game: styled('cautious') }), 'Paul')!.styles[0].text).toBe('Vex saw how strong Paul was and is scared now.');
});

describe('botShows', () => {
  const log: BettingAction[] = [{ player: 'Vex', type: 'bet', amount: 400 }, { player: 'Paul', type: 'fold' }];
  const bluff = (style: Parameters<typeof styled>[0], cards: [Card, Card] = ['7c', '2d']) => uncalled(cards, { winner: 'Vex', log, game: styled(style) });
  it('happens to a person who folded to a bold bluff', () => {
    expect(botShows(bluff('bold'), 'Vex', () => 0)).toBe(true);
    expect(botShows(bluff('bold'), 'Vex', () => 0.9)).toBe(false);
    expect(botShows(bluff('steady'), 'Vex', () => 0)).toBe(false);
    expect(botShows(bluff('bold', ['9c', '9d']), 'Vex', () => 0)).toBe(false);
  });
  it('keeps everybody else\'s cards out of a view', () => {
    const view = viewGame(bluff('bold'), 'u');
    expect(view.hand!.players.find((p) => p.name === 'Vex')!.holeCards).toBeNull();
    expect(JSON.stringify(view)).not.toContain('7c');
  });
  it('never shows a person\'s hand for them', () => {
    expect(botShows(uncalled(['7c', '2d']), 'Paul', () => 0)).toBe(false);
  });
});
