'use client';

import { useEffect } from 'react';
import { checkDevice } from '@/app/actions/device-actions';
import { collectSignals } from '@/lib/duplicates/collect';

const ID = 'poker-device';
const DONE = 'poker-device-checked';

/**
 * Runs the device check for a signed-in free player, once a day per browser and account. Visitors who
 * only read are never checked, and /privacy says so. It shows nothing and never gets in the way.
 */
export default function DeviceCheck({ account }: { /** Any value that differs between accounts. */ account: string }) {
  useEffect(() => {
    const run = async () => {
      const today = `${new Date().toISOString().slice(0, 10)} ${account}`;
      if (localStorage.getItem(ID) && localStorage.getItem(DONE) === today) return;
      const id = await checkDevice(localStorage.getItem(ID), collectSignals());
      if (!id) return;
      localStorage.setItem(ID, id);
      localStorage.setItem(DONE, today);
    };
    run().catch(() => {}); // storage blocked, or offline: the limits hold without it
  }, [account]);
  return null;
}
