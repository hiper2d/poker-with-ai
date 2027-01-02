'use client';

/**
 * Mock game for the dev-only /dev/table preview (?theme=neon etc., ?show=result, watch, sign, meant, lie, friend, three, four, tell, split, bluff, mine, shown, side, duel, dare, out, won, stopped or bill). The hand waits on
 * the human, so GameRoom's pumps stop immediately and no server action ever fires.
 * Names/stacks deliberately include the longest realistic strings (model tags, five-digit
 * stacks, "raise 12,000" action lines) — this page exists to catch layout overflow.
 */
import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import GameRoom from '@/components/GameRoom';
import type { Game, GameMessage } from '@/models/game';
import type { HandState } from '@/lib/engine/types';

const NAMES = ['Paul', 'Chani', 'Stilgar', 'Jessica', 'Gurney', 'Feyd'] as const;
const MODELS = ['', 'gpt-5.6-terra', 'gemini-3.5-flash-lite', 'claude', 'gemini-flash', 'claude-opus'];

const hand: HandState = {
  handNumber: 3,
  street: 'flop',
  deck: [],
  board: ['9s', '3h', '7d'],
  players: NAMES.map((name, i) => ({
    name,
    holeCards: name === 'Paul' ? (['Qd', '3s'] as ['Qd', '3s']) : null,
    startingStack: 8300 + i * 3100,
    streetCommitted: [100, 0, 0, 900, 50, 900][i],
    totalCommitted: [400, 300, 300, 1200, 350, 1200][i],
    folded: i === 2 || i === 4,
    allIn: false,
  })),
  pots: [{ amount: 2750, eligible: [...NAMES] }],
  toAct: 'Paul',
  currentBet: 900,
  minRaise: 900,
  lastAggressor: 'Jessica',
  actionLog: [
    { player: 'Jessica', type: 'raise', amount: 12000, street: 'flop' },
    { player: 'Stilgar', type: 'fold', street: 'flop' },
    { player: 'Gurney', type: 'fold', street: 'flop' },
  ],
  acted: ['Jessica', 'Stilgar', 'Gurney'],
  complete: false,
  smallBlind: 50,
  bigBlind: 100,
};

const game: Game = {
  id: 'dev-preview',
  theme: 'Dune',
  scene: 'dev preview',
  status: 'BETTING',
  createdBy: 'dev@local',
  createdWithTier: 'paid',
  humanPlayerName: 'Paul',
  seats: NAMES.map((name, i) => ({
    seatIndex: i,
    name,
    isHuman: i === 0,
    stack: 8300 + i * 3100,
    status: 'active' as const,
  })),
  bots: NAMES.slice(1).map((name, i) => ({
    name,
    gender: 'unknown',
    story: '',
    personaId: 'dev',
    aiType: MODELS[i + 1],
    summaries: [],
    chatWatermark: 0,
    tokenUsage: { inputTokens: 12345, outputTokens: 2345, costUsd: 0.0456 },
  })),
  buttonSeat: 1,
  blindLevel: 0,
  handNumber: 3,
  hand,
  gameQueue: [],
  chatQueue: [],
  messageCounter: 10,
  handHistory: [],
  gameMasterAiType: 'gpt-5.6-luna',
  gameMasterTokenUsage: { inputTokens: 23456, outputTokens: 3456, costUsd: 0.0789 },
  totalGameCost: 0.31,
  createdAt: 0,
};

