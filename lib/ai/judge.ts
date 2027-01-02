/**
 * The judge of table talk: one call that says what somebody's words do to the bots who hear them.
 * Server-only. The questions and the rules are in lib/game/talk.ts.
 *
 * It never throws and never stops a lane. Without a judge, words simply change nothing this time.
 */
import { decide, DECISION_MODELS, type ChoiceAnswer, type DecisionModelId } from '@hiper2d/ai-agents/decisions';
import type { ApiKeyMap } from '@/config/models';
import { recordScreenUsage } from '@/lib/cost-tracking';
import { updateFeelings, type Feelings } from '@/lib/game/feelings';
import { asFarAsItGoes, heardEnough, tooEarly, readAnswers, readClaims, talkCase, talkChanges, type TalkCase } from '@/lib/game/talk';
import { proofOf } from '@/lib/game/word';
import { fakeAnswers } from '@/lib/local/fake-judge';
import { isLocalPlay } from '@/lib/local/mode';
import { logger } from '@/lib/logging/logger';
import { getJevApiKey, JEV_API_KEY_NAME } from '@/lib/screen/jev-client';
import { assertTableCanPay } from '@/lib/spend-guard';
import type { Claim, Game, GameMessage } from '@/models/game';

/** The second one is asked when the first has no key or fails. */
const JUDGES: DecisionModelId[] = ['jev', 'openai-decisions'];
/** The player may be waiting for the next hand. */
const TIMEOUT_MS = 2_500;

async function askJudge(game: Game, talk: TalkCase, apiKeys: ApiKeyMap): Promise<Record<string, ChoiceAnswer | undefined> | null> {
  await assertTableCanPay(game.id, game.createdBy);
  if (isLocalPlay()) return fakeAnswers(talk);
  const keys = { ...apiKeys, [JEV_API_KEY_NAME]: getJevApiKey(apiKeys) ?? undefined } as ApiKeyMap;
  for (const judge of JUDGES) {
    const { apiKeyName } = DECISION_MODELS[judge];
    if (!(keys as Record<string, string | undefined>)[apiKeyName]) continue;
    try {
      const result = await decide(judge, keys, talk.evidence, talk.questions, {
        timeoutMs: TIMEOUT_MS,
        optionalQuestions: Object.keys(talk.questions),
      });
      try {
        await recordScreenUsage(game, result.model, apiKeyName, {
          inputTokens: result.inputTokens, outputTokens: 0, totalTokens: result.inputTokens,
          costUSD: result.costUSD, durationMs: result.durationMs,
        }, 'judge');
      } catch (error) {
        logger.warn('talk judge not billed', { gameId: game.id, judge, error: String(error) });
      }
      return result.answers;
    } catch (error) {
      logger.warn('talk judge failed', { gameId: game.id, judge, error: String(error) });
    }
  }
  return null;
}

export interface Heard {
  /** As stored afterwards. */
  feelings: Feelings;
  /** Bots whom these words would have moved, but words already did in this hand. */
  enough: string[];
  /** Bots who can't get any further in that direction. */
  full: string[];
  /** Who liked the words, but takes longer to become a close friend. */
  early: string[];
  /** What the speaker was heard to claim about their own cards. */
  claim?: Claim;
}

/** Judge `said` and move the bots. Null when nothing was judged. */
export async function hearWords(game: Game, said: GameMessage[], earlier: GameMessage[], apiKeys: ApiKeyMap): Promise<Heard | null> {
  try {
    const talk = talkCase(game, said, earlier);
    const answers = talk && (await askJudge(game, talk, apiKeys));
    if (!answers) return null;
    const nudges = readAnswers(talk.pairs, answers);
    const claims = readClaims(game, talk.claims, answers);
    // The words belong to their hand. If the table has moved on, they come too late.
    let enough: string[] = [];
    let full: string[] = [];
    let early: string[] = [];
    const feelings = await updateFeelings(game.id, (fresh) => {
      if (fresh.handNumber !== game.handNumber) return { styles: [], relations: [] };
      enough = heardEnough(fresh, nudges);
      full = asFarAsItGoes(fresh, nudges);
      early = tooEarly(fresh, nudges).filter((n) => !enough.includes(n));
      // The cards may have been seen while the judge was still listening.
      const proof = fresh.status === 'BETTING' ? null : proofOf(fresh, claims);
      return { ...talkChanges(fresh, nudges), claims, ...(proof ? { proof } : {}) };
    });
    return { feelings, enough, full, early, ...(claims[0] ? { claim: claims[0] } : {}) };
  } catch (error) {
    logger.warn('table talk not judged', { gameId: game.id, error: String(error) });
    return null;
  }
}
