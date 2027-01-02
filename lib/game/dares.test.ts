import { describe, expect, it } from 'vitest';
import { talkChanges } from '@/lib/game/talk';
import type { Game, GameMessage, HandRecord } from '@/models/game';
import { daresDone, daresOf, type Dare } from './dares';
import { gameWith, msg } from './test-fixtures';

const win = (handNumber: number, name: string, over: Partial<HandRecord> & { hand?: string; amountWon?: number } = {}): HandRecord => ({
  handNumber, winners: [{ name, amountWon: over.amountWon ?? 300, hand: over.hand }], potSize: 300, board: [], keyActions: '', eliminated: [],
  ...(over.hand ? { showdown: [] } : {}),
});
/** The first table of some that has this dare. */
function tableWith(id: string, over: Partial<Game> = {}) {
  for (let n = 0; n < 200; n++) {
    const game = gameWith({ id: `dune-${n}`, ...over });
    if (daresOf(game, []).some((d) => d.id === id)) return game;
  }
  throw new Error(`no table has ${id}`);
}
const state = (game: Game, id: string, messages: GameMessage[] = []): Dare['state'] => daresOf(game, messages).find((d) => d.id === id)!.state;

describe('daresOf', () => {
  it('gives every table three, the same ones every time, and not everybody the same', () => {
    const seen = new Map<string, number>();
    for (let n = 0; n < 300; n++) {
      const game = gameWith({ id: `dune-${n}` });
      const dares = daresOf(game, []);
      expect(dares).toHaveLength(3);
      expect(daresOf(game, [])).toEqual(dares);
      for (const d of dares) seen.set(d.text, (seen.get(d.text) ?? 0) + 1);
      // Two different people, so that nobody has to be provoked and sent home at once.
      const [talk, rival] = dares;
      for (const name of ['Vex', 'Mara']) if (talk.text.includes(name)) expect(rival.text).not.toContain(name);
    }
    for (const count of seen.values()) expect(count).toBeGreaterThan(20);
    expect(seen.size).toBe(2 * 2 + 1 + 2 + 4);
  });

  it('has none without characters', () => {
    expect(daresOf(gameWith({ bots: [] }), [])).toEqual([]);
  });

  it('reads the words that talking really leaves in the log', () => {
    for (const [id, push, from] of [['reckless', 'provokes', 'bold'], ['scared', 'frightens', 'cautious']] as const) {
      const game = tableWith(id);
      const listener = game.bots.find((b) => daresOf(game, [])[0].text.includes(b.name))!.name;
      game.seats = game.seats.map((s) => ({ ...s, status: 'active' }));
      game.playStyles = { [listener]: { style: from, since: 0 } };
      const changes = talkChanges(game, [{ listener, speaker: 'Paul', style: { push, probability: 0.9 } }]);
      const says = changes.styles.map((c, i) => msg(i, 'PLAY_STYLE', c.text, 'GM'));
      expect(state(game, id)).toBe('open');
      expect(state(game, id, says)).toBe('done');
      // Somebody else's words are somebody else's work.
      const others = says.map((m) => ({ ...m, msg: String(m.msg).replace('Paul', 'Rita') }));
      expect(state(game, id, others)).toBe('open');
    }
    for (const [id, text] of [['reckless', "NAME folded to Paul's bluff and is reckless now."], ['scared', 'NAME saw how strong Paul was and is scared now.']]) {
      const game = tableWith(id);
      const listener = game.bots.find((b) => daresOf(game, [])[0].text.includes(b.name))!.name;
      game.seats = game.seats.map((x) => ({ ...x, status: 'active' }));
      const log = (who: string) => [msg(1, 'PLAY_STYLE', text.replace('NAME', who), 'GM')];
      expect(state(game, id, log(listener))).toBe('done');
      expect(state(game, id, log('Somebody'))).toBe('open');
    }
    const game = tableWith('friend', { relations: { Vex: { Paul: { relation: 'likes', since: 0 } } } });
    const { relations } = talkChanges(game, [{ listener: 'Vex', speaker: 'Paul', relation: 'warmer' }]);
    expect(state(game, 'friend', relations.map((c, i) => msg(i, 'RELATION', c.text, 'GM')))).toBe('done');
  });

  it('says how far a mood or a friendship is', () => {
    const scared = tableWith('scared');
    const listener = scared.bots.find((b) => daresOf(scared, [])[0].text.includes(b.name))!.name;
    const now = (style: 'steady' | 'cautious' | 'scared') => daresOf({ ...scared, playStyles: { [listener]: { style, since: 1 } } }, [])[0].now;
    expect(now('steady')).toBe(`${listener} is steady now. 2 more steps.`);
    expect(now('cautious')).toBe(`${listener} is cautious now. One more step.`);
    expect(now('scared')).toBe(`${listener} is scared now, but that wasn't you.`);
    const friend = tableWith('friend');
    expect(daresOf(friend, [])[0].now).toBeUndefined();
    expect(daresOf({ ...friend, relations: { Vex: { Paul: { relation: 'likes', since: 1 } } } }, [])[0].now).toBe('Vex likes you already. One more step.');
  });

  it('speaks up when one is within reach', () => {
    const near = (game: Game, id: string) => daresOf(game, []).find((d) => d.id === id)!;
    const moods = tableWith('reckless');
    const listener = moods.bots.find((b) => daresOf(moods, [])[0].text.includes(b.name))!.name;
    const mood = (style: 'steady' | 'bold' | 'reckless') => near({ ...moods, playStyles: { [listener]: { style, since: 1 } } }, 'reckless').near;
    expect([mood('steady'), mood('bold'), mood('reckless')]).toEqual([undefined, true, undefined]);

    const friend = (since: number) => near(tableWith('friend', { handNumber: 4, relations: { Vex: { Paul: { relation: 'likes', since } } } }), 'friend').near;
    expect([friend(3), friend(1)]).toEqual([undefined, true]);

    const streak = (...winners: string[]) => near(tableWith('streak', { handHistory: winners.map((w, i) => win(i + 1, w)) }), 'streak');
    expect(streak('Paul', 'Paul')).toMatchObject({ near: true, now: 'You won the last 2. One more.' });
    expect(streak('Paul', 'Paul', 'Vex').near).toBeUndefined();
    expect(streak('Paul', 'Paul', 'Paul')).toMatchObject({ state: 'done' });
    expect(streak('Paul', 'Paul', 'Paul', 'Vex', 'Paul', 'Paul').near).toBeUndefined();

    const base = gameWith({ rival: 'Vex' });
    const rival = (vex: number, paul = 10_000, over: Partial<Game> = {}) =>
      near({ ...base, ...over, seats: base.seats.map((s) => (s.name === 'Vex' ? { ...s, stack: vex } : s.name === 'Paul' ? { ...s, stack: paul } : s)) }, 'rival');
    expect(rival(900)).toMatchObject({ near: true, now: 'Vex is down to 900, and you have enough to take it all.' });
    expect(rival(1_100).near).toBeUndefined();
    expect(rival(1_100, 10_000, { blindLevel: 1 }).near).toBe(true);
    expect(rival(900, 400).near).toBeUndefined();
    expect(rival(900, 10_000, { status: 'GAME_OVER' })).toMatchObject({ state: 'missed' });
    expect(rival(900, 10_000, { status: 'GAME_OVER' }).near).toBeUndefined();
  });

  it('knows who sent the rival home', () => {
    const base = gameWith({});
    const rival = daresOf(base, [])[1].text.includes('Vex') ? 'Vex' : 'Mara';
    const seats = base.seats.map((s) => (s.name === rival ? { ...s, status: 'eliminated' as const, eliminatedInHand: 3 } : { ...s, status: 'active' as const }));
    expect(state({ ...base, seats, handHistory: [win(3, 'Paul')] }, 'rival')).toBe('done');
    expect(state({ ...base, seats, handHistory: [win(3, 'Somebody')] }, 'rival')).toBe('missed');
  });

  it('is after whoever sent the player home the night before', () => {
    for (let n = 0; n < 20; n++) {
      const [talk, rival] = daresOf(gameWith({ id: `dune-${n}`, rival: 'Mara' }), []);
      expect(rival.text).toBe('Send Mara home, as they did to you');
      expect(talk.text).not.toContain('Mara');
    }
    // A friend took Mara's place, or an old night's name.
    expect(daresOf(gameWith({ rival: 'Zed' }), [])[1].text).toMatch(/^Send (Vex|Mara) home yourself$/);
  });

  it('counts hands in a row, pots without a call, and showdowns with nothing', () => {
    const streak = tableWith('streak');
    expect(state({ ...streak, handHistory: [win(1, 'Paul'), win(2, 'Paul'), win(3, 'Vex'), win(4, 'Paul')] }, 'streak')).toBe('open');
    expect(state({ ...streak, handHistory: [win(1, 'Vex'), win(2, 'Paul'), win(3, 'Paul'), win(4, 'Paul')] }, 'streak')).toBe('done');
    const steal = tableWith('steal');
    expect(state({ ...steal, handHistory: [win(1, 'Paul', { amountWon: 1_400 }), win(2, 'Paul', { amountWon: 5_000, hand: 'Flush, A High' })] }, 'steal')).toBe('open');
    expect(state({ ...steal, handHistory: [win(1, 'Paul', { amountWon: 1_500 })] }, 'steal')).toBe('done');
    const nothing = tableWith('nothing');
    for (const [hand, is] of [['Flush, A High', 'open'], ['Straight, 10 High', 'open'], ['Pair, 2\'s', 'open'], ['10 High (8 kicker)', 'done'], ['A High', 'done']] as const) {
      expect(state({ ...nothing, handHistory: [win(1, 'Paul', { hand })] }, 'nothing')).toBe(is);
    }
  });

  it('closes what is open when the player is out, and keeps what is done', () => {
    const game = tableWith('streak', { handHistory: [win(1, 'Paul'), win(2, 'Paul'), win(3, 'Paul')] });
    game.seats = game.seats.map((s) => (s.name === 'Paul' ? { ...s, status: 'eliminated', eliminatedInHand: 4 } : s));
    expect(daresOf(game, [msg(1, 'BOT_ANSWER', 'Bye.')]).map((d) => d.state)).toEqual(['missed', expect.any(String), 'done']);
    expect(daresDone(daresOf(game, []))).toBe('You won 3 hands in a row.');
    expect(daresDone([])).toBeNull();
  });
});
