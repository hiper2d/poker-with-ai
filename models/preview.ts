import type { StartingRelation } from '@/lib/game/relations';

export interface GamePreviewInput {
  theme: string;
  humanPlayerName: string;
  playerCount: number; // 2..8 including the human
  botModelIds: string[]; // deck the bots' models are dealt from
  gmModelId: string;
  /** Optional art direction for portraits and scenes (image prompts only, never the story). */
  artStyle?: string;
}

export interface CharacterPreview {
  name: string;
  gender: string;
  story: string;
  personaId: string;
  /** Appearance only — becomes this character's portrait prompt. Editable like the story. */
  visualDescription: string;
  /** How they play as the game begins, and why (lib/game/play-style.ts). */
  playStyle?: string;
  playStyleReason?: string;
  /** Whom they already like or dislike (lib/game/relations.ts). */
  relations?: StartingRelation[];
  modelId: string; // dealt from the deck, editable in the preview UI later
}

export interface GamePreview {
  scene: string;
  characters: CharacterPreview[];
  /** Set when the content screen judged the art style undrawable and set it aside. */
  artStyleNotice?: string;
}
