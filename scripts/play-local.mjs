// Plays the local game (POKER_LOCAL=1, lib/local) through the real pages for about a minute and
// says how the time went. Needs browser.mjs and its headless Chrome.
//   node scripts/play-local.mjs http://localhost:3211 [seconds] [seats] [width height] [allin]
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3211', seconds = '45', seats = '4', width = '1280', height = '900', manner = ''] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });

const p = await open(`${base}/games/new`, Number(width), Number(height));
const buttonAt = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test(b.innerText.trim()))`;
const press = (text) => p.eval(`(() => { const b = ${buttonAt(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(80)) if (await p.eval(js)) return true;
  return false;
};
const fill = async (placeholder, text) => { await p.click(`input[placeholder^="${placeholder}"]`); await p.eval("document.activeElement.select?.()"); await p.type(text); };

await until(`!!${buttonAt('^\\d+$')}`);
await p.wait(800); // hydration
await fill('Dune', 'A riverboat casino, 1890');
await fill('Paul', 'Alex');
await press(`^${seats}$`);
await press('Deal the characters');
if (!(await until(`!!${buttonAt('open the table|take your seat|start|sit down')}`))) {
  await p.shot('shots/stuck.png');
  throw new Error('no table to open: ' + (await p.eval('document.body.innerText')).slice(-400));
}
await p.shot('shots/preview.png');
await press('open the table|take your seat|start|sit down');
await until(`location.pathname.startsWith('/games/') && !location.pathname.endsWith('/new')`);

const waits = [];
let hands = 0, actions = 0, shot = 0, since = Date.now();
const end = Date.now() + Number(seconds) * 1000;
while (Date.now() < end) {
  const text = await p.eval('document.body.innerText');
  if (/takes? it all/.test(text)) { console.log('game over'); break; }
  if (/You are out in/.test(text)) await p.shot('shots/out.png');
  if (await press('^(deal|watch the) next hand$')) { hands++; await p.shot(`shots/result-${hands}.png`); await p.wait(300); since = Date.now(); continue; }
  const my = await p.eval(`!!${buttonAt('^(check|call)')} && !!${buttonAt('^fold')}`);
  if (my) {
    waits.push(Date.now() - since);
    if (shot++ < 2) await p.shot(`shots/turn-${shot}.png`);
    // Mostly calls, sometimes folds or raises.
    const roll = Math.random();
    if (manner === 'allin' && (await press('^(raise|bet)'))) {
      await p.wait(120);
      await press('^all in$');
      await p.wait(120);
      await press('^(raise|bet) ');
    } else await press(roll < 0.2 ? '^fold' : roll < 0.35 ? '^(raise|bet)' : '^(check|call)');
    actions++; await p.wait(400); since = Date.now();
  }
  await p.wait(80);
}
await p.shot('shots/last.png');
waits.sort((a, b) => a - b);
console.log({ url: await p.eval('location.pathname'), hands, actions, medianWaitMs: waits[waits.length >> 1], longestWaitMs: waits.at(-1) });
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
