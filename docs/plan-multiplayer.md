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
not pass to them. Possible between two hands while no character is speaking, as long as a bot is left to replace (`lib/game/join.ts`). The link carries a random key;
the host can make a new one, and the old one stops working. That is simpler than Werewolf's joining at the
preview, because a poker character has no secret role to inherit.

**Who runs it.** The host's page drives the bots, as today. Guests' pages only send their own moves and words. When a bot's turn or
a payout has waited 30 seconds, or the next deal 60, the host is gone and a guest's page takes over by itself (`lib/game/driver.ts`). It keeps
the table until the host's page makes a step again. Meanwhile the host is off the bill and that guest is on it. A person who doesn't act for 60 seconds while others wait is checked or folded, and sits out
until they come back.

**Live changes.** As in Werewolf: after every action at a shared table the server writes each player's cut view to `poker_views/{gameId}__{uid}`
(`lib/live/views.ts`), and the browser listens to its own document only, with a Firebase custom token (`livePass`). One transaction reads the
game and writes the views, so an older table never replaces a newer one, and a view that didn't change isn't written. A view carries the newest 15
messages; a page that misses some in between fetches the log once. `watchTable` never puts an older table over the page's own step (`isBehind`).
Local play has no Firebase and asks the server for the same document every second, so everything but the SDK is played there. The same asking,
every 4 seconds, stands in when Firebase refuses, and while its connection is lost (Firebase reports that as an answer from its cache, not as an error).

The uid is `poker_` and a hash of the email, apart from Werewolf's, so a pass from here opens nothing there. The rule, beside Werewolf's own:

    match /poker_views/{viewId} {
      allow get: if request.auth != null
                 && viewId.split('__')[1] == request.auth.uid
                 && (resource == null || resource.data.uid == request.auth.uid);
    }

`resource == null` is needed: the host listens before the first friend sits down, when there is no view yet.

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
   [x] The real one: views written after each action, the token, the listener. Never tried against a real Firebase
4. [x] The host's page drives, guests only act and talk
   [x] The clock for a person who doesn't act: 60 seconds, then 8 until they act again (`lib/game/clock.ts`)
   [x] A guest takes over when the host is gone (`node scripts/join-local.mjs <url> 1280 900 gone`)
5. [x] The split bill
6. [x] What two people see of each other: a person's seat says what the characters think of them and has no mood face, a guest sees when they
   may deal instead of the host, a deleted table says so. Left as it is: a seat taken after a showdown hides the character's open cards
7. [ ] Two strangers at one table, on a computer and a phone. First round 2026-12-30 (Tom hosts, Rita on a phone). Fixed: an all-in result
   shown before the board had run out, "Raise" opening at the amount of an earlier hand, a raise offered when nobody could call it, the
   host's short clock after coming back, a seat that opened nothing, costs that didn't add up. Open: Rita's first chat line never appeared
   (most likely the test tool: the send button had no name to press, it has one now. `scripts/live-local.mjs` watches a line arrive), and nobody but me has looked at the pictures. A guest who has just sat down saw no "The host
   deals next" until their first hand: fixed, they see their chips and who deals. The code was then read by somebody else (2026-12-30): "Deal next hand" could erase
   a friend who sat down in the same moment, a renewed link could come back to life, the host's cards waited for the characters' talk. All fixed.
   Second round once the real listener runs

## Needed from Alex or Simona, before it can go live

- The public Firebase config of the shared project for poker's pages (`NEXT_PUBLIC_FIREBASE_*`, four values, `.env.example`). **Setting them opens invites**, so
  the rule and the TTL policy come first
- The rule for `poker_views` above, and a TTL policy on its `expireAt`
