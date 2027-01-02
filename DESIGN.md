# Poker with AI — Design

A poker table where AI bots with generated characters play No-Limit Hold'em against the human
and each other, and talk at the table. Spiritual clone of the Werewolf AI Party Game
(`../werewolf-ai-party-game`), with the game loop inverted: a deterministic poker engine owns
the flow; LLMs only decide actions and chat.

## Core principles

1. **Deterministic engine, LLM at the edges.** Shuffling, dealing, betting legality, pot math,
   side pots, and hand evaluation are pure TypeScript (`lib/engine/`), fully unit-testable,
   zero LLM involvement. LLMs do exactly two things: decide a betting action (structured output)
   and talk (free text).
2. **Chat is independent of the game.** Two parallel queues, both driven from the UI like in
   werewolf, each with its own client-side pump and mutex:
   - `gameQueue: GameEvent[]` — owned by the engine/state machine.
   - `chatQueue: ChatEvent[]` — fed by the GM router (when the human speaks), manual selection,
     or mentions. Chat replies never touch game state, so the pumps run concurrently.
3. **Typed queue events.** Queue entries are `{ actor, kind, ... }` objects, never bare names.
   The event carries its meaning; the state does not.
4. **Config as data.** State transitions (`config/state-graph.ts`), table rules
   (`config/game.ts`), model catalog overlay (`config/models.ts`), pricing (`config/pricing.ts`), and
   personas (`config/personas.ts`) are separate, logic-free config modules.
5. **Cross-cutting concerns live once.** Server actions are composed through `gameAction()`
   (auth → load game → state guard → run → persist → error capture → log). No action re-checks
   auth or wraps its own try/catch.
6. **Pluggable logging.** `LogSink` interface, fan-out `Logger`, sinks for console and
   BetterStack; more can be added without touching call sites.

## Bot context model

Everything is ordered by how often it changes, because providers cache an exact prefix
(`lib/ai/context/history.ts`; the plan is in `docs/redesign.md`, sections 3 and 4):

```
[ system prompt: scene, character, persona, rules ]   never changes during a game
[ the bot's notes, one per compacted block ]          append-only, until the oldest are merged
[ events since its last turn + that turn's tail ]     user message, stored as it was sent
[ its answer ]                                        assistant message
  ... one pair per closed turn ...
[ events since then + this turn's tail ]              the tail: stacks, cards, options, format
```

- **Closed turns** are stored in `poker_games/{id}/poker_turns`, so every request starts with the
  whole request before it, byte for byte (pinned by `context.test.ts`). They hold hole cards: no
  client-facing code may read that subcollection.
- **Compaction** (`lib/ai/context/memory.ts`) goes by size and is a step of its own in front of
  the bot's next call, in whichever lane makes it. The model writes what it wants to remember of
  the people; code adds the hands, and the hand in progress if the cut lands inside one. At seven
  notes the oldest four become one.
- **One call per bot at a time** (`lib/game/lease.ts`): both lanes, or two tabs, can want the same
  bot. The first takes its lease, the others wait, and a call that outlived its lease saves nothing.
- A bot is written with `updateBot` (`lib/game/bot-memory.ts`), one bot in one transaction.
  `saveGame` never writes `bots`: both lanes work on them at the same time.

## Play styles and relations

- **Play style** (`lib/game/play-style.ts`, pure): scared, cautious, steady, bold or reckless, in `game.playStyles`. A big loss
  makes hot personas bolder and careful ones more scared, a big win makes bold, and both ends wear off.
- **Relations** (`lib/game/relations.ts`, pure): hates, dislikes, neutral, likes, close friend, from every bot to every other
  player, in `game.relations`. A pot that cost a third of the stack is held against its winner, though it never makes
  hate. Who sends somebody home pleases that player's enemies and angers their friends. Relations don't wear off.
- Story generation picks the first ones, each with a reason the player can read.
- **Words** move both (`lib/game/talk.ts` for the rules, `lib/ai/judge.ts` for the call). A decision model says which way somebody's
  words push each listener: Jev, or OpenAI Decisions when Jev has no key or fails. Code makes one step of it, once per bot
  and once per pair in a hand. The player's message is judged at once, beside the routing call. What the bots said is judged
  once, when the next hand is dealt, so that it includes what they say about the result. Without a judge words
  change nothing: it never stops a lane.
