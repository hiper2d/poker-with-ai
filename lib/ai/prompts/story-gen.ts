import { z } from 'zod';
import { PERSONAS } from '@/config/personas';
import { PLAY_STYLES } from '@/lib/game/play-style';
import { RELATIONS } from '@/lib/game/relations';

export const StoryGenSchema = z.object({
  scene: z
    .string()
    .describe('2-4 sentences: why these characters gathered at this table and what is at stake'),
  players: z.array(
    z.object({
      name: z.string().describe('Short unique first name or alias'),
      gender: z.string(),
      story: z.string().describe('3-5 sentences of character background and table demeanor'),
      personaId: z.string().describe('One of the allowed persona ids'),
      visualDescription: z
        .string()
        .describe('1-2 sentences, appearance only: face, hair, build, clothing, a signature item'),
      playStyle: z.string().describe('How they play as the night begins: scared, cautious, steady, bold or reckless'),
      playStyleReason: z
        .string()
        .describe('Why, in one short sentence in the third person that the whole table may read'),
      relations: z
        .array(
          z.object({
            toward: z.string().describe('The exact name of another player'),
            relation: z.string().describe('hates, dislikes, likes or close friend'),
            reason: z.string().describe('Why, in one short sentence in the third person that the whole table may read'),
          }),
        )
        .describe('Up to two people this character already has feelings about. Empty for most characters'),
    }),
  ),
});

export type StoryGenResult = z.infer<typeof StoryGenSchema>;

export function buildStoryGenSystemPrompt(): string {
  const personaList = PERSONAS.map((p) => `- ${p.id}: ${p.label}`).join('\n');
  return `You are the Game Master of an AI poker night: a No-Limit Hold'em sit-n-go between colorful characters.
You will be given a theme, the human player's name, and how many bot characters to create.

Rules:
- Invent a scene: why exactly these characters sat down at this table tonight and what is at stake. Mention the human player by name as one of the participants.
- For known fictional universes, use canonical character names from that universe.
- Every character gets a distinct poker persona from this list (use the id verbatim, spread them out — no duplicates until all are used):
${personaList}
- Names must be unique, short, and never equal to the human player's name.
- Write stories in the second person ("You are...") — they are private briefings for each character.
- Give every character a visualDescription: what a portrait painter needs and nothing else — face, hair, build, clothing, one signature item. No name, no backstory, no poker persona. Keep everyone clothed and adult.
- Give every character a playStyle for the start of the night (${PLAY_STYLES.join(', ')}) and a playStyleReason that follows from their story, like "Vex just sold his boat to be here." Mix them: at most half the table is steady. The human player reads the reason, so keep secrets out of it.
- Some of them know each other. Give the table two to four relations in all (${RELATIONS.filter((r) => r !== 'neutral').join(', ')}), each with a reason from their stories, like "Mara still owes Vex for the boat." They need not be mutual. At most one is about the human player, and it is never hates or close friend. The player reads these reasons, too.
- The visualDescription must be an ORIGINAL look in the spirit of the setting. For a character from a film, a TV show or a game, never describe the actor who played them or their famous screen costume and trademark features — image models refuse to draw a real person's likeness.`;
}

export function buildStoryGenUserPrompt(theme: string, humanName: string, botCount: number): string {
  return `Theme: ${theme}\nHuman player: ${humanName}\nCreate exactly ${botCount} bot characters. ${humanName} is already at the table — do NOT include them in players.\nFill in the scene field first, then the players.`;
}
