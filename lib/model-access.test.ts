import { describe, expect, it } from 'vitest';
import { resolveModelId, SUPPORTED_MODELS } from '@/config/models';
import { getFreeTierPolicy } from '@/config/tiers';
import {
  allowedCast,
  dealModels,
  deckCapacity,
  FREE_TIER_UNLIMITED,
  getCandidateModelIdsForTier,
  getModelPickerOptions,
  getPerGameModelLimit,
  validateModelUsageForTier,
} from './model-access';

const FREE_MODELS = [
  'claude-haiku',
  'deepseek-flash',
  'deepseek-pro',
  'fugu-max',
  'gemini-lite',
  'glm-flash',
  'gpt',
  'gpt-mini',
  'grok',
  'minimax',
  'mistral-flash',
  'mistral-nano',
  'muse-spark',
  'qwen-flash',
];

describe('free-tier price banding', () => {
  it('gives cheap models unlimited free-tier bots', () => {
    // deepseek-flash: $0.60 × 2.5 = $1.50; gpt-mini and the Mistral 5 models on sticker
    for (const id of ['deepseek-flash', 'gpt-mini', 'mistral-flash', 'mistral-nano', 'qwen-flash']) {
      expect(getFreeTierPolicy(id)).toEqual({ available: true, maxBotsPerGame: -1 });
    }
  });

  it('bands models by effective output price', () => {
    // deepseek-pro: $1.98 output × 2.5 thinking factor = $4.95 → single-bot band
    expect(getFreeTierPolicy('deepseek-pro')).toEqual({ available: true, maxBotsPerGame: 1 });
    // grok: $6 sticker, always-on reasoning (no factor) → single-bot band
    expect(getFreeTierPolicy('grok')).toEqual({ available: true, maxBotsPerGame: 1 });
    // gemini-flash: $7.50 since the slot moved to Gemini 4 Hydrogen (ai-agents 0.35.0) → not available
    expect(getFreeTierPolicy('gemini-flash')).toEqual({ available: false, maxBotsPerGame: 0 });
    // gemini-lite: $2.50 since ai-agents 0.56.0 (it was $1.50, unlimited) → single-bot band
    expect(getFreeTierPolicy('gemini-lite')).toEqual({ available: true, maxBotsPerGame: 1 });
    // gpt: $5 (GPT-6.1 Terra) → single-bot band
    expect(getFreeTierPolicy('gpt')).toEqual({ available: true, maxBotsPerGame: 1 });
    // claude-sonnet: $10 × 2.5 = $25 → not available
    expect(getFreeTierPolicy('claude-sonnet').available).toBe(false);
    // gpt-astra: $50 sticker → not available
    expect(getFreeTierPolicy('gpt-astra').available).toBe(false);
  });

  it('applies the kimi hand-set override despite its in-band sticker price', () => {
    expect(getFreeTierPolicy('kimi')).toEqual({ available: false, maxBotsPerGame: 0 });
  });
});

describe('models waiting for a yes', () => {
  it('keeps unmeasured newcomers off the free tier although their price would fit', () => {
    expect(getFreeTierPolicy('kimi-flash').available).toBe(false);
    expect(getFreeTierPolicy('minimax-flagship').available).toBe(false);
  });

  // A dependency update must not widen the free tier by itself: a new id here needs Alex's yes.
  it('offers exactly the free models Alex agreed to', () => {
    expect(getCandidateModelIdsForTier('free').sort()).toEqual(FREE_MODELS);
  });
});

describe('getPerGameModelLimit', () => {
  it('is unlimited on the paid tier', () => {
    expect(getPerGameModelLimit('claude-sonnet', 'paid')).toBe(FREE_TIER_UNLIMITED);
    expect(getPerGameModelLimit('gpt-astra', 'paid')).toBe(FREE_TIER_UNLIMITED);
  });

  it('throws on unknown models', () => {
    expect(() => getPerGameModelLimit('nope', 'free')).toThrow(/Unsupported/);
  });
});

describe('getCandidateModelIdsForTier', () => {
  it('excludes unavailable models on the free tier', () => {
    const ids = getCandidateModelIdsForTier('free');
    expect(ids).not.toContain('claude-sonnet');
    expect(ids).not.toContain('kimi');
    expect(ids).not.toContain('gpt-astra');
    expect(ids).not.toContain('gpt-astra');
    expect(ids).toContain('deepseek-pro');
  });

  it('offers the full catalog on paid', () => {
    const ids = getCandidateModelIdsForTier('paid');
    expect(ids).toContain('claude-sonnet');
    expect(ids).toContain('kimi');
    expect(ids).toContain('gpt-astra');
  });
});

describe('getModelPickerOptions', () => {
  it('shows the full catalog on free tier with unavailable models disabled', () => {
    const options = getModelPickerOptions('free');
    const claude = options.find((o) => o.id === 'claude-sonnet');
    expect(claude?.disabled).toBe(true);
    const deepseek = options.find((o) => o.id === 'deepseek-pro');
    expect(deepseek).toEqual({ id: 'deepseek-pro', disabled: false, suffix: '(1× per game)' });
  });

  it('enables everything on paid', () => {
    const options = getModelPickerOptions('paid');
    expect(options.every((o) => !o.disabled)).toBe(true);
  });
});