- Both lanes move them, so they change only in a transaction, from what is stored (`lib/game/feelings.ts`), together with their
  lines in the log (`PLAY_STYLE`, `RELATION`). `saveGame` never writes them from its own copy.
- They go in the tail of a bot's request, never in the system prompt.

## The end of a hand

- `lib/game/result-view.ts` (pure) turns the last hand record into what stands where the pot was: who won, with what, who is out,
  and what would surprise (chips that went back, blinds that go up). `/dev/table?show=result` (`out`, `won`) shows the hard cases.
- When the betting is over and two or more are left, `viewGame` (`lib/game/players.ts`, one view per player) sends their cards: they are face up. `present` in
  `GameRoom.tsx` then lays the rest of the board street by street. Whoever folded stays hidden, always.
- `lib/game/event-feed.ts` (pure) turns the log into the events list: one paragraph for the moves of a street, all-ins and results
  that stand out, nothing about the Pit Boss. The log itself keeps a line per move, because the bots read it.
- When the player's words changed a play style, the first move that fits it says so (`wordsShow` in `lib/game/play-style.ts`).
- Whoever bet and got everybody to fold may show their cards (`lib/game/show.ts`, pure; `showCards` in `app/actions/play-actions.ts`). From four big blinds won, a
  bluff makes each character who folded to it one step bolder, a strong hand one step more careful. Bold and reckless characters sometimes show a person a bluff. Code
  decides that, and only the winner's own cards ever go into the record (`shown`). The last one who folded may answer, within the replies of the night.
- While the board runs out, the log goes as far as the call (`beforeRunOut` in `lib/game/live-view.ts`), never as far as the cards that are still to come.
- The sizes offered for a raise are in `lib/game/bet-size.ts`. A raise by the pot counts the call first.
- Blinds and button follow the dead button rule (`nextPositions` in `lib/game/flow.ts`).
- Your own hand has a name beside your cards from the flop on (`handSoFar` in `lib/engine/evaluate.ts`), and says when what counts lies on the board.

## The felt on a computer

`.felt-room` (`app/globals.css`) is a size container: the felt takes the height that is left, gets flatter on a low screen, and below 420 pixels everything on it
gets smaller. Under 800 pixels of window height the header, the headline and the end panel are slimmer. `node scripts/felt-local.mjs` measures it on three screens.
Phones have a felt of their own (`MobileTable` in `GameRoom.tsx`): it is measured, and it gets rounder or flatter with the room, between 1.2 and 2.1 times as wide as high.

## The end of a night, and the next one

- `lib/game/tell.ts` (pure) finds the hand in which a bold or reckless character showed down next to nothing, or a frightened one folded to whoever frightened them. `payOut` stores it with the hand (`tell`), from the moods before
  the hand changed them. Whose doing it was is read from the mood's reason, so the sentences in `talk.ts` and `show.ts` matter here, too. A test ties them together.
- `lib/game/signs.ts` (pure): each character has two signs, one for a good hand (top pair or better) and one for a weak one. A person who faces a character's bet may watch it, once on
  each street (`watchBettor`). The sign is the true one in 75 to 95 percent, more often the further the mood is from steady. `game.signs` (which is which) and a look's `had` never leave the
  server before the cards were shown to everybody: `viewGame` passes only `seenLooks`. Both are written by that action alone, so `saveGame` leaves them out. No model is asked, the bots
  don't know of it, the log says nothing. A rematch keeps the signs and what the host found out. A new table starts with one tip (`firstTip`).
- `lib/game/word.ts` (pure): what a person's word is worth. The judge of table talk also says whether a person who holds cards claims a strong or a weak hand (`game.claims`, written in
  `updateFeelings` only, a view holds the viewer's own). When the cards are seen, `proofOf` compares the claim with `isGood` and writes `words` into the hand's record, in the same transaction as
  the payout, the shown cards, or the judge's answer if that comes last. Bots get the count in their turn (`wordInstructions`), a rematch takes it along (`wordBefore`).
