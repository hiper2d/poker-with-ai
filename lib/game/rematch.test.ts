import { describe, expect, it } from 'vitest';
import { buildBotSystemPrompt } from '@/lib/ai/prompts/bot-prompts';
import { viewGame } from '@/lib/game/players';
import type { Game } from '@/models/game';
import { rematchOf, rematchProblem } from './rematch';
import { gameWith } from './test-fixtures';

/** Paul won, Vex went last, Mara first, both to Paul. Rita is a person who had joined. */
function finished(over: Partial<Game> = {}): Game {
  const bot = gameWith({}).bots[0];
  return gameWith({
    status: 'GAME_OVER',
    createdBy: 'u',
    seats: [
      { seatIndex: 0, name: 'Paul', isHuman: true, player: 'u', stack: 40_000, status: 'active' },
      { seatIndex: 1, name: 'Rita', isHuman: true, player: 'rita', stack: 0, status: 'eliminated', eliminatedInHand: 3 },
      { seatIndex: 2, name: 'Vex', isHuman: false, stack: 0, status: 'eliminated', eliminatedInHand: 9 },
      { seatIndex: 3, name: 'Mara', isHuman: false, stack: 0, status: 'eliminated', eliminatedInHand: 2 },
    ],
    bots: [{ ...bot, summaries: ['old', 'Paul bluffs a lot.'], chatWatermark: 80, tokenUsage: { inputTokens: 1, outputTokens: 1, costUsd: 1 } }, { ...bot, name: 'Mara' }],
    handHistory: [2, 3, 9].map((handNumber) => ({ handNumber, winners: [{ name: 'Paul', amountWon: 9 }], potSize: 9, board: [], keyActions: '', eliminated: [] })),
    relations: {
      Vex: { Paul: { relation: 'dislikes', since: 7, reason: 'Vex lost 900 to Paul in hand #7.' }, Mara: { relation: 'likes', since: 4, reason: 'Mara was kind in hand #4.' }, Rita: { relation: 'hates', since: 1 } },
      Mara: { Paul: { relation: 'likes', since: 0, reason: 'Old friends.' } },
    },
    ...over,
  });
}

describe('rematch', () => {
  it('needs a finished night and a character', () => {
    expect(rematchProblem(finished())).toBeNull();
    expect(rematchProblem(finished({ status: 'HAND_RESULTS' }))).toMatch(/not over/);
    expect(rematchProblem(finished({ bots: [] }))).toMatch(/None/);
  });

  it('seats the host and the characters with new chips, and leaves the guests out', () => {
    const next = rematchOf(finished(), 'u');
    expect(next.seats.map((s) => [s.seatIndex, s.name, s.stack, s.status, s.player])).toEqual([
      [0, 'Paul', 10_000, 'active', 'u'], [1, 'Vex', 10_000, 'active', undefined], [2, 'Mara', 10_000, 'active', undefined],
    ]);
    expect(next.oldSeats).toEqual([0, 2, 3]);
    expect(next.bots[0]).toMatchObject({ summaries: [], chatWatermark: 0 });
    expect(next.bots[0].tokenUsage).toBeUndefined();
    expect([next.night, rematchOf(finished({ night: 2 }), 'u').night]).toEqual([2, 3]);
  });

  it('keeps what they feel, and being sent home costs one step', () => {
    const { relations } = rematchOf(finished(), 'u');
    expect(relations).toEqual({
      Vex: { Paul: { relation: 'hates', since: 0, reason: 'Paul sent Vex home last time.' }, Mara: { relation: 'likes', since: 0, reason: 'Mara was kind last time.' } },
      Mara: {},
    });
  });

  it('starts the first to go cautious and everybody else as usual', () => {
    const { playStyles } = rematchOf(finished(), 'u');
    expect([playStyles.Vex.style, playStyles.Mara.style]).toEqual(['steady', 'cautious']);
  });

  it('tells each bot how it went, and no player what the bot wrote down', () => {
    const game = finished();
    const next = { ...game, ...rematchOf(game, 'u') };
    const prompt = buildBotSystemPrompt(next, next.bots[0]);
    expect(prompt).toContain('Paul won that night. You came in 2nd, and Paul sent you home.');
    expect(prompt).toContain('Paul bluffs a lot.');
    expect(buildBotSystemPrompt(game, game.bots[0])).not.toContain('last time you met');
    expect(JSON.stringify(viewGame(next, 'u'))).not.toContain('Paul bluffs a lot.');
  });
});
