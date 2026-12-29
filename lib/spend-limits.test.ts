import { describe, expect, it } from 'vitest';
import { addFreeDailySpend, applySpending } from '@/lib/spending';
import { DEFAULT_SPEND_LIMITS, limitsFromConfig, reachedLimit } from './spend-limits';

const NOON = Date.UTC(2026, 11, 29, 12);
const limits = DEFAULT_SPEND_LIMITS;
const spent = (usd: number, at = NOON) => ({
  tier: 'free',
  dailySpend: addFreeDailySpend(undefined, usd, at),
  spendings: applySpending(undefined, new Date(at).toISOString().slice(0, 7), usd, 'free'),
});

describe('free play limits', () => {
  it('are the numbers Alex gave', () => {
    expect(limits).toEqual({ dailyUsd: 3, monthlyUsd: 12, poolDailyUsd: 5 });
  });

  it('let a player through until the day is spent, and again after midnight UTC', () => {
    expect(reachedLimit(undefined, undefined, limits, NOON)).toBeNull();
    expect(reachedLimit(spent(2.99), undefined, limits, NOON)).toBeNull();
    const stop = reachedLimit(spent(3), undefined, limits, NOON);
    expect(stop?.scope).toBe('day');
    expect(stop?.resetsAt).toBe(Date.UTC(2026, 11, 30));
    expect(reachedLimit(spent(3), undefined, limits, stop!.resetsAt)).toBeNull();
  });

  it('name the month when both are spent, because tomorrow would not help', () => {
    const user = { ...spent(3), spendings: applySpending(undefined, '2026-12', 12, 'free') };
    const stop = reachedLimit(user, undefined, limits, NOON);
    expect(stop?.scope).toBe('month');
    expect(stop?.resetsAt).toBe(Date.UTC(2027, 0, 1));
  });

  it('stop everybody when the shared pool is empty', () => {
    const pool = addFreeDailySpend(addFreeDailySpend(undefined, 3, NOON), 2, NOON);
    expect(reachedLimit(undefined, pool, limits, NOON)?.scope).toBe('pool');
    expect(reachedLimit(undefined, pool, limits, Date.UTC(2026, 11, 30))).toBeNull();
  });

  it('leave paid players alone while they have a balance', () => {
    const pool = addFreeDailySpend(undefined, 100, NOON);
    expect(reachedLimit({ ...spent(50), tier: 'paid', balance: 0.01 }, pool, limits, NOON)).toBeNull();
    expect(reachedLimit({ tier: 'paid', balance: 0 }, undefined, limits, NOON)?.scope).toBe('balance');
  });

  it('count only what was spent on the free tier', () => {
    const user = { tier: 'free', spendings: applySpending(undefined, '2026-12', 40, 'paid') };
    expect(reachedLimit(user, undefined, limits, NOON)).toBeNull();
  });
});

describe('limitsFromConfig', () => {
  it('can lower a cap or stop free play, never raise one', () => {
    expect(limitsFromConfig({ pokerFreeDailySpendUSD: 1, pokerFreePoolDailySpendUSD: 50 })).toEqual({ dailyUsd: 1, monthlyUsd: 12, poolDailyUsd: 5 });
    const off = limitsFromConfig({ pokerFreePoolDailySpendUSD: 0 });
    expect(reachedLimit(undefined, undefined, off, NOON)?.scope).toBe('pool');
  });

  it('keeps the defaults for a missing or broken value, and ignores werewolf\'s fields', () => {
    for (const data of [undefined, {}, { pokerFreeDailySpendUSD: 'lots' }, { pokerFreeDailySpendUSD: -1 }, { freeDailySpendUSD: 0 }]) {
      expect(limitsFromConfig(data)).toEqual(limits);
    }
  });
});
