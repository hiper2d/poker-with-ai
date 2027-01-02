/**
 * What a step of the cards does to a game and how the log tells it: a deal, a move, a payout. Works on the copy
 * it is given and stores nothing. The table's own steps (app/actions/play-actions.ts) and the quick end of a
 * night (lib/game/play-out.ts) both go through here.
 */
import { GAME_CONFIG } from '@/config/game';
import type { NewMessage } from '@/lib/actions/messages';
import { settleHand, startHand } from '@/lib/engine/betting';
import type { BettingAction, HandResult, HandState } from '@/lib/engine/types';
import { blindLevelForHand, nextPositions } from '@/lib/game/flow';
import { bondOf } from '@/lib/game/bond';
import { tellOf } from '@/lib/game/tell';
import { GAME_STATES, RECIPIENT_ALL, type Game, type GameMessage, type HandRecord } from '@/models/game';

export const fromGm = (game: Game, messageType: GameMessage['messageType'], msg: string): NewMessage => ({
  recipientName: RECIPIENT_ALL, authorName: 'GM', msg, messageType, handNumber: game.handNumber,
});

export const actionMessage = (game: Game, action: BettingAction): NewMessage => ({
  recipientName: RECIPIENT_ALL,
  authorName: action.player,
  msg: actionText(action.player, action, !!game.hand?.players.find((p) => p.name === action.player)?.allIn),
  messageType: 'GAME_ACTION',
  handNumber: game.handNumber,
});

/** The cards that came since `dealt`, for the record: bots and players read them in the log. */
export function boardMessage(game: Game, dealt: number): NewMessage[] {
  const board = game.hand?.board ?? [];
  if (board.length === dealt) return [];
  const streets: [string, string[]][] = [['Flop', board.slice(0, 3)], ['Turn', board.slice(3, 4)], ['River', board.slice(4, 5)]];
  const text = streets
    .slice(dealt === 0 ? 0 : dealt - 2)
    .filter(([, cards]) => cards.length)
    .map(([name, cards]) => `${name}: ${cards.join(' ')}.`)
    .join(' ');
  return [fromGm(game, 'BOARD', text)];
}

/** Deal the next hand and move button and blinds on. Changes the game and returns what the log says. */
export function dealHand(game: Game): NewMessage[] {
  game.handNumber += 1;
  const raised = blindLevelForHand(game.handNumber) > game.blindLevel;
  game.blindLevel = blindLevelForHand(game.handNumber);
  const { smallBlind, bigBlind } = GAME_CONFIG.blindLevels[game.blindLevel];
  const { button, small, big } = nextPositions(game.seats, game.buttonSeat, game.blindSeats ?? null);
  const deadSmallBlind = !game.seats.some((s) => s.seatIndex === small && s.status === 'active');
  game.buttonSeat = button;
  game.blindSeats = { small, big };
  game.hand = startHand(game.seats, button, game.handNumber, smallBlind, bigBlind, deadSmallBlind);
  game.status = GAME_STATES.BETTING;
  return [fromGm(game, 'GAME_ACTION', `Hand #${game.handNumber}: ${raised ? 'the blinds go up to' : 'blinds'} ${smallBlind}/${bigBlind}.${deadSmallBlind ? ' The small blind has left the table, so nobody posts it.' : ''}`), ...boardMessage(game, 0)];
}

/** Who went home with the hand that was just played. */
export const wentOut = (game: Pick<Game, 'seats' | 'handNumber'>): string[] =>
  game.seats.filter((s) => s.eliminatedInHand === game.handNumber).map((s) => s.name);

/** Pay out the pot and record the hand. Returns the result and how the log tells it. */
export function payOut(game: Game, hand: HandState): { result: HandResult; text: string } {
  const result = settleHand(hand);

  for (const seat of game.seats) {
    const delta = result.stackDeltas[seat.name];
    if (delta !== undefined) seat.stack += delta;
    if (seat.status === 'active' && seat.stack <= 0) {
      seat.status = 'eliminated';
      seat.eliminatedInHand = game.handNumber;
    }
  }

  // A showdown shows every live hand, winners and losers alike — folded pots show nothing.
  const { showdown } = result;

  const tell = tellOf(game, hand, result);
  const bond = bondOf(game, hand, result);
  const record: HandRecord = {
    handNumber: game.handNumber,
    winners: result.winners.map((w) => ({
      name: w.name,
      amountWon: w.amountWon,
      shownCards: w.shownCards ? [...w.shownCards] : undefined,
      hand: w.hand,
    })),
    potSize: result.winners.reduce((sum, w) => sum + w.amountWon, 0),
    board: [...hand.board],
    keyActions: hand.actionLog
      .map((a) => `${a.player} ${a.type}${a.amount ? ` ${a.amount}` : ''} (${a.street})`)
      .join(', '),
    eliminated: wentOut(game),
    ...(showdown ? { showdown } : {}),
    ...(tell ? { tell } : {}),
    ...(bond ? { bond } : {}),
    ...(hand.blind ? { duel: hand.blind } : {}),
    ...(result.returned ? { returned: result.returned } : {}),
  };
  game.handHistory = [...game.handHistory, record];
  game.status = GAME_STATES.HAND_RESULTS;

  const lines = result.winners.map(
    (w) =>
      `${w.name} wins ${w.amountWon.toLocaleString()}${w.hand ? ` with ${w.hand}` : ''}${
        w.shownCards ? ` (${w.shownCards.join(' ')})` : ''
      }`,
  );
  const busted = record.eliminated.length
    ? ` ${record.eliminated.join(', ')} ${record.eliminated.length > 1 ? 'are' : 'is'} out.`
    : '';
  // Losing showdown hands go on the record too — the table (and every bot's reads) sees them.
  const winnerSet = new Set(result.winners.map((w) => w.name));
  const shows = (showdown ?? [])
    .filter((s) => !winnerSet.has(s.name))
    .map((s) => `${s.name} shows ${s.hand} (${s.cards.join(' ')})`);
  const back = record.returned && showdown ? ` ${record.returned.amount.toLocaleString('en-US')} that nobody called went back to ${record.returned.name}.` : '';
  const text = `${lines.join('; ')}.${shows.length ? ` ${shows.join('; ')}.` : ''}${back}${busted}`;
  return { result, text };
}

function actionText(name: string, action: BettingAction, allIn: boolean): string {
  const end = allIn ? ' and is all in.' : '.';
  switch (action.type) {
    case 'fold':
      return `${name} folds.`;
    case 'check':
      return `${name} checks.`;
    case 'call':
      return `${name} calls${end}`;
    case 'bet':
      return `${name} bets ${action.amount?.toLocaleString()}${end}`;
    case 'raise':
      return `${name} raises to ${action.amount?.toLocaleString()}${end}`;
  }
}
