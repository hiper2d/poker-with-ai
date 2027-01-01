// Calls everything in a local game (POKER_LOCAL=1, delay 20), watches whoever bets (lib/game/signs.ts) and prints what the player reads.
//   node scripts/watch-local.mjs http://localhost:3214 [width height] [seconds]
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '800', seconds = '40'] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });
const p = await open(`${base}/games/new`, Number(width), Number(height));
const button = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test(b.innerText.trim()))`;
const press = (text) => p.eval(`(() => { const b = ${button(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(80)) if (await p.eval(js)) return true;
  return false;
};
const fill = async (placeholder, text) => { await p.click(`input[placeholder^="${placeholder}"]`); await p.eval('document.activeElement.select?.()'); await p.type(text); };
await until(`!!${button('^\\d+$')}`);
await p.wait(800);
await fill('Dune', 'A riverboat casino, 1890');
await fill('Paul', 'Alex');
await press('^4$');
await press('Deal the characters');
await until(`!!${button('open the table|take your seat|start|sit down')}`);
await press('open the table|take your seat|start|sit down');
await until(`location.pathname.startsWith('/games/') && !location.pathname.endsWith('/new')`);

let hands = 0, looks = 0;
const seen = new Set();
for (const end = Date.now() + Number(seconds) * 1000; Date.now() < end; await p.wait(80)) {
  const line = await p.eval(`[...document.querySelectorAll('[role=status]')].filter((e) => e.offsetParent && /hand|sign|cards/.test(e.innerText)).map((e) => e.innerText.replace(/\\n/g, ' / '))[0]`);
  if (line && !seen.has(`${hands}${line}`)) {
    seen.add(`${hands}${line}`);
    console.log(`hand ${hands + 1}: ${line}`);
    if (seen.size < 8) await p.shot(`shots/watch-local-${width}-${seen.size}.png`);
  }
  if (await p.eval(`/takes? it all|You are out in/.test(document.body.innerText)`)) break;
  if (await press('^deal next hand$')) { hands++; continue; }
  if (await press('^watch ')) { looks++; await p.wait(300); continue; }
  if (await p.eval(`!!${button('^fold')}`)) { await press('^(check|call)'); await p.wait(120); }
}
// What the seat dialog has counted.
await p.eval(`[...document.querySelectorAll('button')].find((b) => b.offsetParent && /^M?\\s*Mara/.test(b.innerText.trim()))?.click()`);
await p.wait(300);
await p.shot(`shots/watch-local-${width}-dialog.png`);
console.log({ hands: hands + 1, looks });
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
