# Plan

What gets built, in which order. The design and Alex's reasons are in `docs/redesign.md`. Priorities marked
"high (Alex)" are only changed by Alex. Marlow keeps this file.

## Features

| # | Feature | Priority | State |
|---|---|---|---|
| 1 | The newest `@hiper2d/ai-agents` | high (Alex) | done (0.56.0), check again each session |
| 2 | Limits for free play | high (Alex) | built, needs a try with real models |
| 3 | Context that only grows, notes, one call per bot | high (Alex) | built, needs a try with real models |
| 4 | Play styles and relations, faces on the seats | high (Alex) | built, needs a try with real models |
| 5 | The game itself: whole tournaments, the engine's open points | high (Alex) | built, the length waits for real models |
| 6 | Duplicate accounts | high (Alex) | built, needs setup and a try with real accounts |
| 7 | Several people at one table | high (Alex) | **being built**, steps 1 to 6 of 7 are built, closed in production until the Firebase config is set |

## Now: several people at one table

The design and the seven steps are in `docs/plan-multiplayer.md`. Nobody can invite in production yet: `INVITES_OPEN` in
`config/game.ts` opens with the public Firebase config (and in local play).
`node scripts/join-local.mjs` plays two people at one local table, `node scripts/live-local.mjs` then checks that words and a deleted table arrive.

## Built: play styles and relations

- [x] Five play styles, moved by big pots, wearing off (`lib/game/play-style.ts`)
- [x] A face on each seat, the reason in the events and in the seat dialog, the style in the bot's turn
- [x] Story generation picks the first style with a reason the player can read. It is screened with the cast.
- [x] What the human says moves styles and relations, judged at once. What bots say is judged once, when the next hand is dealt.
      The judge answers "warmer, colder or nothing" instead of picking one of the five relations: a single message rarely
      shows a whole relation, and "neutral" would have pulled everything to the middle. It is still one step.