- `lib/game/duel.ts` (pure): when a person and a character are the last two, the person may offer one hand for everything (`doubleOrNothing`). Both put in the same before the deal, so it is even. The
  character's mood and who is ahead decide, and the dialog shows the answer first. The hand is dealt by `dealHand` and played by `allIn` in the same step; `hand.blind` marks it, so that no mood is read from cards nobody chose.
- `lib/game/night.ts` (pure) tells the night in up to six lines from the hand records, the relations and the log: big pots, who went home and their
  last words, what the player said that moved the most people, who will remember. A computer shows the first four, a short phone three.
- Whoever goes out speaks before the winner (`resultSpeakers` in `lib/game/chat-router.ts`), with a turn of its own (`buildReplyTail`). The talk marks it.
- Whoever is out can skip to the end (`skipToEnd` in `app/actions/play-actions.ts`, `lib/game/play-out.ts`): code plays the other hands with the same
  engine (`lib/game/hand-step.ts` is shared with the table's own steps), without a model call, and only when no person is left in the game.
- Replies are limited (`chatBudget` in `config/game.ts`) and have to last a whole night: talk that nobody asked for follows a pace, small pots are commented only
  while there is plenty, answers to the player come before both, and the last eight are for farewells (`chatBudget`, `resultReplies` in `lib/game/chat-router.ts`).
- Three dares give a night more goals than winning it (`lib/game/dares.ts`, pure). They are worked out from the table's id, the log and the hand
  records each time and stored nowhere, so the sentences in `lib/game/talk.ts` and `lib/game/show.ts` are what the dares about moods look for. Tests tie them together.
  A dare that is one step away is `near`: the table says so once, between two hands (`DareToast`), and the pill is gold as long as it lasts.
- "Play them again" (`playAgain` in `app/actions/game-actions.ts`, rules in `lib/game/rematch.ts`) opens a new table with the same characters. It
  costs no story call, and the portraits are copied. A model that today's tier doesn't allow is replaced (`allowedCast`). It passes the same checks as any new table and counts as one. Host only.
- `nightsWon` is the score of a series of rematches (`lib/game/series.ts`, pure). The end of a night shows it, and from the third night on the opening and the bots' system prompt have it.
- What stays: relations, and one step less for whoever sent a character home. The winner starts bold, the first to go cautious or bold.
  `bot.lastNight` holds how it went and the bot's newest note. It is part of the system prompt, so it never changes during the game, and `viewGame` removes it.
- A record across nights (`lib/game/record.ts`, pure; `lib/player-record.ts` writes it): `record` on the player's own `poker_users` document, because tables
  expire. `settleAndRecord` counts a night when a person's last hand is settled, won or lost, so nobody has to watch the rest. It counts once per table, and a failure
  only costs the line. Dares done decide the name ("a stranger" to "a legend").
- `game.reputation` tells the characters of a new table the host's numbers and name. It is fixed when the table opens, because it is in the system prompt, and
  holds no text from other nights except the player's name. A guest never receives it.
- People who joined aren't seated again: they come back with an invite.

## Turn shape

Every call of a bot (bet, reply, introduction, notes) answers with one schema
(`lib/ai/bot-turn.ts`), whose file comment says why it must stay that way:

```
{ action, amount, comment }      "" and 0 when the turn doesn't use a field
```

`comment` on a betting turn is table talk and lands in the chat as a normal message. Code turns
`action` into a legal move or asks again; it never folds a bot that could check.

## State machine

States are data in `config/state-graph.ts`; handlers are classes implementing `StateHandler`,
resolved via a registry (same shape as werewolf's role-processor factory). Betting order is
computed by the engine after every action (a raise reopens action) — the game queue holds only
the next certain event plus scheduled ones.

```
WELCOME → HAND_SETUP → BETTING(preflop→flop→turn→river) → SHOWDOWN → HAND_RESULTS
   → HAND_SETUP … → GAME_OVER
```

Format: No-Limit Hold'em sit-n-go (equal stacks, rising blinds, eliminations, last standing
wins). The engine is format-agnostic; cash games can slot in later.

## Infrastructure (cloned from werewolf)

- **Firebase**: Firestore via Admin SDK. The browser reads one thing itself, its own view of a shared table (`poker_views`). **Shares the werewolf project**
  (project-limit constraint). Only `config` is shared between the two games; all other
  poker collections carry the `poker_` prefix: `poker_games/{id}` (+ `messages`
  subcollection, `{counter-author-recipient}` ids), `poker_users/{email}`,
  `poker_requestStats`. Users therefore enter their API keys once per game app.
  Sliding TTL on `expireAt` — the TTL policy for `poker_games` must be created once
  (console/gcloud); werewolf's policy only covers its own collection. Caution:
  `firebase deploy --only firestore:indexes` from either repo deletes the other's
  composite indexes — keep one canonical indexes file.
- **Auth**: NextAuth v5, GitHub + Google; session email is the user key.
- **One person, one free allowance** (`lib/duplicates/`): `rules.ts` (pure) decides when two accounts are one person, `check.ts` keeps
  `poker_devices` and writes `sharesWith` on the younger account, and the spend guard adds up the whole group. The check runs once a
  day for signed-in free players (`components/DeviceCheck.tsx`). What it reads is listed on `/privacy`: change both together.
- **Spending limits**: `lib/spend-limits.ts` holds the rules (a free player's day and month, the
  day's pool of all free play, a paid player's balance), `lib/spend-guard.ts` checks them.
  `lib/ai/agent-factory.ts` installs the guard as the library's before-ask hook, so every text
  call passes it; pictures and the chat ask it themselves. `lib/cost-tracking.ts` writes the
  ledgers (`poker_users.dailySpend`, `poker_ledgers/freePlay`) in the same transaction as the
  charge. A reached limit stops the lane like a failed call, with `limit` set on the error.
- **Several people at one table** (`docs/plan-multiplayer.md`, closed in production until the public Firebase config is set): `viewGame` cuts what each person may see,
  `lib/game/bill.ts` splits the cost (who pays, the parts), `lib/game/clock.ts` passes over who doesn't act, `lib/game/driver.ts` lets a
  guest's page run the bots when the host is gone. `assertTableCanPay` is the guard for a call that a table makes.
- **Local play**: `POKER_LOCAL=1 npm run dev` plays the whole game without keys, database or
  sign-in (`lib/local/`); it cannot switch on in production. `POKER_LOCAL_COST` (dollars per
  call) and `POKER_LOCAL_DELAY` (ms) tune the stand-in models. `scripts/play-local.mjs` plays it.
- **AI layer**: `@hiper2d/ai-agents` (shared with werewolf) — `AbstractAgent` with
  askText / askWithZodSchema, per-vendor agents, thinking, lenient JSON parsing, the model
  catalog and per-call `costUSD`. The app layers policy on top in `config/models.ts`
  (catalog shape, env-key fallbacks, retired-id map, story output profile) and
  `config/tiers.ts` (free-tier price bands); `lib/ai/agent-factory.ts` wires the library's
  logger into ours and resolves persisted ids before delegating. Model facts (prices, API
  names, tuning) are fixed upstream and pulled in by a version bump, never patched here.
- **Tiers**: code wired from day one (free / api / paid), launching API-tier only.
  Stripe + platform keys deferred.
- **Cost tracking**: per-call transaction — balance, spendings, bot/game usage, requestStats.
- **Live changes** only at shared tables (`lib/live/views.ts` writes, `lib/watch-table.ts` listens). Otherwise client pumps drain queues one server-action call at a time
  (in-flight ref per pump), errors persist to `game.errorState` with retry UI.

## Setup flow

Same as werewolf: preview (one GM structured call → scene "why these characters sat down at
this table, what's at stake" + per-player { name, gender, story, persona, voice }) → editable
preview UI → create game (deal models from the user's selected deck, write game doc).
Personas come from `config/personas.ts` (tight-aggressive shark, loose maniac, rock, …).

## Directory map

```
app/                  routes (App Router) + server actions under app/api/
config/               state-graph, game, models, pricing, personas
lib/engine/           pure poker engine (no Firestore, no LLM)
lib/state-machine/    event/handler types + registry
lib/ai/               prompts, output schemas, factory wrapper, bot player + pit boss
lib/logging/          LogSink abstraction + sinks
lib/actions/          gameAction composition wrapper
lib/firebase/         admin SDK init
models/               domain types (Game, Seat, Bot, GameMessage, queues)
```
