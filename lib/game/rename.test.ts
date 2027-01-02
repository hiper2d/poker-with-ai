import { describe, expect, it } from 'vitest';
import { withNewNames } from './rename';
import type { GamePreview } from '@/models/preview';

const character = (name: string, over = {}) => ({ name, gender: 'f', story: `${name} owes Rita money.`, personaId: 'p', visualDescription: '', modelId: 'm', ...over });
const preview = (...names: string[]): GamePreview => ({
  scene: "Rita's chair is the last one. Ritalin is on the table. Silas waits.",
  characters: [
    character(names[0], { playStyleReason: 'Silas laughed.', relations: [{ toward: 'rita', relation: 'hates', reason: 'Rita lied.' }, { toward: 'Silas', relation: 'likes', reason: 'Silas paid.' }] }),
    character(names[1]),
  ],
});
const dealt = { you: 'Rita', characters: ['Mara', 'Silas'] };

describe('withNewNames', () => {
  it('leaves everything alone when nobody was renamed', () => {
    const same = preview('Mara', 'Silas');
    expect(withNewNames(same, dealt, 'Rita ')).toBe(same);
  });
  it('puts the new names into the story and into the relations', () => {
    const now = withNewNames(preview('Mara', 'Otto'), dealt, 'Victor');
    expect(now.scene).toBe("Victor's chair is the last one. Ritalin is on the table. Otto waits.");
    expect(now.characters[0]).toMatchObject({
      name: 'Mara', story: 'Mara owes Victor money.', playStyleReason: 'Otto laughed.',
      relations: [{ toward: 'Victor', reason: 'Victor lied.' }, { toward: 'Otto', reason: 'Otto paid.' }],
    });
  });
  it('can swap two names, and knows a name from a word', () => {
    expect(withNewNames(preview('Mara', 'Rita'), dealt, 'Silas').scene).toBe("Silas's chair is the last one. Ritalin is on the table. Rita waits.");
    const will = { ...preview('Mara', 'Silas'), scene: 'Will says it will rain.' };
    expect(withNewNames(will, { ...dealt, you: 'Will' }, 'Bo').scene).toBe('Bo says it will rain.');
    expect(withNewNames({ ...will, scene: 'Here sits alex. Alex waits.' }, { ...dealt, you: 'alex' }, 'Bo').scene).toBe('Here sits Bo. Bo waits.');
  });
});
