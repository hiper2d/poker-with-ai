# The redesign

The design that Alex and Simona agreed on. The first part is from 2026-12-29 and wins where the notes below it say something else.

## What Alex wants (2026-12-29), all of it "high (Alex)"

Build the whole redesign, make the bots' context better, make the game flow, and **make it fun to play.**

**In this order** (Simona's proposal, Marlow may change it if she has a reason):

1. **The library:** `@hiper2d/ai-agents` from 0.41.0 to the newest, and then whenever there is a new one.
2. **The limits,** because the live game has none for free players:
   - A free player gets **3 dollars of AI a day,** as in Werewolf (there also 12 a month: take that over, too).
   - All free play of poker together stops at **5 dollars a day.** This budget is poker's own and not shared with the other games.
   - Paid players pay from their balance, as today. Free and paid tiers work as in Werewolf.
   - A player who reaches a limit is told so in plain words, and the game can go on the next day.
3. **The context,** sections 3 to 5 below: a system prompt that never changes, history that only grows, the current state at the very
   end, compaction inside the bot's own call, one lease per bot.
4. **Play styles and relations,** section 2 below, with the faces on the seats.
5. **The game itself:** play whole tournaments. Where is it slow, unclear or dull? The open points in `TODO.md` about the engine
   (blinds after somebody is out, side pots) belong here.
6. **Duplicate accounts,** as in Werewolf: `reference/werewolf/docs/plan-duplicate-detection.md`, and "Browser signals" and "Free credits" in its
   `CLAUDE.md`. The aim is that one person doesn't get the free 3 dollars several times. A duplicate shares the allowance of the oldest account, nobody is locked out.
7. **Several people at one table,** as in Werewolf: `reference/werewolf/docs/plan-multiplayer.md`. Inviting friends, each browser gets only
   its own player's view (hole cards!), changes appear without a reload, and the bill is split equally.

## Decided about play styles and relations

- **Play style:** five states, scared, cautious, steady, bold, reckless. Game events and the chat move it one step.
- **Relations have five steps, too** (this settles the open question about their names): hates, dislikes, neutral, likes, close friend. Every bot has one
  toward every other player, the human included. It is the same idea as in Marlow Corp, with the same kind of faces.
- **The player sees all of it:** a badge on each seat, the relations on tapping it, and a line in the events that says why something changed.

## Defaults for what is still open below (Simona's, easy to change)

- A message goes to one bot, or to the whole table if none is chosen.
- What bots say is judged once at the end of a hand, what the human says at once.
- Bots know each other's play style and relations.
- The last player standing wins.
- Story generation picks each bot's first play style, with a reason that the player can read.
- Limits on messages and the size of a block are settings: start with what `config/game.ts` has.

---

# The notes of November and December: redesign — impactful chat, per-bot state, cache-friendly context

Status: design in progress (discussion started 2026-11-11), nothing built yet.
Implementation starts only after the design is finished. It is a rewrite of the whole
project, not an incremental change.
Supersedes the team / world-scale idea in `docs/story-mode-prompt.md`.

## 1. Why the game feels stale

- Bots are told to discount chat ("table talk is often manipulation, base decisions on
  pot odds" in the reminder postfix), so chat cannot matter.
- Chat has no cost and no target; the Pit Boss even prompts bots to break silences.
- Teams do not fit poker: teammates soft-playing each other is collusion. A single world
  scale gives the human about 1/6 of the control.

Decision: no teams, no global world scale. State lives on each character.

## 2. Gameplay layer

### Composure (per bot)

- Five states per bot: tilted, rattled, steady, confident, locked in.
- Starting state: varied per bot. Proposed: story generation picks it with a one-line
  reason, so it reads as story (agreed: bots start in different states; "picked by story
  gen" vs pure random is not explicitly confirmed).
- Changes come from two sources:
  - game events, applied by code, one step at a time (big pot lost, bluffed and shown,
    big pot won, drift back toward steady after quiet hands);
  - chat, judged by the GM model (Pit Boss).
- Both ends must be exploitable: tilted = too loose and vengeful, confident can overplay.
- Proposed guard: at most one step per message, one chat-driven shift per target per hand.

### Grudges (directed graph)

- Each bot has an edge toward every other player, on a 5-step scale from vendetta to pact.
- Story generation seeds a few edges; the rest start neutral. Play and chat move them.
- The human has no composure and no outgoing edges; bots have edges toward the human.

### Who changes state (decided 2026-11-15)

- Bots never change their own play-style state or their own relations.
- The classifier is Jev (typesafe.ai System One, already used by `lib/screen/`), not the
  GM LLM (decided 2026-11-15). It reads the chat and decides which bot earns a change.
  Jev facts checked against its docs: no limit on questions per request (64k tokens for
  state plus all questions, 32k for state plus any one question), all questions are
  evaluated in parallel against one state, a `choice` question takes up to 255 options
  and returns a probability per option, a `score` question takes up to 10 levels. Jev
  cannot write text, so any "reason" shown to the player has to be built by code.
- Play style is five linear states; a change moves to one of the two neighbouring states.
- Relations are a fully connected graph, each bot-to-player edge holding a relation
  state. The exact shape of that state is still being designed (see section 6).
- Edge play-style states last a limited number of hands, then the bot steps back one
  (decided; this is the guard against a table stuck at the extremes). Keep it simple: no
  other anti-extreme rules unless testing shows they are needed.
- Relations are words, not numbers (decided): a fixed list of role-play relationship
  labels ("in love", "close friends", ...). A classifier scores the labels and the
  highest score wins. Story generation assigns some at the start to follow the lore.
  Chat can change them.
- Relation scoring uses one Jev `choice` question per bot-to-player relation, with the
  label list as its options (decided 2026-11-15). The returned probabilities are the
  scores and the highest wins, so a relation always has exactly one label. A full table
  is at most 25 relation questions (5 bots x 5 other players), in one call.
- Update rule (decided 2026-11-15), the same for relations and play styles: if Jev's
  winning option matches the bot's current state, keep it; if not, move ONE step toward
  the option Jev picked. This replaces the earlier points/tally idea.
  - Consequence: relation labels need an order (a ladder), or "one step toward" has no
    meaning. Ladder wording is still open.
- Play-style relaxation (decided in principle): a bot sitting in an edge state can be
  moved out of it by a random, artificial plot twist. Applies to edge states only.
  Details open: when it fires, where the bot lands, who writes the twist.
- Proposed, not yet confirmed:
  - a "nothing changed" option on each question, and a probability bar (about 0.6)
    before a label counts;
  - asking only about pairs that interacted in the hand;
  - one `choice` question per bot for play style (toward reckless, toward scared,
    calmed, no change);
  - one judgement per hand, at hand end, so state never changes mid-hand;
  - labels grouped into three play effects: goes easy on, backs down from, goes after;
  - story-seeded labels get a head start so they take several events to overturn;
  - working names for the five play styles: scared, cautious, steady, bold, reckless.
- Open: how game events change relations, and how relations change play.

### Visibility

- The human sees everything: each bot's composure and each bot's relations to all players.
- Proposed UI: composure badge on every seat; tap a seat for its relations; only vendetta
  and pact drawn on the felt; every change posts an events-feed line with its cause.
- Table image (bots' beliefs about a player's style) is dropped as redundant.

### Chat rules

- Bots speak through an optional comment on their own betting action. No free chat
  between bots, no "break the silence" trigger.
- Bots may reply to the human (as in Werewolf), with a limit per hand or per few hands.
- Eliminated players do not speak and get no model calls.
- "Bots always talk" is fixed in code: code decides whether a bot may comment this turn,
  the turn tail tells it, and anything sent against the rule is discarded.
- A cap on human messages is a tuning choice (cost and anti-spam), not a technical need.

## 3. Context layout (prompt cache)

Ported from Werewolf (commits 82748fe, 9c8c364, a53fe11; its `CLAUDE.md` "Bot prompt
layout" and "Bot answer schema"). Provider caches match on an exact prefix, so parts are
ordered by how often they change.

1. **Static system prompt** — scene, character, base persona, rules, seat roster without
   status. Never changes during a game.
2. **Append-only summary entries** — one per compacted block.
3. **Live messages** — events since the last compaction, as this bot saw them. Split at
   the bot's own turns: what happened between two of its answers is one user message, its
   stored answer is the assistant message. A closed block never changes.
4. **Unsaved turn tail** — rebuilt every call, never stored:
   - current stacks and who is eliminated
   - current composure, as play-style instructions
   - the bot's relationship edges
   - legal actions and amounts for this turn
   - whether the bot may comment this turn
   - answer-format line and any retry note

Rules:
- Nothing dynamic goes in the system prompt (today it holds summaries and `[eliminated]`
  markers).
- Old log entries are never re-rendered: no retroactive markers, no relative phrasing.
- Composure and grudge changes are also log events, so history shows when they happened;
  the tail carries only the current snapshot.
- Invariants to pin with tests (as Werewolf does): the system prompt is byte-identical
  between compactions; the prompt before a new entry is a prefix of the prompt after it.

### One answer schema for every bot call

- Five nullable fields, generic descriptions, identical on every turn:
  `reasoning`, `action`, `amount`, `comment`, `target`.
- No enums, no per-turn descriptions. The tail says which fields the turn needs; code
  validates and normalises (`""`, `"null"`, `"none"` to null).
- A reply to the human, an intro, and compaction notes all use the same schema.
- Proposed: use the schema on every provider (Werewolf keeps plain text for text turns on
  non-enforcing providers; poker replies are short and most turns are decisions).

Update 2026-12-25: the schema part is built ahead of the rest, in `lib/ai/bot-turn.ts`
(intro, chat reply, betting turn; compaction and the Pit Boss keep their own schemas). It
differs from the list above in three ways, each from a production failure:
- No `reasoning` field. Asking Claude to write its reasoning into the output trips
  Anthropic's reasoning_extraction safeguard at random (`stop_reason: refusal`); it stopped
  a Haiku bot's first betting turn on 2026-12-25. Werewolf dropped the field earlier.
- Fields are required plain values (`""` or 0 when unused), not nullable. Nullable fields
  made GPT-6.1 Terra hang in Werewolf (2026-11-13/14).
- No `target` yet (nothing uses it before the composure layer), and non-enforcing
  providers keep plain text for speech turns, as in Werewolf.
The cache gain stays small until the context layout above is built: today the only prefix
two calls share is the system prompt.

### Prerequisites

- Bump `@hiper2d/ai-agents` from 0.32.0 to 0.36.1 or later.
- Claude prompt cache is off in the library from 0.33.0; the gain is on OpenAI, Gemini,
  Mistral and the other prefix-caching providers.

## 4. Compaction

### Block compaction

- Trigger by size, not hand count: when a bot's live block passes a token threshold
  (player count makes hand count a poor measure).
- The cut can land anywhere, including mid-hand. The cut point is fixed when compaction
  starts; anything arriving during it stays live.
- An entry is made of:
  - the bot's notes and reads on the talk (model-written);
  - records of completed hands (code-written);
  - the exact state of the hand in progress up to the cut (code-written: cards, board,
    pot, actions so far).
- The compaction call sends the same prefix as the bot's previous call plus one command,
  so it hits the cache; only the following call misses, on a short context.

### Super-summary (squash)

- Keep the last 3 entries, squash the older ones into one, leaving 4.
- High-water mark so it does not run every block: let the list grow to about 7, then
  squash the oldest 4. Both numbers are config values.
- Survives: reads on each player, eliminations, main story beats. Dropped: hand-by-hand
  records.
- Separate call, same schema, result in `comment`.

### No compaction stage

- Compaction is a pre-step of the bot's own call, in whichever loop is about to call it.
- The check is a pure function over the log. If it says yes, that pump step compacts and
  the next step makes the real call (one model call per pump step, as today).
- The `COMPACTION` state and `COMPACT_*` queue events are removed.
- Eliminated, folded and all-in bots never compact because they are never called.
- A failed compaction stops that lane with the bot's name; clearing the error re-runs it.

## 5. Concurrency — one lease per bot

- Any model call for a bot (turn, reply, compaction) first takes that bot's lease in a
  Firestore transaction: holder kind plus expiry.
- If the lease is taken, the step does nothing and reports "waiting on <bot>"; the queue
  head stays and the client pump retries.
- The lease expires on its own (about 90 s) and the failure path releases it.
- A call that outlives its lease must not save: every write checks it still holds the
  lease and discards the answer otherwise.
- The lease is on the game document, so other tabs and future multiplayer sessions see
  it. The server enforces; the client only displays.
- Chat input is not blocked while a bot compacts: the message is stored at once, that
  bot's seat shows a "gathering thoughts" state, and only its reply waits. (Proposed;
  a hard block is possible from the same lease if preferred.)

## 6. Open decisions

1. Human message always targets one bot, or can go to the whole table (Pit Boss picks)?
2. Bot comments judged once per hand in a batch, or as they happen? (Human messages are
   judged immediately either way.)
3. Do bots see each other's composure and grudges? (Proposed: yes.)
4. Win condition stays last player standing? (Proposed: yes for v1; secret per-character
   agendas only if this layer proves fun.)
5. Starting composure: picked by story generation with a reason, or pure random?
6. Block token threshold, human message cap per hand, bot comment allowance per hand.

## 7. Build order

1. Context refactor with no gameplay change: static system prompt, append-only entries,
   shared schema, unsaved tail, per-bot lease, on-demand compaction with the squash.
2. Composure and grudges on top, as tail content and log events, with the judge and UI.
