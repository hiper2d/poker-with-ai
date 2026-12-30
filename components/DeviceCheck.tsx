'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { checkDevice } from '@/app/actions/device-actions';
import { collectSignals } from '@/lib/duplicates/collect';

const ID = 'poker-device';
const DONE = 'poker-device-checked';

/** The browser may refuse its storage. The check then runs on the cookie alone. */
function stored(key: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Runs the device check for a signed-in free player: once a day per browser and account, and whenever
 * the page for a new table or an invite opens, because the server wants a recent check there. Visitors who only
 * read are never checked, and /privacy says so. It shows nothing.
 */
export default function DeviceCheck({ account }: { /** Any value that differs between accounts. */ account: string }) {
  const path = usePathname();
  const opening = path === '/games/new' || path.endsWith('/join');
  useEffect(() => {
    const today = `${new Date().toISOString().slice(0, 10)} ${account}`;
    if (!opening && stored(ID) && stored(DONE) === today) return;
    checkDevice(stored(ID), collectSignals())
      .then((id) => {
        if (!id) return;
        stored(ID, id);
        stored(DONE, today);
      })
      .catch(() => {}); // offline: asked again on the next page
  }, [account, opening]);
  return null;
}