- [x] Relations, their first ones from the story, moved by painful pots and by who sends whom home
- [x] Relations in the seat dialog, your own seat shows what they think of you, changes stand in the talk
- [x] What a relation does in play: goes after, goes easy on, believes (in the bot's turn)
- [x] A stand-in judge for local play (`lib/local/fake-judge.ts`), and every call goes through the spending check
- [x] Strangers played it (2026-12-30, one who talks, one who plays cards), then the design step on a computer and a phone

## Built: the game itself

What was dull or unclear when I played it (with stand-in models, so this says nothing about how well they talk):

- [x] After you fold the others' moves follow each other without a pause. The models' own thinking time stays. Is that enough?
- [x] Speech bubbles: none on the felt of an upright phone (the talk has its strip there, the seat gets a mark), none over shown cards
- [x] A result stands where the pot was: who won how much with what. Every shown hand has its name.
- [x] The events list: one paragraph per street, all-ins and results stand out, no trace of the Pit Boss (`lib/game/event-feed.ts`)
- [x] A game stopped by an error or a limit says "paused" on the seat and beside the buttons. On a phone the error box no longer hides the table.
- [x] Going out and winning: your place, who sent you home, a new table, or watch on. Before, the game was stuck one hand after you went out.
- [x] The new table page says at once when the day's tables are used up. The list of tables names the rivals and your chips.
- [x] Blinds and button after somebody is out: the dead button rule (`nextPositions` in `lib/game/flow.ts`)
- [x] All in: everybody's cards go face up and the board comes street by street. Kickers are named, chips nobody called are
      explained, blinds that go up are announced, and who is out can watch to the end.
- [ ] The length of a tournament. With stand-ins (they call too much, so real ones may differ), the middle of 150 games each:
      4 seats 87 hands and 509 moves, 6 seats 106 hands and 685 moves. With blinds up every 5 hands instead of 8: 64 and 106
      hands. At 4 seconds a move that is well over half an hour. Measure with real models before changing the numbers.
- [x] The first move that fits a style you talked somebody into gets a line: "Mara is reckless and calls, because Alex got under
      Mara's skin." (`wordsShow` in `lib/game/play-style.ts`). It is the headline over the table, too.
- [x] Found by a player on a phone (2026-12-30): when nobody posted a small blind and everybody folded, the game stopped for good. The
      big blind wins the hand now. Tables that stopped like this go on with "Try again".
- [x] From the same player: after an insult the card said only "Playing steady" and "has nothing against you", because the bot was cautious
      and friendly before. The reason says what changed now.
- [x] A raising war is one sentence in the events: "Vex raises to 800, Mara to 1,600, Vex to 3,200."
- [x] The new table form says how the game is played: chips, blinds, last one standing

## Built: the end of a night and a rematch (2026-12-31)

Marlow's own idea: the last screen is where somebody decides whether to play again, and it had one line and "New table".

- [x] The night in up to five lines on the end screen (`lib/game/night.ts`)
- [x] "Play them again": the same characters with their feelings and a memory of the last night (`lib/game/rematch.ts`)
- [x] The name of your own hand beside your cards
- [x] Found by a stranger (2026-12-31): a bet that everybody folded to counted as won ("You win 4,100" for a gain of 300). Now it goes back first, as at a
      showdown. Hands from before keep their old sums.
- [x] Portraits that a used-up day stopped are drawn on the next visit
- [x] The end quotes what you said that moved the most people, and what it did (`wordsThatLanded`)
- [x] Last words: whoever goes out gets the floor before the winner and is told that it is their farewell, to whoever sent them home (`resultSpeakers`,
      `buildReplyTail`). The talk marks them, and the end quotes them when you did it. No extra calls: it is the reply a loser had before.
- [x] An upright phone shows your last cards under your seat once the night is over
- [x] Folding when a check is free asks once: "Fold anyway?" (`FoldButton`)
- [x] From two strangers (2026-12-31, four seats on a phone and six on a computer):
      "Pot" and "½ pot" left out your own call; the headline was a move behind during an all-in; a seat's "all in 9,500" beside a bet of 9,300;
      a win much smaller than the pot said nothing about the bet that went back; an amount can be typed now; the talk takes your words while
      somebody speaks; whoever is out has "out" on the seat and not 0; with four seats on a phone the shown cards lay on the board.
- [x] "Skip to the end" for whoever is out (`lib/game/play-out.ts`): the rest is played at once by simple code (`quick-move.ts`) that knows
      each character's play style, without a model call. It works at a table that a limit has stopped, too. The log tells who went out,
      then the last one to go and the winner speak (two calls at most). Never while a person still plays. "Watch" shows every hand, as before.
- [x] On a phone with a narrow felt the side seats move out, off the board. Still crowded: six people who all show on a very small phone.
- [x] On a computer a speech bubble stands beside its seat's bet (before, about one in six lay on a bet)
- `node scripts/rematch-local.mjs http://localhost:3214 2 390 844` plays a night to its end and into the second one.

## Built: dares (2026-12-31)

Marlow's own idea, easy to remove (one file and the pieces of `GameRoom.tsx` that name it). A night of a hundred hands had one goal, and nothing in it
asked you to deal with the characters.

- [x] Three dares for each night and player (`lib/game/dares.ts`): move somebody with words, send one rival home yourself, and one for the cards.
      They follow from the table's id, and the log says whether they are done: nothing is stored, no model is asked.
- [x] A pill with the count, gold until somebody has looked, a dialog with what it takes, a message when one is done, a line at the end of the night
- [x] In a rematch the rival is whoever sent the host home the night before (`rival` in the game document, set by `lib/game/rematch.ts`)
- [x] From two strangers (2026-12-31, three seats on a computer, six on a phone): the end says who went home after you and to whom; a missed dare says why;
      Escape closes the dares; "Theme is required" scrolls into view; no dead buttons while you are all in; "Watch" deals at once; a memory line is
      never the headline; the form for a new table remembers the last one in the browser (/privacy says so); a long pot number stays clear of the bets on a phone; a tiny pot is not "your biggest pot" beside a huge one.
- [x] From the same two: words that backfired have another name at the end of the night (2027-01-01)
- [ ] Are they too hard or too easy? Two of three were done by hand 3 with three seats, with stand-ins. Only real models can tell for the two about play styles. The numbers are at the top of the file.
- `node scripts/dares-local.mjs http://localhost:3214 390 844` shows them and plays until one is done.

## Built: showing your cards (2027-01-01)

Marlow's own idea: a bluff that worked was a secret, and nothing came of it. Now it is a way to deal with the characters, like words.

- [x] Whoever bet and got everybody to fold may show (`lib/game/show.ts`). From four big blinds won, a bluff makes those who folded bolder and a strong hand makes them
      more careful, one step each. Only hot characters become reckless over it. The button says what it will do, and no model is asked for that.
- [x] The last one who folded may answer it (one reply out of the night's budget). Everybody's notes say what was shown.
- [x] Bold and reckless characters show a person their bluff about every second time. Code decides it.
- [x] A fourth dare for the cards: win with a bluff and show it. This changes the third dare of tables that are open now.
- [x] Shown bluffs are counted in the record, and the next table has heard of them
- [x] From two strangers (2027-01-01, four seats on a computer, five on a phone): the button names who will change, and says why when nobody will; a shown bluff or a strong
      hand counts for the dares "make somebody play reckless / scared"; your shown cards lie on a phone's felt, too; your own bet no longer hides behind the board on a
      phone; "Your last 700 came back, uncalled"; the header doesn't say twice that a hand is over.
- [x] From the same two, later: a mood shows in play (the next section); "neither likes nor dislikes you" instead of "has nothing against you"; a cut-off table name is
      whole when the mouse rests on it; the headline names the bet that a fold or a call answers.
- [ ] Still open: a pot-sized bet on the flop won five times out of five (stand-ins, look again with real models).
- [ ] Is one step right, and four big blinds? With real models only. The numbers are at the top of the file.
- `node scripts/show-local.mjs http://localhost:3214 1280 720 4` limps in, bets everything on the flop and shows. `/dev/table?show=bluff` and `shown` are the two layouts.

## Built: what a mood was worth (2027-01-01)

Marlow's own idea: talking somebody into being reckless is the heart of the game, and when it paid, the table showed one more lost hand.

- [x] At a showdown where a bold or reckless character put five big blinds or more in with next to nothing, the table says so, and whose doing it was: "Mara was reckless:
      9,100 on a pair of 8's. Your doing." (`lib/game/tell.ts`). Code decides it from cards that everybody has seen. In 3,600 simulated hands it came once in about 40.
- [x] The end of a night adds up what such hands put into pots that you won, and calls your words "Words you may regret" when they stirred up whoever sent you home
- [x] The local stand-ins play their mood (`NERVE`, as in the quick end of a night). Before, they ignored it, so strangers could not see one.
- [x] Found on the way: at a four-seat table on a computer the side players' cards lay on the board and the result
- [x] From two strangers (2027-01-01, one who talks, four seats on a computer; one who plays cards, five on a phone): a reason that pushed the other way is never given as
      the cause ("Silas is bold and raises, because Nora made Silas nervous", `drivenBy`); words that can't push anybody further say so; "Everybody else folded" instead of "Nobody
      called"; bets beside a level seat or the pot are not covered; "Mara is thinking" stands once on the screen.
- [x] The card player saw all faces steady for 18 hands. A result moves a mood from a tenth of the stack now (before: a fifth), and mild moods last 8 hands instead of 6. In a
      simulation with five seats everybody was steady in 48 percent of the hands before and in 32 now. The numbers are `RULES` in `lib/game/play-style.ts`.
- [ ] From the same two, still open: many hands are checked down to the end (stand-ins, look again with real models); "Make somebody reckless" took one insult when a win had made them bold before; words to somebody who is out can hit another (the stand-in judge).
- [x] The other side: a character you frightened who folds to your bet "was scared and left 600 behind. Your doing." It never says what the cards were.
- `node scripts/tell-local.mjs http://localhost:3214 1280 800 60` insults Mara in every hand and calls until the line comes. With `crush` at the end it frightens Mara and bets. `/dev/table?show=tell` and `four` are the layouts.

## Built: what gives them away (2027-01-01)

Marlow's own idea: a call was a guess. Now a player can learn to read each character, and a mood they caused helps them do it.

- [x] Two signs for each character, "Watch Mara" when you have to answer Mara's bet (once on each street), the sign beside your hand with what it meant before, and at the end of the
      hand what it meant now. Only the watcher sees it. The seat's dialog keeps count, /rules explains it (`lib/game/signs.ts`, `watchBettor`).
- [x] The line between good and weak is the top pair. In 200 simulated nights with five seats, a line at "next to nothing" gave 4 looks a night, and 9 percent of those bets were weak: nothing to
      read. Now it is 10 looks in 39 hands, 5 of them explained by shown cards, and 24 percent weak. Real models bluff more or less than the stand-ins, so measure again.
- [x] A rematch keeps the signs, and what you found out
- [x] From a stranger on a phone (2027-01-01, three seats): the hand being played counted as unknown; the sign of somebody who had folded stayed; a second bettor couldn't be watched;
      the screen after going out didn't say what the last sign meant; "weak" now says where the line is.
- [x] From a stranger on a computer (2027-01-01, four seats; called a raise with 9's only to learn a sign, and won 1,500): four looks in 26 hands were too few to use what was learned, so one look
      a street instead of a hand, and a new table starts with a tip about one sign of one character; odds in numbers instead of "hard to read"; an old sign is told in the past tense.
- [x] From the same one: a pot too small to change anybody says that showing is just for fun (2027-01-01)
- [x] From the phone: new cards are the headline when you act first on them, with the move that brought them: "Mara called. Turn: A♣" (2027-01-01)
- [x] From the phone: names, chips and faces can be read now, see "Built: seats one can read on a phone"
- [ ] From the phone, still open: "Your words that landed" names one message only. The dares about moods say how far it is now: "Mara is cautious now. One more step."
- [x] From a stranger on a phone (2027-01-01, four seats, 20 hands; the signs changed five decisions, and working out the second sign from the first was "the best moment"): before the
      flop it says "good cards to start with", and the dialog defines good for both; when both signs seem to mean the same, the dialog says that one has misled you; "New to you" says what the other
      sign means; "shows a bluff" instead of "shows nothing"; cards have large ranks and suits.
- [x] From a stranger on a laptop (2027-01-01, three seats, three nights with a rematch; "Watch" was "the best thing here"): a flop sign stayed up on the turn as if it still counted, and cost
      1,300 chips. Now it says its street, fades, and says that a new card has come. "Weak" says what it means: "So far less than top pair, 2 of 3 times".
- [x] From the same one: whoever changed a name after the characters were dealt was called by the old one in the story, and the feelings written for the old name were lost (`lib/game/rename.ts`)
- [ ] From the same one, still open: one can't tell whether a friendship changes how somebody plays;
      raises before the flop often win just the blinds (stand-ins, look again with real models); "Skip to the end" makes the winner mean little.
- [ ] From the phone, still open: nothing to watch while rivals only check and call (the first look came in hand 7).
- [ ] Are the signs right too often or too seldom? The numbers are `TRUE_SIGN` at the top of the file.
- `node scripts/watch-local.mjs http://localhost:3214 1280 720 40` watches and calls. `/dev/table?show=watch`, `sign` and `meant` are the layouts.

## Built: a lie that is found out (2027-01-02)

From a stranger (2027-01-01): said "Aces", showed sixes, and nobody cared. What you say about your own cards is something the characters remember now.

- [x] The judge of table talk gets one more question in the call it makes anyway: does the speaker claim a strong hand, a weak one, or nothing? No new call, and only for a person who holds cards (`talkCase`).
- [x] When the cards are seen (showdown, or shown), code says whether it was true (`lib/game/word.ts`). A claim is a lie only if it was wrong when it was said and is still wrong at the end, by the line of the signs
      (top pair). "I have aces" in plain English has to be aces. Cards nobody saw prove nothing. A judge who is slower than the cards still counts.
- [x] The table says it once, with the result: 'You said "Aces" and had a pair of 6's. A lie, and they all saw it.' The bots read it in the log (message type WORD)
- [x] Each bot's turn says what a person claims now, how often their word was true, and whether to believe them. Your own seat's dialog says what your word is worth. A rematch remembers it.
- [x] The button that shows your cards says when it would prove you a liar. The end of a night has "Your best lie".
- [x] How the judge understood a claim reaches only the page of the one who said it (`ownClaims`)
- [x] The stand-ins believe or don't (`belief` in `lib/local/fake-agent.ts`)
- [x] From two strangers (2027-01-02, one who talks, three seats on a computer; one who plays cards, four on a phone): a lie could be wiped out by "only kidding" after it had worked, now words can be taken back
      only until somebody has moved; "I don't have a strong hand" was heard as a strong one (stand-in judge only, the real one is told about denials now); "You claim a strong hand" stands beside the cards on a
      phone and survives a reload; a claim that won unseen says who folded; a friend "wants to believe you" instead of contradicting what your word is worth; Escape closes the seat dialogs.
- [ ] From the same two, still open: they couldn't tell whether a rival folded to the words or to the bet (stand-ins, look again with real models); showing small honest hands repairs a bad word cheaply; seven of
      twelve hands ended before the flop when one raises (stand-ins); two players left over is the dullest part of a night.
- `node scripts/word-local.mjs http://localhost:3214 1280 800 30` claims aces in every hand until the table says something about it. `/dev/table?show=lie` is the crowded layout.

## Built: seats one can read on a phone (2027-01-01)

Three strangers said that names and faces were tiny while half of the screen was empty.

- [x] The felt takes the shape of the room: rounder on a tall phone, flatter on a low one. On a 390 pixel phone with six seats the names grew from 9.5 to 13 pixels and the faces from 15 to 25 (`MobileTable`, `compact` in `SeatPill`).
- [x] The face sits on the upper corner of the seat and no longer on the number of chips. A seat says "raise" without the amount, which lies on the felt anyway.
- [x] With five and six seats the side seats are below the board: five cards used to lie under them
- [x] Bauhaus stacks name and chips, or three seats would be wider than the screen
- [ ] Still crowded: six people who all show on a phone as low as 640 pixels. In Pixel the longest seat touches its neighbours.

## Built: a record across nights (2026-12-31)

What both strangers missed: dares and won nights led nowhere.

- [x] Nights, wins, whom you sent home and dares are kept with the account (`lib/game/record.ts`, `lib/player-record.ts`). A night counts when your own part is over.
- [x] The dares you have done decide what people call you, from a stranger to a legend. It stands on the Tables page, on the profile with your last
      nights, and at the end of a night. /rules and /privacy say so.
- [x] The characters of a new table have heard of the host: numbers and the name, in their system prompt
- [x] A friend's page at the end of a night, played by two people: their own place and record, no buttons of the host
- [x] Found on the way: on a computer screen lower than about 800 pixels the felt lay on the headline, the buttons and your own seat. Now it fits the room
      (`scripts/felt-local.mjs` measures it).
- [x] Found on the way: both the winner and the loser commented on every hand, so a free table had used its 60 replies after about 30 of 90 hands. After that nobody
      answered, and nobody had last words. The limit is the same, but now it lasts the night (`lib/game/chat-router.ts`).
- [x] Six shown hands on a low computer screen (650 and 720 pixels) no longer touch the board
- [x] From two strangers (2026-12-31, three seats, a low laptop and a phone): the end panel and the talk squeezed the felt of a 740 pixel phone; "You are
      out in 2nd place" for a moment when the night was already decided; cut-off themes hid which night it was; a new table says that it has heard of you.
- [ ] From the same two, still open: "You win 100" when 50 of it were your own; the final screen drops the quote that the first one had on a low screen;
      they would like a score against each rival on the profile. The biggest pot with its hand is there since 2027-01-01, for nights from then on.
- [ ] Nights from before this don't count. Right thresholds for the names? They are at the top of `lib/game/record.ts`.

## Built: duplicate accounts

One person gets one free allowance. The rules are in `lib/duplicates/rules.ts`, taken over from Werewolf in a smaller form.

- [x] A browser id (cookie and storage), checked once a day for signed-in free players only
- [x] The same browser links two accounts. Otherwise two signs have to point at the same account: computer, address, numbered name.
      Phones are never linked by computer and address, because two of one model look the same.
- [x] The group's spending is added up before every model call (`withSharers`). Nothing is moved, nobody is locked out.
- [x] The player is told: in the limit message, on the profile, beside the sign-in buttons, and on the new page /privacy
- [x] Left out on purpose: canvas, versions, the table of network owners, handing an old id to a new browser at the same
      address. Only hashes of the computer and the address are stored.
- [ ] The five tables a day still count per account. The money doesn't, so this can wait.
- [x] After a review: the computer is recognised by graphics card, screen, platform and time zone only (settings of the browser made two
      browsers on one computer look different). A new free table needs a check from the last two days (`assertDeviceSeen`).
- A wrong link is undone by hand on `poker_users/{email}` with one field: `sharesWithNobody: true`.

## Built: double or nothing (2027-01-02)

Marlow's own idea, easy to take out (`lib/game/duel.ts`, `doubleOrNothing`, `DuelButton`). Both strangers of the night before called the last two players the dullest part of a night.

- [x] When only a person and one character are left, "Double or nothing" offers one hand for everything: the same chips from both before the cards are dealt, so the chances are even and nobody gains by asking
- [x] The character's mood and how far apart the stacks are decide the answer (`APART`), and the dialog gives it before one presses, with the mood it would take. Far ahead a character can spare the
      chips, far behind it has nothing to lose, in between words have to do it. The button is gold when the answer is yes.
- [x] No model call for the answer. The characters read in the log that nobody had seen the cards (found on the way: they never read GAME_STORY lines)
- [x] At a table for two only after ten hands, or a won night would be one coin flip
- [x] Seen on a computer and a phone (upright and lying), with three buttons in one row
- [x] Measured with the quick end of a night, 200 nights each: the last two take 17 to 23 hands of 45 to 55 (the middle), and 41 or more in a tenth of the nights
- [x] From two strangers (2027-01-02, one who talks, on a laptop; one who plays cards, on a phone): a short stack never got a yes, so the rule was turned round; the pot showed 30,000 when 7,900 each were
      played for; it was called "All or nothing", but the winner often only doubles; the dialog says that praise makes nobody reckless. The card player called the last two "the best part of the night".
- [x] From an impatient stranger on a phone (2027-01-02, with the new rule): said yes to it three times in a row and lost the night in three taps, "the best bit", but "the button replaced the poker". Now three ordinary hands
      come in between (`HANDS_BETWEEN`). The button in the dialog names the amount, and the end of a night on a phone shows five lines at most, so that the cards don't lie on the board.
- [x] From a patient stranger on a laptop (the same rule, two nights, won the second with it): insulting Silas after the refusal was "the best moment". A refused offer is dim now, and "Deal next hand" no longer flashes after
      the hand that decides the night.
- [x] A character who won twice in a row was still reckless, which "felt fake": a big win takes them down to bold now. In 400 simulated nights reckless seats went from 1.8 to 1.6 percent.
- [x] Nobody remembered the dares (0 of 3 for three strangers of five): see "Built: a night that speaks up"
- [ ] From the same two, still open: raises before the flop win nearly always until somebody calls (stand-ins, look again with real models); game-over seats on a laptop are small.
- [x] "The pot was too small to change anybody" comes once a night; a claim that was true when it was made says "then", and a lie with two pair says that most of it lay on the board
- [x] A bold or reckless character asks for double or nothing itself, after the hand that made it possible
- `node scripts/duel-local.mjs http://localhost:3214 390 844 50 provoke` (without `provoke` it only asks). `/dev/table?show=duel` and `dare` are the layouts, for a no and a yes.

## Built: a friendship one can see (2027-01-02)

From a stranger (2027-01-01): "I can't tell whether a friendship changes how somebody plays." The bots are told to go easy on friends and after enemies, but nobody saw it happen.

- [x] Code finds it in cards that everybody has seen (`lib/game/bond.ts`): a friend with top pair or better who never bet it against a person, an enemy who paid to see them with next to nothing
- [x] The table says it: "Mara likes you and only checked with a pair of K's." A lie or a mood in the same hand comes first. It names both facts and no cause.
- [x] The stand-ins act on friends and enemies
- [x] Measured with stand-ins, 4,000 hands each: one friend gives a case in 26 to 46 hands, one enemy in 69 to 93. Real models will differ.
- [x] Seen in real hands on a computer and a phone: three of four runs had one within ten hands, when one only checks and calls (`node scripts/bond-local.mjs http://localhost:3214 390 844`)
- [x] From a stranger on a phone (2027-01-02, sociable, four seats, 23 hands): saw it once ("saved me up to 5,450 chips"), and said that without the line they would have guessed neither friend nor enemy. One compliment was
      enough for a close friend, now somebody has to like you for three hands first (`CLOSE_AFTER` in `lib/game/talk.ts`); the end of a night names the hand in which a friend held back; on a phone the last hand no longer lies
      on the board when you are out, and the headline isn't cut in the middle of its reason.
- [ ] From the same one, still open: kindness makes rivals bold, so being nice brings bigger raises (meant like that, but a surprise); some insults get no visible answer (the stand-in judge knows few words)
- [x] The end of a night says "What feelings did", and /rules explains it

## Built: a night that speaks up (2027-01-02)

Small things that were there, but that nobody noticed at the moment they could have used them.

- [x] A dare that is one step away says so once a night ("A dare within reach: Win 3 hands in a row. You won the last 2. One more."), and the pill is gold as long as it lasts (`near` in `lib/game/dares.ts`).
      It keeps off the seats: in the felt's corner on a computer, on the talk on a phone.
- [x] The result says whom a hand made scared or reckless, and what that is good for: "Mara is reckless now. Wait for a good hand." Only when no lie, mood or friend has the line. With quick moves about once in 50 hands.
- [x] A series of rematches has a score: "Nights won: Mara 2, you 1." (`lib/game/series.ts`). The bots know it from the third night on.
- [x] On a laptop 1,024 to 1,279 pixels wide "Watch Mara" lay on your own name and chips
- [x] The headline about a mood says how much the bet is: "Mara is bold and raises to 7,700, all in, because Nora gave Mara courage."
- [x] From two strangers (2027-01-02, one who talks, four seats on a laptop; one who plays cards, three on a phone): the first did all three dares by hand 9 and remembered them all. The second was disturbed by the message with
      a raise to answer, so it waits until the hand is over now. "New to you" was wrong for a sign seen in three hands; two raising seats covered a face on a phone; "raises to 1..." was cut off; "can't push Mara any further" says
      where Mara stands; four kinds of news at once lay on the cards of a low screen; "You have nothing, chicken" counted as a claim about one's own cards (stand-in judge only).
- [ ] **Next (Marlow): new dares after three of three.** "Dares 3/3 offered nothing new": one harder dare at a time, perhaps, for the rest of the night.
- [ ] From the same two, still open: "Nudge" looked like a choice of whom to talk to, and made Silas speak; a second shown bluff changed nobody and didn't say why; "You sent Silas home" when somebody else won their side pot;
      "spent this game $0.10" beside the badge FREE; the bet panel makes the table small on a laptop (`shots/s1-09-bet.png`).
- `node scripts/dares-local.mjs http://localhost:3214 390 844 near` plays until a dare is within reach and takes a picture. `/dev/table?show=three` is the phone with two raising seats.

## Tech debt

- Nothing limits how many new browser ids one account may make. Each is one small document that expires.
- Deleted tables don't count towards the tables per day.
- `lib/screen/` has its own Jev and OpenAI clients. The library has `decide` now.
- 5 lint errors from before 2026-12-29 (state set in effects in `GameRoom.tsx`, a `require` in `measure-layout.js`).
- `next dev` doesn't notice every edit in the sandbox: restart it before testing a change.

## Questions for Alex

None open. He answered the first five on 2027-01-01: Kimi Flash is in the free tier, MiniMax's flagship stays paid until Simona has measured a poker turn
on it; `lib/ai/bot-turn.ts` stays as it is here; the email on /privacy is the one from Werewolf; BetterStack keeps the logs for 3 days; a free guest at
a paid host's table pays their part from free play.

## When somebody asks to be deleted (by hand, Alex or Simona)

/privacy promises it: the account (`poker_users/{email}`), their tables (`poker_games`, with `poker_views`), the records of the device check
(`poker_devices`), and **their email in `sharesWith` of other accounts.** Check the ids in `poker_devices` for other accounts that used the same browser.

## To set up before a merge (Alex or Simona)

- A Firestore TTL policy on `expireAt` for `poker_devices` (180 days, /privacy promises it). Also check that the ones on `poker_games`,
  `poker_requestStats` and `poker_screenCalls` are on: /privacy names their times, too.
- New collection `poker_devices` and the fields `sharesWith`, `sharesSince`, `sharesWithNobody`, `deviceSeenAt` in `poker_users`. No client may read or
  write them.
- New server-only field `record` in `poker_users` (nights, wins, dares, shown bluffs, the biggest pot, the last ten tables with their themes). No client may write it.
- `AUTH_SECRET` keys the hashes. When it changes, computers and addresses are no longer recognised, browsers still are.

- New server-only fields in `poker_games`: `driver`, `noMoney`, `paidBy`, and `claims`. The first three hold emails, so no client may read a game document directly.
- For several people at one table, in this order, because the last step opens invites:
  1. The rule for the new collection `poker_views`. Its text is in `docs/plan-multiplayer.md`, under "Live changes".
  2. A Firestore TTL policy on `expireAt` for `poker_views` (it holds each player's own cards).
  3. If the project's web API key is limited to certain websites, poker's have to be on the list.
  4. The public web config, the same four values as Werewolf's: `NEXT_PUBLIC_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_APP_ID`.
     Try it in a preview first. Who sits at a shared table then also appears as a user `poker_...` in the project's Firebase Authentication.
- A Firestore TTL policy on `expireAt` for the subcollection `poker_turns`. It holds the bots' closed turns with their hole cards,
  read by the server only.
- New collection `poker_ledgers` (what all free play spent today), and a field `dailySpend` in `poker_users`. No client may
  read or write either.
- `config/limits` can lower the limits without a deploy: `pokerFreeDailySpendUSD`, `pokerFreeMonthlySpendUSD`,
  `pokerFreePoolDailySpendUSD`. A value above the ones in the code is ignored.
- `scripts/migrate-model-ids.ts --dry-run`: some old models are gone. A free table with several Gemini Flash-Lite bots breaks the free
  tier's new cap of one, so it can refuse a change of model.

## For Simona to try with real models

- [ ] Kimi Flash, new in the free tier: an intro, a turn, a reply, notes. And what a turn costs on MiniMax's flagship, which waits for that number.
- [ ] A production build with the real environment. With made-up keys it builds and starts (2026-12-30), so only the real values are untried.
- [ ] On every free model: an intro, a betting turn, a reply, and taking notes (lower `memory` in `config/game.ts` to get there
      quickly). One answer schema for all of them now, without a `reasoning` field.
- [ ] The share of input read from the cache after ten hands. It should grow with the game.
- [ ] A bot's notes: useful, and in character?
- [ ] Portraits with the library's new image call
- [ ] Limits: set `pokerFreeDailySpendUSD` to something small and play into it. Banner, chat, new table, profile.
- [ ] A table saved before these changes: does it go on?
- [ ] One table in two tabs: every action once
- [ ] A tournament from start to end: how many hands, how many minutes, how many dollars?
- [ ] A new table on each game master model: five different characters, not all of them starting the same way, and the
      reasons read well when you tap a seat
- [ ] Do the play styles show? A reckless bot should raise far more than a scared one.
- [ ] The judge of table talk (`lib/ai/judge.ts`): insult, praise, frighten and calm a bot, and say something harmless. The first four should
      move a face, the last should not. The limit for "sure" is 0.6 for both judges (`SURE` in `lib/game/talk.ts`): too eager or too shy?
- [ ] Do relations show? Somebody who hates you should call and raise you more, a close friend should not bluff you.
- [ ] Two accounts in one browser: the second one's profile says it shares, and what one spends counts for the other. Then the same in a
      second browser on the same computer. And a private window on a phone, which should not link.
- [ ] Chrome, Firefox and Safari on one computer: do they name the same graphics card? If not, the computer sign is weaker than planned.
- [ ] Say something that moves a bot, then play on: a line says when it shows in a move
- [ ] The listener with the real Firebase: two browsers at one table, a move in one shows in the other within a second, and the network tab shows no
      `myView` calls every 4 seconds (those mean that Firebase refused; the console says why). Reading somebody else's view must be refused.
- [ ] Two accounts of two different people at one table, once invites are open: both profiles count half of each hand. One paid and one free: the paid
      one pays with the markup. Use one up and play on: the other pays all of it, and the dialog behind the table's name says so.
- [ ] The host closes the browser in the middle of a hand: after half a minute a guest's page goes on, and the host has the table back on return.
      Is 30 seconds right with slow real models? A running call is never interrupted (its lease counts).
- [ ] A rematch with real models: do the characters bring up the last night in their greeting, and does it stay alive after a few hands? Are the
      portraits the same as before (copied, nothing drawn, nothing charged)? A free table's rematch still counts towards the five a day.
- [ ] Last words: send a character home. Do they say goodbye to the right person, about something that really happened, in two sentences?
- [ ] Skip to the end after going out: do the last words and the winner's fit a night whose hands they only know from the log?
- [ ] Dares: can a character be talked into being reckless or scared in a night, or into a close friend, with words a person would really write?
- [ ] The record: after a finished night the Tables page counts it. Do the characters of the next new table know it, without reciting the numbers?
- [ ] Talk over a whole free night: does the table stay alive without using up its replies? The pace is in `chatBudget` in `config/game.ts`.
- [ ] Show a bluff: does whoever folded answer it in character, and do they call more in the next hands? Then show a strong hand: do they fold more?
- [ ] Make somebody reckless and call them down: does "Your doing" come often enough with real models, and only when it is deserved?
- [ ] A character that shows a bluff: does its own line fit what it just showed?
- [ ] Watch whoever bets for a whole night: is about a quarter of the bets weak or better still more, and does a sign help you decide? If nearly all bets are good hands, the signs are worth little.
- [ ] Say something about your cards, in other languages, too: does the judge hear strong, weak or nothing rightly (a joke, a question or "you have aces" are nothing)? Then: do the bots fold more to
      somebody whose word was good, and call a known liar?
- [ ] Double or nothing: leave one character in a night, offer it, get a no, change their mood with words, offer again. Do their last words, or what they say after winning, fit a hand that nobody chose?
- [ ] The relations the story picks: two to four, with reasons that give nothing secret away
