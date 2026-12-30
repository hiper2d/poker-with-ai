'use server';

import { randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { auth } from '@/auth';
import { noteDevice } from '@/lib/duplicates/check';
import { logger } from '@/lib/logging/logger';

const COOKIE = 'poker_device';
const COOKIE_SECONDS = 400 * 24 * 60 * 60; // the longest that browsers allow
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * The check that one person gets one free allowance (lib/duplicates). Called by
 * components/DeviceCheck.tsx for a signed-in free player, once a day. Returns the browser's id: the
 * cookie wins, then what the page still had in its storage, then a new one, so the id is only
 * lost when both are cleared.
 */
export async function checkDevice(stored: unknown, signals: unknown): Promise<string | null> {
  const email = (await auth())?.user?.email;
  if (!email) return null;
  const jar = await cookies();
  const id = [jar.get(COOKIE)?.value, stored].find((v): v is string => typeof v === 'string' && ID.test(v)) ?? randomUUID();
  jar.set(COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: COOKIE_SECONDS });
  const sent = await headers();
  // Vercel writes these itself and drops what a client sends under the same name.
  const ip = (sent.get('x-vercel-forwarded-for') ?? sent.get('x-forwarded-for') ?? sent.get('x-real-ip') ?? '').split(',')[0].trim();
  try {
    await noteDevice({ id, email, ip: ip || undefined, signals });
  } catch (error) {
    logger.warn('the device check failed', { error: String(error) });
    return null; // asked again on the next page
  }
  return id;
}
