import type { Metadata } from 'next';
import Link from 'next/link';
import { CapsLabel, Panel } from '@/components/ui';
import { GAME_CONFIG } from '@/config/game';
import { FREE_TIER_LIMITS } from '@/config/tiers';

export const metadata: Metadata = {
  title: 'How the Poker Table Runs',
  description:
    "The rules of playing Hold'em poker against AI rivals: sit-n-go format, blinds, the LLM characters' memory, table talk, and what each tier allows.",
  alternates: { canonical: '/rules' },
};

function Section({
  label,
  title,
  children,
}: {
  label: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <CapsLabel className="mb-2 block">{label}</CapsLabel>
      <h2 className="mb-4 font-serif text-2xl text-cream md:text-3xl">{title}</h2>
      {children}
    </section>
  );
}

export default function RulesPage() {
  const { startingStack, handsPerBlindLevel, blindLevels, minPlayers, maxPlayers, chatBudget } =
    GAME_CONFIG;
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-12 px-5 pb-20 pt-10">
      <header>
        <div className="label-caps mb-2">House rules</div>
        <h1 className="font-serif text-4xl text-cream md:text-5xl">How the table runs</h1>
        <p className="mt-3 max-w-[58ch] text-sm leading-relaxed text-sage">
          Standard no-limit hold&rsquo;em in a sit-n-go shell, played against AI characters who
          talk and remember. Everything below is the actual configuration the engine runs on.
        </p>
      </header>

      <Section label="The format" title="Sit-n-go, winner takes the table">
        <div className="flex flex-col gap-4">
          <p className="text-[13px] leading-relaxed text-sage">
            {minPlayers}–{maxPlayers} seats, everyone starts with{' '}
            <span className="text-cream">{startingStack.toLocaleString('en-US')} chips</span>.
            There are no re-buys: lose your stack and you&rsquo;re out, the game ends when one
            stack holds everything. Blinds climb every{' '}
            <span className="text-cream">{handsPerBlindLevel} hands</span> so tables can&rsquo;t
            stall forever.
          </p>
          <Panel className="overflow-hidden p-0">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr>
                  <th className="label-caps border-b border-line px-4 py-2.5 text-left text-[10px] text-sage-dim">
                    Level
                  </th>
                  <th className="label-caps border-b border-line px-4 py-2.5 text-right text-[10px] text-sage-dim">
                    Blinds
                  </th>
                  <th className="label-caps border-b border-line px-4 py-2.5 text-right text-[10px] text-sage-dim">
                    Hands
                  </th>
                </tr>
              </thead>
              <tbody>
                {blindLevels.map((level, i) => (
                  <tr key={level.bigBlind}>
                    <td className="border-b border-line-soft px-4 py-2 text-sage">{i + 1}</td>
                    <td className="border-b border-line-soft px-4 py-2 text-right text-cream">
                      {level.smallBlind.toLocaleString('en-US')} /{' '}
                      {level.bigBlind.toLocaleString('en-US')}
                    </td>
                    <td className="border-b border-line-soft px-4 py-2 text-right text-sage-dim">
                      {i === blindLevels.length - 1
                        ? `${i * handsPerBlindLevel + 1}+`
                        : `${i * handsPerBlindLevel + 1}–${(i + 1) * handsPerBlindLevel}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      </Section>

      <Section label="The poker" title="Real hold’em underneath">
        <p className="max-w-[58ch] text-[13px] leading-relaxed text-sage">
          Each hand runs the standard streets (preflop, flop, turn, river) with check, call,
          bet, raise, and fold all played by the book. All-ins build side pots that split
          correctly at showdown, and the best five-card hand takes each pot it&rsquo;s entitled
          to. Folded pots never show cards; showdowns reveal exactly who was entitled to see
          what. The story dressing changes nothing about the poker.
        </p>
      </Section>

      <Section label="The rivals" title="Characters with memory">
        <ul className="flex max-w-[58ch] flex-col gap-3 text-[13px] leading-relaxed text-sage">
          <li>
            <span className="text-cream">One model per seat.</span> Every rival character is
            played by the AI model dealt to it when the table was created. See the{' '}
            <Link href="/models" className="text-gold-pale underline-offset-2 hover:underline">
              catalog
            </Link>{' '}
            for who can sit where. The game master narrating the table runs on its own model.
          </li>
          <li>
            <span className="text-cream">Private reasoning.</span> Rivals decide with reasoning
            you never see; only their actions and table talk reach the table.
          </li>
          <li>
            <span className="text-cream">They keep book on you.</span> From time to time each rival
            sums up the night in private notes: how you play, the bluffs they caught, what is
            open between you. They play the next hands with that in mind. Nothing they learn is ever shown to you.
          </li>
          <li>
            <span className="text-cream">The cards get to them.</span> The face on a seat shows how
            a rival is playing: scared, cautious, steady, bold or reckless. Big wins and big losses
            move it, quiet hands calm it down. Tap the seat to read why. When a bold or reckless rival turns over next to nothing
            at a showdown, the table says what it cost them, and whether that was your doing. So it does when somebody you frightened folds to you.
          </li>
          <li>
            <span className="text-cream">They give themselves away.</span> Every rival has two small signs. One mostly comes with a good
            hand, top pair or better (before the flop a pair, an ace or two cards from ten up), the other with a weak one, and nobody tells you which is which. When you have to answer a rival&rsquo;s bet, you may watch
            them, once on each street. Only you see it. When their cards are shown, you know what the sign meant, and the seat&rsquo;s
            dialog keeps count. A steady rival&rsquo;s sign is right three times in four, a scared or reckless one&rsquo;s nearly always. At a new
            table you have already heard about one sign of one rival: tap the seats.
          </li>
          <li>
            <span className="text-cream">Feelings show in the cards.</span> A friend may hold a good hand and never bet it against you. An enemy
            may pay to see your cards with next to nothing. When the cards are seen, the table tells you.
          </li>
          <li>
            <span className="text-cream">Your word counts.</span> Say that you have a strong hand, or a weak one, while you hold cards, and the
            rivals take note. When your cards are seen, at a showdown or because you show them, the table says whether it was true, and
            everybody remembers, also in a rematch. Cards nobody saw prove nothing. Tell the truth a few times and they believe you. Then lie.
            Tap your own seat to see what your word is worth.
          </li>
          <li>
            <span className="text-cream">You may show what nobody called.</span> When everybody folds to you, you can turn your
            cards over. In a pot that matters, a bluff makes whoever folded to it bolder, and a strong hand makes them more careful. Bold
            and reckless rivals sometimes show you a bluff, too.
          </li>
          <li>
            <span className="text-cream">Double or nothing.</span> When only you and one rival are left, you can offer to settle it: both put in the
            same chips before the cards are dealt, and the chances are even. The answer depends on their mood. A reckless rival always says yes, a scared one never. In
            between it is easier the further apart you are: whoever is far ahead can spare the chips, whoever is far behind has nothing to lose.
            Then come three ordinary hands before the next time. At a table for two you can offer it after ten hands.
          </li>
          <li>
            <span className="text-cream">They remember the last night.</span> When a night is over, the host can play the same
            characters again. Everybody gets new chips, but they keep what they feel about you, and whoever you sent home
            likes you a little less. The table keeps score of who has won how many nights.
          </li>
          <li>
            <span className="text-cream">Word gets around.</span> Every night has three dares for you: one for your tongue,
            one for a rival, one for the cards. The dares you have done decide what people call you, from a stranger to a
            legend. Your nights are counted on the Tables page, and the characters of a new table have heard of you.
          </li>
        </ul>
      </Section>

      <Section label="Table talk" title="The chat never blocks the deal">
        <ul className="flex max-w-[58ch] flex-col gap-3 text-[13px] leading-relaxed text-sage">
          <li>
            <span className="text-cream">The Pit Boss routes the room.</span> Say something and
            the floor supervisor decides which {GAME_CONFIG.chatRouterMinBots}–
            {GAME_CONFIG.chatRouterMaxBots} rivals answer. You can also hand the mic to someone
            directly, or nudge the table to talk among themselves.
          </li>
          <li>
            <span className="text-cream">Words count.</span> What you say can make a rival bolder or more
            careful, and can win you a friend or an enemy. The face on a seat shows how somebody plays right now. Tap a seat
            to see why and whom they like, or your own to see what they think of you. One message moves them one step at
            most, and only once in a hand. Somebody who likes you needs a few hands before they become a close friend.
          </li>
          <li>
            <span className="text-cream">Conversation is budgeted.</span> Bot replies are capped
            per hand and per game so a chatty table can&rsquo;t burn without limit: {' '}
            {chatBudget.free.perHand}/hand and {chatBudget.free.perGame}/game on Free,{' '}
            {chatBudget.default.perHand}/hand and {chatBudget.default.perGame}/game on Paid. Your
            own messages always land. The characters chat less among themselves when it runs low, and a few replies are kept for
            last words.
          </li>
          <li>
            <span className="text-cream">Chat and cards run on separate lanes.</span> A slow or
            failed chat reply never delays a betting decision, and vice versa. If a model call
            fails, that lane pauses with a Retry, optionally on a different model for that one
            call.
          </li>
        </ul>
      </Section>

      <Section label="Stakes" title="What each tier allows">
        <p className="max-w-[58ch] text-[13px] leading-relaxed text-sage">
          <span className="text-cream">Free</span> plays on the platform&rsquo;s keys: a
          price-banded model subset with per-game caps and up to{' '}
          {FREE_TIER_LIMITS.GAMES_PER_CALENDAR_DAY} games per calendar day (00:00 UTC reset). Free play covers $
          {FREE_TIER_LIMITS.DAILY_SPEND_USD} of AI a day and ${FREE_TIER_LIMITS.MONTHLY_SPEND_USD} a
          month, once per person, from a daily pool that all free players share. When it is used up, your table is
          saved and you play on the next day.{' '}
          <span className="text-cream">Paid</span> unlocks the whole catalog with no limits and
          bills model cost + 30% against a prepaid balance. Manage both on your{' '}
          <Link href="/profile" className="text-gold-pale underline-offset-2 hover:underline">
            profile
          </Link>
          . A table keeps playing under the tier it was created with.
        </p>
      </Section>

      <Section label="Housekeeping" title="Table lifetime">
        <p className="max-w-[58ch] text-[13px] leading-relaxed text-sage">
          Tables expire {GAME_CONFIG.gameTtlDays} days after creation, finished or not, and you
          can delete one yourself anytime from the Tables page. Chip counts are play money;
          nothing at the table is wagered for real.
        </p>
      </Section>
    </main>
  );
}