/** Everybody shows, with the longest names a hand can have. */
const SHOWN = [
  { name: 'Paul', cards: ['Qd', '3s'], hand: "Two Pair, Q's & 3's" },
  { name: 'Chani', cards: ['9d', '9c'], hand: "Full House, 9's over Q's" },
  { name: 'Stilgar', cards: ['Ah', 'Kh'], hand: 'A High' },
  { name: 'Jessica', cards: ['Js', 'Ts'], hand: 'Straight, Q High' },
  { name: 'Gurney', cards: ['7c', '7h'], hand: "Three of a Kind, 7's" },
  { name: 'Feyd', cards: ['Qc', 'Jc'], hand: "Pair, Q's" },
];
const settled: Game = {
  ...game,
  status: 'HAND_RESULTS',
  hand: { ...hand, complete: true, toAct: null, board: ['9s', '3h', '7d', 'Qs', '8c'], players: hand.players.map((p) => ({ ...p, folded: false })) },
  handHistory: [
    { handNumber: 3, winners: [{ name: 'Chani', amountWon: 42_750, hand: SHOWN[1].hand }], potSize: 42_750, board: [], keyActions: '', eliminated: ['Feyd'], showdown: SHOWN, tell: { name: 'Stilgar', style: 'reckless', put: 12_400, by: 'Paul' } },
  ],
  playStyles: {
    Chani: { style: 'bold', since: 3 }, Stilgar: { style: 'cautious', since: 1 }, Jessica: { style: 'reckless', since: 2 }, Gurney: { style: 'scared', since: 2 },
  },
  seats: game.seats.map((s) => (s.name === 'Feyd' ? { ...s, stack: 0, status: 'eliminated', eliminatedInHand: 3 } : s)),
};
const without = (names: string[]) => settled.seats.map((s) => (names.includes(s.name) ? { ...s, stack: 0, status: 'eliminated' as const, eliminatedInHand: 3 } : s));
const uncalled: Game = {
  ...settled,
  seats: game.seats,
  hand: {
    ...hand, complete: true, toAct: null,
    players: hand.players.map((p) => ({ ...p, folded: p.name !== 'Paul', holeCards: p.name === 'Paul' ? ['Jd', '4s'] : null })),
    actionLog: [{ player: 'Paul', type: 'bet', amount: 900, street: 'flop' }, { player: 'Chani', type: 'fold', street: 'flop' }],
  },
  handHistory: [{ ...settled.handHistory[0], eliminated: [], showdown: undefined, potSize: 2_750 }],
};
const lastTwo: Game = { ...uncalled, seats: uncalled.seats.map((s) => (['Paul', 'Jessica'].includes(s.name) ? s : { ...s, stack: 0, status: 'eliminated' as const, eliminatedInHand: 2 })), handHistory: [{ ...uncalled.handHistory[0], winners: [{ name: 'Paul', amountWon: 2_750 }] }] };
const facing: Game = {
  ...game,
  hand: { ...hand, actionLog: [...hand.actionLog, { player: 'Jessica', type: 'bet', amount: 900, street: 'flop' }] },
  playStyles: { Jessica: { style: 'cautious', since: 2, reason: 'Jessica lost a big pot in hand #2.' } },
};
const LEARNED: Game['looks'] = [
  { hand: 1, by: 'Paul', bot: 'Jessica', sign: 'stacks', had: 'weak' },
  { hand: 2, by: 'Paul', bot: 'Jessica', sign: 'stacks', had: 'weak' },
  { hand: 2, by: 'Paul', bot: 'Jessica', sign: 'stacks', had: 'good', before: true },
];
const SHOWS: Record<string, Game> = {
  // Click the table's name.
  bill: { ...game, bill: { pays: ['Paul', 'Chani'], covered: ['Stilgar'], mine: 0.21 } },
  stopped: {
    ...game,
    hand: { ...hand, toAct: 'Chani' },
    gameError: { message: "Chani couldn't answer: the model call failed.", details: 'dev preview', failedAction: 'advanceGame', actor: 'Chani', model: MODELS[1], retryable: true, timestamp: 0 },
  },
  // A bet to answer: the button, then the sign it brought.
  watch: { ...facing, looks: undefined },
  sign: { ...facing, looks: [...LEARNED, { hand: 3, street: 'flop', by: 'Paul', bot: 'Jessica', sign: 'stacks' }] },
  lie: { ...settled, handHistory: settled.handHistory.map((h) => ({ ...h, words: [{ name: 'Paul', says: 'strong' as const, words: 'You should fold, I have aces', kept: false }] })) },
  friend: { ...settled, handHistory: settled.handHistory.map((h) => ({ ...h, tell: undefined, eliminated: [], bond: { name: 'Jessica', toward: 'Paul', relation: 'close friend' as const, did: 'checked' as const, put: 400 } })) },
  meant: { ...settled, looks: [...LEARNED, { hand: 3, street: 'flop', by: 'Paul', bot: 'Jessica', sign: 'rolls', had: 'good' }] },
  result: settled,
  // Two at the showdown, and one of them had nothing.
  tell: {
    ...settled,
    seats: game.seats,
    handHistory: [{
      ...settled.handHistory[0], eliminated: [], winners: [{ name: 'Paul', amountWon: 24_800, hand: SHOWN[0].hand }], showdown: [SHOWN[0], SHOWN[2]], returned: { name: 'Paul', amount: 9_400 },
    }],
  },
  // One pot for two, and a main pot beside a side pot.
  split: {
    ...settled,
    seats: game.seats,
    handHistory: [{
      ...settled.handHistory[0], eliminated: [], potSize: 8_425,
      winners: [{ name: 'Paul', amountWon: 4_213, hand: "Two Pair, Q's & 9's" }, { name: 'Feyd', amountWon: 4_212, hand: "Two Pair, Q's & 9's" }],
      showdown: [{ name: 'Paul', cards: ['Qd', '9h'], hand: "Two Pair, Q's & 9's" }, { name: 'Feyd', cards: ['Qc', '9c'], hand: "Two Pair, Q's & 9's" }],
    }],
  },
  side: {
    ...settled,
    seats: game.seats,
    handHistory: [{
      ...settled.handHistory[0], eliminated: [], potSize: 21_300, returned: { name: 'Gurney', amount: 1_750 },
      winners: [{ name: 'Chani', amountWon: 12_600, hand: SHOWN[1].hand }, { name: 'Gurney', amountWon: 8_700, hand: SHOWN[4].hand }],
      showdown: [SHOWN[1], SHOWN[4], SHOWN[5]],
    }],
  },
  // Nobody called: the player may show, or a character has shown.
  bluff: { ...uncalled, handHistory: [{ ...uncalled.handHistory[0], winners: [{ name: 'Paul', amountWon: 2_750 }] }] },
  mine: { ...uncalled, handHistory: [{ ...uncalled.handHistory[0], winners: [{ name: 'Paul', amountWon: 2_750 }], returned: { name: 'Paul', amount: 9_400 }, shown: { name: 'Paul', cards: ['Jd', '4s'], hand: 'A bluff', bluff: true } }] },
  shown: {
    ...uncalled,
    handHistory: [{ ...uncalled.handHistory[0], winners: [{ name: 'Jessica', amountWon: 2_750 }], shown: { name: 'Jessica', cards: ['Jc', '4d'], hand: 'A bluff', bluff: true } }],
  },
  // Four seats: two of them sit level with the board.
  four: {
    ...settled,
    seats: game.seats.slice(0, 4),
    bots: game.bots.slice(0, 3),
    handHistory: [{
      ...settled.handHistory[0], eliminated: [],
      winners: [{ name: 'Paul', amountWon: 21_850, hand: SHOWN[0].hand }, { name: 'Chani', amountWon: 13_700, hand: SHOWN[1].hand }],
      showdown: [SHOWN[0], SHOWN[1], SHOWN[3]], tell: { name: 'Jessica', style: 'reckless', put: 9_100, by: 'Paul' },
    }],
  },
  // Three seats in a raising war: two long seats side by side on a phone.
  three: {
    ...game,
    seats: game.seats.slice(0, 3),
    bots: game.bots.slice(0, 2),
    hand: {
      ...hand, board: [], street: 'preflop', currentBet: 1_600, lastAggressor: 'Stilgar',
      players: hand.players.slice(0, 3).map((p, i) => ({ ...p, folded: false, streetCommitted: [500, 950, 1_600][i], totalCommitted: [500, 950, 1_600][i] })),
      actionLog: NAMES.slice(0, 3).map((player, i) => ({ player, type: 'raise' as const, amount: [500, 950, 1_600][i], street: 'preflop' as const })),
    },
  },
  // The last two. Jessica is steady in one and reckless in the other: press "Double or nothing".
  duel: { ...lastTwo, playStyles: {} },
  dare: { ...lastTwo, handHistory: [{ ...lastTwo.handHistory[0], winners: [{ name: 'Jessica', amountWon: 2_750 }] }], playStyles: { Jessica: { style: 'reckless', since: 3 } } },
  out: { ...settled, seats: without(['Paul', 'Feyd']) },
  won: {
    ...settled,
    status: 'GAME_OVER',
    seats: without(NAMES.slice(1)),
    handHistory: [{ ...settled.handHistory[0], winners: [{ name: 'Paul', amountWon: 42_750, hand: SHOWN[0].hand }], eliminated: NAMES.slice(1), tell: { name: 'Jessica', style: 'reckless', put: 9_100, by: 'Paul' } }],
    relations: {
      Jessica: { Paul: { relation: 'hates', since: 3, reason: "Paul got under Jessica's skin in hand #3." } },
      Gurney: { Paul: { relation: 'close friend', since: 2, reason: 'Paul was kind to Gurney in hand #2.' } },
    },
  },
};

