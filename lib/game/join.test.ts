import { describe, expect, it } from 'vitest';
import type { Game } from '@/models/game';
import { freePlaces, joinProblem, sitDown } from './join';
import { viewGame } from './players';
import { gameWith } from './test-fixtures';

const table = (over: Partial<Game> = {}) =>
  gameWith({
    createdBy: 'host@x.test',
    chatQueue: [{ actor: 'Vex', kind: 'CHAT_REPLY' }, { actor: 'Lou', kind: 'CHAT_REPLY' }],
    playStyles: { Vex: { style: 'bold', since: 1 }, Lou: { style: 'scared', since: 1 } },
    relations: { Vex: { Paul: { relation: 'hates', since: 1 } }, Lou: { Vex: { relation: 'likes', since: 1 }, Paul: { relation: 'likes', since: 1 } } },
    ...over,
  });
const rita = { email: 'rita@x.test', name: ' Rita ', place: 'Vex' };

describe('sitting down in a character\'s place', () => {
  it('keeps the seat and the chips, and takes the character out of everything else', () => {
    const game = { ...table(), ...sitDown(table(), rita) };
    expect(game.seats[1]).toEqual({ seatIndex: 1, name: 'Rita', isHuman: true, player: 'rita@x.test', stack: 10_000, status: 'active' });
    expect(JSON.stringify([game.bots, game.chatQueue, game.playStyles, game.relations])).not.toContain('Vex');
    expect(game.relations).toEqual({ Lou: { Paul: { relation: 'likes', since: 1 } } });
    expect(viewGame(game, 'rita@x.test').humanPlayerName).toBe('Rita');
    expect(game.guests).toEqual(['rita@x.test']);
    expect(JSON.stringify(viewGame({ ...game, invite: 'secret' }, 'rita@x.test'))).not.toMatch(/secret|host@|"guests"/);
  });

  it('is possible between two hands, once, and only where a character still plays', () => {
    expect(freePlaces(table())).toEqual(['Vex']);
    expect(joinProblem(table(), rita)).toBeNull();
    expect(joinProblem({ ...table(), ...sitDown(table(), rita) }, rita)).toMatch('already sit');
    expect(joinProblem(table(), { ...rita, place: 'Mara' })).toMatch('is taken');
    expect(joinProblem(table({ status: 'BETTING', hand: {} as Game['hand'] }), rita)).toMatch('being played');
    expect(joinProblem(table({ status: 'GAME_OVER' }), rita)).toMatch('no free place');
  });

  it('needs a name nobody has, those who went out included', () => {
    for (const name of ['', 'paul', 'Mara', 'VEX', 'gm', 'x'.repeat(25)]) expect(joinProblem(table(), { ...rita, name })).not.toBeNull();
  });

  it('waits while the character is speaking', () => {
    const talking = table({ leases: { Vex: { token: 't', until: 100 } } });
    expect(joinProblem(talking, rita, 50)).toMatch('just saying');
    expect(joinProblem(talking, rita, 150)).toBeNull();
  });
});