describe('deckCapacity', () => {
  it('sums per-model caps and reserves the GM slot', () => {
    // deepseek-pro 1 + grok 1 = 2; GM on grok eats grok's only slot → 1
    expect(deckCapacity(['deepseek-pro', 'grok'], 'free')).toBe(2);
    expect(deckCapacity(['deepseek-pro', 'grok'], 'free', 'grok')).toBe(1);
    expect(deckCapacity(['deepseek-pro'], 'paid')).toBe(FREE_TIER_UNLIMITED);
  });
});

describe('dealModels', () => {
  it('cycles freely on the paid tier', () => {
    const dealt = dealModels(['claude-sonnet'], 5, 'paid');
    expect(dealt).toEqual(['claude-sonnet', 'claude-sonnet', 'claude-sonnet', 'claude-sonnet', 'claude-sonnet']);
  });

  it('respects per-model caps on the free tier', () => {
    const dealt = dealModels(['deepseek-pro', 'grok'], 2, 'free');
    expect(dealt.filter((id) => id === 'deepseek-pro')).toHaveLength(1);
    expect(dealt.filter((id) => id === 'grok')).toHaveLength(1);
  });

  it('reserves a slot for the GM model', () => {
    // grok (1) reserved for GM → only deepseek's 1 remains
    expect(() => dealModels(['deepseek-pro', 'grok'], 2, 'free', 'grok')).toThrow(/cover only 1/);
  });

  it('throws when capacity cannot cover the bots', () => {
    expect(() => dealModels(['grok'], 2, 'free')).toThrow(/free tier/);
  });
});

describe('retired persisted ids', () => {
  it('all point at a model the catalog still has', () => {
    const live = new Set(SUPPORTED_MODELS.map((m) => m.id));
    for (const old of ['claude', 'gemini', 'deepseek', 'qwen', 'fugu', 'fugu-ultra', 'qwen-plus', 'mistral-magistral', 'mistral-medium', 'mistral-small', 'mistral-large', 'gemini-argon', 'gemini-pro']) {
      expect(live.has(resolveModelId(old)), old).toBe(true);
    }
  });

  it('resolve to their catalog ids everywhere a persisted id is read', () => {
    // 'claude' (pre-library id) is Claude 5 Sonnet: off the free tier, unlimited on paid.
    expect(getPerGameModelLimit('claude', 'free')).toBe(0);
    expect(getPerGameModelLimit('claude', 'paid')).toBe(FREE_TIER_UNLIMITED);
    expect(getFreeTierPolicy('deepseek')).toEqual(getFreeTierPolicy('deepseek-pro'));
    // Mistral 5 and Gemini 4 Neon took over the retired seats in ai-agents 0.43 and 0.50.
    expect(resolveModelId('mistral-small')).toBe('mistral-nano');
    expect(resolveModelId('mistral-large')).toBe('mistral-flash');
    expect(resolveModelId('gemini-pro')).toBe('gemini-neon');
    // An old and a new spelling of the same model share one free-tier cap.
    expect(() => validateModelUsageForTier('free', 'deepseek', ['deepseek-pro'])).toThrow(/once/);
  });
});

describe('validateModelUsageForTier', () => {
  it('counts the GM against free-tier caps', () => {
    // deepseek-pro capped at 1: GM takes it, the bot copy overflows
    expect(() => validateModelUsageForTier('free', 'deepseek-pro', ['deepseek-pro'])).toThrow(/once/);
    expect(() =>
      validateModelUsageForTier('free', 'deepseek-flash', ['deepseek-flash', 'deepseek-flash']),
    ).not.toThrow();
  });

  it('rejects free-tier-unavailable models', () => {
    expect(() => validateModelUsageForTier('free', 'deepseek-pro', ['claude-sonnet'])).toThrow(
      /not available on the free tier/,
    );
  });

  it('allows the full catalog on paid', () => {
    expect(() => validateModelUsageForTier('paid', 'claude-sonnet', ['gpt-astra', 'kimi'])).not.toThrow();
  });
});

describe('allowedCast', () => {
  it('keeps everybody on the paid tier', () => {
    const paid = SUPPORTED_MODELS.filter((m) => getPerGameModelLimit(m.id, 'free') === 0).map((m) => m.id);
    expect(allowedCast('paid', paid[0], [paid[0], paid[0]])).toEqual({ gm: paid[0], bots: [paid[0], paid[0]] });
  });

  it('replaces only what the free tier does not allow', () => {
    const [dear] = SUPPORTED_MODELS.filter((m) => getPerGameModelLimit(m.id, 'free') === 0).map((m) => m.id);
    const [open] = SUPPORTED_MODELS.filter((m) => getPerGameModelLimit(m.id, 'free') === FREE_TIER_UNLIMITED).map((m) => m.id);
    const cast = allowedCast('free', dear, [open, dear, dear, dear, open]);
    expect([cast.bots[0], cast.bots[4]]).toEqual([open, open]);
    expect(() => validateModelUsageForTier('free', cast.gm, cast.bots)).not.toThrow();
  });
});