/** Every kind of line the talk can have, in the order of a real hand. */
const LOG: [GameMessage['messageType'], string, string][] = [
  ['GAME_ACTION', 'GM', 'Hand #3: the blinds go up to 100/200.'],
  ['GAME_ACTION', 'Chani', 'Chani folds.'],
  ['GAME_ACTION', 'Stilgar', 'Stilgar folds.'],
  ['GAME_ACTION', 'Jessica', 'Jessica raises to 600.'],
  ['TABLE_TALK', 'Jessica', 'You look tired, Paul.'],
  ['HUMAN_PLAYER_MESSAGE', 'Paul', 'And you talk too much.'],
  ['PLAY_STYLE', 'GM', "Paul got under Jessica's skin: Jessica is reckless now."],
  ['GAME_ACTION', 'Paul', 'Paul calls.'],
  ['BOARD', 'GM', 'Flop: 9s 3h Td.'],
  ['GAME_ACTION', 'Jessica', 'Jessica bets 12,000 and is all in.'],
  ['PLAY_STYLE', 'GM', "Jessica is reckless and bets 12,000, all in, because Paul got under Jessica's skin."],
  ['GAME_ACTION', 'Feyd', 'Feyd calls and is all in.'],
  ['BOARD', 'GM', 'Turn: Qs. River: 8c.'],
  ['HAND_RESULT', 'GM', 'Chani wins 42,750 with Full House (9d 9c). Feyd is out.'],
  ['BOT_ANSWER', 'Feyd', 'Keep the chair warm, Paul. I will want it back.'],
];
const messages: GameMessage[] = LOG.map(([messageType, authorName, msg], i) => ({
  id: `dev-${i}`, recipientName: 'ALL', authorName, msg, messageType, handNumber: 3, timestamp: 1755000000000 + i * 4000,
}));

export default function DevTable() {
  const params = useSearchParams();
  const theme = params.get('theme');
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
  }, [theme]);
  return <GameRoom game={SHOWS[params.get('show') ?? ''] ?? game} messages={messages} />;
}
