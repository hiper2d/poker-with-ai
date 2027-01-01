// Bets until everybody folds, then shows the cards, and prints what that did. Needs a few hands until a bluff works.
//   node scripts/show-local.mjs http://localhost:3214 [width height seats hands]
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '720', seats = '4', hands = '25'] = process.argv.slice(2);
const p = await open(`${base}/games/new`, Number(width), Number(height));
const buttonAt = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test(b.innerText.trim()))`;
const press = (text) => p.eval(`(() => { const b = ${buttonAt(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(80)) if (await p.eval(js)) return true;
  await p.shot(`shots/show-${width}-stuck.png`);
  await p.close();
  throw new Error(`waited for ${js}`);
};
await until(`!!${buttonAt('^\\d+$')}`);
await p.wait(800); // hydration
for (const [placeholder, text] of [['Dune', 'A night train'], ['Paul', 'Alex']]) {
  await p.click(`input[placeholder^="${placeholder}"]`);
  await p.eval('document.activeElement.select()');
  await p.type(text);
}
await press(`^${seats}$`);
await press('Deal the characters');
await until(`!!${buttonAt('open the table|take your seat')}`);
await press('open the table|take your seat');
await until(`location.pathname.startsWith('/games/') && !!${buttonAt('^(fold|deal next hand)$')}`, 40_000);

let bluffs = 0;
let others = 0;
let hand = 0;
const moves = {};
for (const end = Date.now() + 50_000; hand < Number(hands) && Date.now() < end; await p.wait(120)) {
  if (await p.eval(`!!${buttonAt('^(play them again|skip to the end)$')}`)) break;
  const offer = await p.eval(`${buttonAt('^show (the bluff|your cards)$')}?.innerText`);
  if (offer) {
    await p.shot(`shots/show-${width}-offer.png`);
    await press('^show (the bluff|your cards)$');
    await until(`!${buttonAt('^show (the bluff|your cards)$')} && !!${buttonAt('^deal next hand$')}`);
    await p.wait(1800);
    await p.shot(`shots/show-${width}-${/bluff/i.test(offer) ? `bluff${bluffs++ % 3}` : 'cards'}.png`);
    console.log(await p.eval(`[...document.body.innerText.matchAll(/.*(shows? nothing|You show |bluff and is|saw how strong).*/g)].map((m) => m[0]).slice(-3).join(' | ')`));
  } else if (await p.eval(`/(?<!You )shows? nothing/.test(document.body.innerText) && !/Alex shows nothing/.test(document.body.innerText) && !!${buttonAt('^deal next hand$')}`)) {
    await p.shot(`shots/show-${width}-theirs${others++ % 3}.png`);
  }
  if (await press('^deal next hand$')) { hand++; continue; }
  if (!(await p.eval(`!!${buttonAt('^fold$')}`))) continue;
  // Limp in, then everything on the flop: the stand-ins call a bet of the pot nearly always.
  if (await press('^bet…')) {
    await p.wait(100);
    await press('^all in$');
    await p.wait(100);
    await p.eval(`[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && /^(all in|bet [\\d,]+)$/i.test(b.innerText.trim())).at(-1)?.click()`);
    moves.bet = (moves.bet ?? 0) + 1;
  } else if (await press('^(check|call)')) moves.call = (moves.call ?? 0) + 1;
}
await p.shot(`shots/show-${width}-last.png`);
console.log({ hand, moves, bluffs, others });
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
