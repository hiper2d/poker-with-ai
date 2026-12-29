# Plan

What gets built, in which order. The design and Alex's reasons are in `docs/redesign.md`. Priorities marked
"high (Alex)" are only changed by Alex. Marlow keeps this file.

## Features

| # | Feature | Priority | State |
|---|---|---|---|
| 1 | The newest `@hiper2d/ai-agents` | high (Alex) | done (0.56.0), check again each session |
| 2 | Limits for free play | high (Alex) | built, needs a try with real models |
| 3 | Context that only grows, notes, one call per bot | high (Alex) | built, needs a try with real models |
| 4 | Play styles and relations, faces on the seats | high (Alex) | **current** |
| 5 | The game itself: whole tournaments, the engine's open points | high (Alex) | all-ins done, the rest open |
| 6 | Duplicate accounts | high (Alex) | open |
| 7 | Several people at one table | high (Alex) | open |

## Current: play styles and relations

- [x] Five play styles, moved by big pots, wearing off (`lib/game/play-style.ts`)
- [x] A face on each seat, the reason in the events and in the seat dialog, the style in the bot's turn
- [x] Story generation picks the first style with a reason the player can read. It is screened with the cast.
- [ ] What the human says can move a style, judged at once, at most one step per bot and hand. `playStyles` is
      written by the game lane only: the chat lane needs its own small transaction, like `updateBot`.
- [ ] What bots say, judged once at the end of a hand
- [ ] Relations: hates, dislikes, neutral, likes, close friend. From every bot to every other player.
- [ ] Relations in the seat dialog, changes in the events, relations in the bot's turn
- [ ] What a relation does in play: goes after, goes easy on, believes
- [ ] The judge has a stand-in for local play, and every call goes through the spending check
- [ ] Two or three strangers play it, then the design step on a computer and a phone

## Next: the game itself

What was dull or unclear when I played it (with stand-in models, so this says nothing about how well they talk):

- [ ] After you fold you only watch. Let the hand finish quickly, or give you something to do.
- [ ] Speech bubbles lie over the pot and the seats on a phone.
- [ ] At a showdown you read the cards in the log. The table should show who beat whom with what.
- [ ] The events list is noisy: every check is a line, the big moments look like the small ones.
- [ ] A seat says it is thinking while the game is stopped by an error or a limit.
- [ ] Going out and winning have no moment of their own.
- [ ] Blinds and button after somebody is out (`startHand`, `nextActiveButton`: plain rotation today)
- [ ] Play whole tournaments and measure how long they take

## Tech debt

- Next hides the text of errors thrown by server actions in production. The new table form answers properly now
  (`lib/player-error.ts`), the actions in `play-actions.ts` still throw.
- A message can be missing when a request dies between a chat answer and its save.
- Portraits stay `failed` when the limit was reached while they were drawn.
- Deleted tables don't count towards the tables per day.
- `lib/screen/` has its own Jev and OpenAI clients. The library has `decide` now.
- Em-dashes in older game text.
- 7 lint errors from before 2026-12-29 (state set in effects in `GameRoom.tsx`, a `require` in `measure-layout.js`).
- `next dev` doesn't notice every edit in the sandbox: restart it before testing a change.

## Questions for Alex

1. May Kimi Flash and MiniMax's flagship join the free tier? They came with the library. They stay paid until you say yes.
2. The notes say that `lib/ai/bot-turn.ts` was built on 2026-12-25. It was in no branch, so I wrote it. If you still have that
   version somewhere, it will collide with mine. Is there something in it that I should take over?

## To set up before a merge (Alex or Simona)

- A Firestore TTL policy on `expireAt` for the subcollection `poker_turns`. It holds the bots' closed turns with their hole cards,
  read by the server only.
- New collection `poker_ledgers` (what all free play spent today), and a field `dailySpend` in `poker_users`. No client may
  read or write either.
- `config/limits` can lower the limits without a deploy: `pokerFreeDailySpendUSD`, `pokerFreeMonthlySpendUSD`,
  `pokerFreePoolDailySpendUSD`. A value above the ones in the code is ignored.
- `scripts/migrate-model-ids.ts --dry-run`: some old models are gone. A free table with several Gemini Flash-Lite bots breaks the free
  tier's new cap of one, so it can refuse a change of model.

## For Simona to try with real models

- [ ] A production build with the real environment. Without keys it compiles and then stops at the missing `FIREBASE_*`.
- [ ] On every free model: an intro, a betting turn, a reply, and taking notes (lower `memory` in `config/game.ts` to get there
      quickly). One answer schema for all of them now, without a `reasoning` field.
- [ ] The share of input read from the cache after ten hands. It should grow with the game.
- [ ] A bot's notes: useful, and in character?
- [ ] Portraits with the library's new image call
- [ ] Limits: set `pokerFreeDailySpendUSD` to something small and play into it. Banner, chat, new table, profile.
- [ ] A table saved before these changes: does it go on?
- [ ] One table in two tabs: every action once
- [ ] A new table on each game master model: five different characters, not all of them starting the same way, and the
      reasons read well when you tap a seat
- [ ] Do the play styles show? A reckless bot should raise far more than a scared one.
