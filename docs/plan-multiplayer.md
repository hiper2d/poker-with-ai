# Several people at one table

Feature 7, high (Alex): invite friends, each browser gets only its own player's view, changes appear without a reload, the bill is
split equally. Taken over from `reference/werewolf/docs/plan-multiplayer.md`, but smaller: poker has one public room, and the only secrets
are hole cards.

## How it works

**A seat can belong to a person.** `Seat.player` is the account's email, on the server only. A table without it (every old one)
belongs to `createdBy`. `lib/game/players.ts` (pure) answers who sits where.

**One view per player.** The stored game keeps everything. `viewGame(game, email)` cuts what one player may see, and every way to a browser
ends in it. In the view the player's own seat is the one with `isHuman` and `humanPlayerName` is their name, so the page works as it
does for one person. Other people's seats are marked `isGuest`. Nobody gets another account's email or cards. Only the host
gets costs, models' errors and the tools to change models.

**Joining.** The host opens a table as today and gets an invite link. Whoever opens it, signed in, sees the cast and takes the
place of one character: the seat and the chips stay, the name becomes theirs, the bot goes. What the others felt about the character does
not pass to them. Possible between two hands, as long as a bot is left to replace (`lib/game/join.ts`). The link carries a random key;
the host can make a new one, and the old one stops working. That is simpler than Werewolf's joining at the
preview, because a poker character has no secret role to inherit.

**Who runs it.** The host's page drives the bots, as today. Guests' pages only send their own moves and words. When a bot's turn or
a payout has waited 30 seconds, or the next deal 60, the host is gone and a guest's page takes over by itself (`lib/game/driver.ts`). It keeps
the table until the host's page makes a step again. Meanwhile the host is off the bill and that guest is on it. A person who doesn't act for 60 seconds while others wait is checked or folded, and sits out
until they come back.

**Live changes.** As in Werewolf: at the end of every action the server writes each player's cut view to `poker_views/{gameId}__{uid}`,
and the browser listens to its own document only, with a Firebase custom token. Local development has no Firebase, so the listener sits
behind one function (`watchTable`) that asks the server every second there.

**The bill** (`lib/game/bill.ts`, pure). What the table does is divided equally: bots, Pit Boss, the judge of table talk. On the bill are the
host (unless a guest's page stands in for them) and every guest who is in the game and not away. Who is out watches for free, as in Werewolf. Each pays on their own
account's terms: paid from the balance with the markup, free from their allowance. The pool of 5 dollars a day counts each free share
once. Pictures are the host's, the check of a typed message is its author's.

Somebody with nothing left plays on and the others cover them; the table stops only when nobody has anything left. That is Alex's rule for
Werewolf of 2026-12-28 and replaces "the table stops and says who", which stood here first. `assertTableCanPay` looks at every account
on the bill before each call and writes `noMoney`; the charge is one transaction over all payers and keeps `paidBy`. Both hold emails and
never leave the server: a view has `bill` with names and one's own sum.

A guest on free play needs the device check, like somebody who opens a free table.

## Order

1. [x] Who sits where, and one view per player (`lib/game/players.ts`), used by every action. Nothing changes for one person.
2. [x] Invite link, the join page, taking a bot's place
3. [x] `watchTable` (`lib/watch-table.ts`) with the local stand-in, and a second local player: cookie `local-player=Rita`
   [ ] The real one: views written after each action, the token, the listener
4. [x] The host's page drives, guests only act and talk
   [x] The clock for a person who doesn't act: 60 seconds, then 8 until they act again (`lib/game/clock.ts`)
   [x] A guest takes over when the host is gone (`node scripts/join-local.mjs <url> 1280 900 gone`)
5. [x] The split bill
6. [x] What two people see of each other: a person's seat says what the characters think of them and has no mood face, a guest sees when they
   may deal instead of the host, a deleted table says so. Left as it is: a seat taken after a showdown hides the character's open cards
7. [ ] Two strangers at one table, on a computer and a phone. First round 2026-12-30 (Tom hosts, Rita on a phone). Fixed: an all-in result
   shown before the board had run out, "Raise" opening at the amount of an earlier hand, a raise offered when nobody could call it, the
   host's short clock after coming back, a seat that opened nothing, costs that didn't add up. Open: Rita's first chat line never appeared
   (not reproduced, perhaps the test tool), and nobody but me has looked at the pictures. A guest who has just sat down sees no "The host
   deals next" until their first hand. Second round after the real listener

## Needed from Alex or Simona, before step 3 can go live

- The public Firebase config of the shared project for poker's pages (`NEXT_PUBLIC_FIREBASE_*`, as Werewolf has it)
- A rule for `poker_views`: a signed-in user may read documents whose `uid` field is theirs. Nobody may write.
