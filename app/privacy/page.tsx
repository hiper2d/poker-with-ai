import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CapsLabel } from '@/components/ui';
import { GAME_CONFIG } from '@/config/game';
import { CONTACT_EMAIL, DISCORD_URL } from '@/config/links';
import { FREE_TIER_LIMITS } from '@/config/tiers';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What Poker with AI stores about you, why, and for how long.',
  alternates: { canonical: '/privacy' },
};

/** Changed by hand, together with the text. What the device check reads is in lib/duplicates/signals.ts. */
const UPDATED = 'January 1, 2027';

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="mb-3 font-serif text-2xl text-cream">{title}</h2>
      <div className="flex max-w-[64ch] flex-col gap-3 text-[15px] leading-relaxed text-sage [&_b]:font-semibold [&_b]:text-cream [&_li]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-gold underline">{children}</a>
);

export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-5 pb-20 pt-10">
      <header>
        <CapsLabel className="mb-2">Last changed {UPDATED}</CapsLabel>
        <h1 className="font-serif text-4xl text-cream md:text-5xl">Privacy</h1>
        <p className="mt-3 max-w-[58ch] text-[15px] leading-relaxed text-sage">
          Your data is used to run the game and to give every person one free allowance. It is not sold, not used for
          advertising, and nobody follows you to other sites.
        </p>
      </header>

      <Section title="What is stored">
        <ul>
          <li><b>Your account:</b> the name and email address that Google or GitHub passes on when you sign in.</li>
          <li>
            <b>Your tables:</b> the cards, the moves and everything that is said. A table is deleted{' '}
            {GAME_CONFIG.gameTtlDays} days after it was opened.
          </li>
          <li><b>Your record:</b> how many nights you played and won, whom you sent home, the dares you did, the bluffs you showed and your biggest pot, with your last ten tables. It is kept with your account. The characters of a new table are told the numbers.</li>
          <li><b>What play costs:</b> which AI model was called when, and for how much. Single calls are kept for 180 days, monthly sums with your account.</li>
          <li><b>What you type:</b> an automatic check reads it before the characters do. The text and the result are kept for 180 days.</li>
          <li><b>Payments:</b> Stripe handles them. The game learns that you paid and how much, never your card number.</li>
          <li><b>The device check,</b> if you play for free. See below.</li>
        </ul>
      </Section>

      <Section id="device-check" title="The device check">
        <p>
          Every answer of an AI character costs real money. So free play, ${FREE_TIER_LIMITS.DAILY_SPEND_USD} of AI a day,
          is given once per person and not once per account. The check is how the game notices that two accounts belong to
          the same person.
        </p>
        <p>
          <b>When it runs.</b> While you are signed in with a free account: once a day in each browser, and when you go to open
          a new table or follow a friend&apos;s invite. If you are not signed in, nothing below is read or stored. Without it you can&apos;t open a free table or join a friend&apos;s table.
        </p>
        <div>
          <p className="mb-2"><b>What it reads.</b></p>
          <ul>
            <li><b>A random browser id,</b> which it puts in a cookie for up to 400 days and in the browser&apos;s storage.</li>
            <li>
              <b>Your computer:</b> graphics card, screen size, operating system, timezone, touch points, and whether it is a
              phone.
            </li>
            <li><b>Your IP address.</b></li>
          </ul>
        </div>
        <p>
          <b>What it keeps.</b> With your account, the time of the last check. For each browser id: the accounts that used it, the operating system, the timezone, whether it
          is a phone, when it was last seen, and two scrambled codes, one made of the computer&apos;s details and one of the IP address. The details
          and the address themselves are not kept. All of it is deleted 180 days after the browser was last seen.
        </p>
        <p>
          <b>What follows from it.</b> Two accounts count as one person when they used the same browser, or when two signs
          agree: the same kind of computer, the same address within a week, or email names that differ only in the number at
          the end. They then share one free allowance, and the account remembers which other one it shares with. Nobody is locked
          out. If you share a computer and this is wrong for you, write to us and we will separate the accounts.
        </p>
        <p>
          <b>Legal basis.</b> A legitimate interest in stopping abuse of free play (GDPR Article 6(1)(f)). You can object by
          writing to us.
        </p>
      </Section>

      <Section title="Who else sees something">
        <ul>
          <li><b>AI providers</b> (OpenAI, Anthropic, Google and the others on the Models page) get the talk and the state of the table, to play the characters and draw them.</li>
          <li><b>typesafe.ai and OpenAI</b> check what you type and judge what it does to the characters.</li>
          <li><b>Google Cloud</b> holds the database and <b>Vercel</b> runs the site. At a table with friends your browser also talks to the database itself, so Google sees your IP address.</li>
          <li>
            <b>BetterStack</b> keeps the technical logs for 3 days, to find out what went wrong. They contain your email address, what you
            did, and what was sent to the characters and came back, so also what you typed.
          </li>
          <li><b>Google Fonts</b> delivers the lettering, so Google sees your IP address when a page loads.</li>
          <li><b>Stripe</b> handles payments. <Out href="https://stripe.com/privacy">Its privacy policy</Out></li>
        </ul>
        <p>There are no analytics, advertising or tracking services on this site, and your data is not used to train AI models by us.</p>
      </Section>

      <Section title="Cookies">
        <p>One keeps you signed in. One holds the browser id of the device check, only for free accounts. The look you chose for the table is kept in your browser and sent nowhere. Your browser also remembers the theme, the art style, your character&apos;s name and the seats of your last table, to fill in the form for the next one.</p>
      </Section>

      <Section title="Questions, or delete everything">
        <p>
          Write to <a href={`mailto:${CONTACT_EMAIL}`} className="text-gold underline">{CONTACT_EMAIL}</a> or on{' '}
          <Out href={DISCORD_URL}>Discord</Out>. Your account, your tables and the records of the device check are then deleted by
          hand, and your email address is taken out of any account that shared an allowance with yours.
        </p>
      </Section>
    </main>
  );
}
