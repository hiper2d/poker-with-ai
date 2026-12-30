'use client';

import { useEffect, useState } from 'react';
import { inviteLink } from '@/app/actions/join-actions';
import { Button } from '@/components/ui';

/** The host's link for a friend. */
export default function InviteDialog({ gameId, onClose }: { gameId: string; onClose: () => void }) {
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (renew: boolean) => {
    setBusy(true);
    try {
      const path = await inviteLink(gameId, renew);
      setLink(`${window.location.origin}${path}`);
      setNote(renew ? 'The old link no longer works.' : '');
    } catch {
      setNote('The link could not be made. Try again in a moment.');
    }
    setBusy(false);
  };
  useEffect(() => {
    let gone = false;
    inviteLink(gameId).then(
      (path) => !gone && setLink(`${window.location.origin}${path}`),
      () => !gone && setNote('The link could not be made. Try again in a moment.'),
    );
    return () => {
      gone = true;
    };
  }, [gameId]);

  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => setNote('Copied. Send it to your friend.'),
      () => setNote('Copying is blocked here. Select the link and copy it.'),
    );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5 backdrop-blur-md" onClick={onClose}>
      <div role="dialog" aria-label="Invite a friend" className="r-md w-full max-w-md border border-line bg-panel p-5 shadow-theme" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-serif text-2xl leading-tight text-cream">Invite a friend</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-sage">
          Your friend takes the place of one of the characters, with the chips that are there. They can sit down between two hands.
          From then on you share what the characters cost in equal parts, each from your own balance or free play.
        </p>
        <input
          readOnly
          aria-label="Invite link"
          value={link}
          placeholder="Making a link..."
          onFocus={(e) => e.target.select()}
          className="r-sm mt-4 w-full border border-line bg-transparent px-3 py-2.5 text-[14px] text-cream outline-none focus:border-gold"
        />
        <p role="status" className="mt-2 min-h-5 text-[13px] text-gold-pale">{note}</p>
        <div className="mt-3 flex flex-wrap gap-2.5">
          <Button variant="gold" onClick={copy} disabled={!link}>Copy the link</Button>
          <Button variant="dark" onClick={() => void load(true)} disabled={busy}>Make a new link</Button>
          <Button variant="dark" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}
