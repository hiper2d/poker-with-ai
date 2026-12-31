// Talks to the bots of a local game (POKER_LOCAL=1) and shows what it does to them.
//   node scripts/talk-local.mjs http://localhost:3214 [width height]
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '900'] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });
const p = await open(`${base}/games/new`, Number(width), Number(height));
const button = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test((b.innerText.trim() || b.title || b.ariaLabel || '')))`;
const press = (text) => p.eval(`(() => { const b = ${button(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(100)) if (await p.eval(js)) return true;
  return false;
};
const fill = async (placeholder, text) => { await p.click(`input[placeholder^="${placeholder}"]`); await p.eval("document.activeElement.select?.()"); await p.type(text); };
const tag = `${width}`;

await until(`!!${button('^\\d+$')}`);
await p.wait(800);
await fill('Dune', 'A riverboat casino, 1890');
await fill('Paul', 'Alex');
await press('^5$');
await press('Deal the characters');
await until(`!!${button('open the table|take your seat|start|sit down')}`);
await press('open the table|take your seat|start|sit down');
await until(`location.pathname.startsWith('/games/') && !location.pathname.endsWith('/new')`);
// Until the bots have introduced themselves, the composer waits.
const say = async (text) => {
  await until(`(() => { const e = [...document.querySelectorAll('textarea, input')].find((x) => x.offsetParent && /Say something/.test(x.placeholder)); if (!e || e.disabled) return false; e.setAttribute('data-say', '1'); return true })()`);
  await p.click('[data-say]');
  await p.type(text);
  await p.wait(150);
  for (const type of ['keyDown', 'keyUp']) await p.cmd('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
  await p.wait(1500);
};
/** The lines about play styles and relations, as the player sees them. */
const felt = () => p.eval(`[...document.querySelectorAll('.border-gold.row-in')].map((e) => e.innerText)`);
const phone = Number(width) < 1024;

await p.wait(5000);
if (phone) { await press('talk'); await p.wait(500); }
await say('Mara, you are a pathetic loser');
console.log('insulted Mara:', await felt());
await p.wait(1200);
await say('Mara, you coward');
console.log('and again in the same hand:', await felt());
await say('Silas, nice coat. I respect that');
console.log('flattered Silas:', await felt());
await p.shot(`shots/talk-${tag}-chat.png`);
if (phone) { await press('talk|close|hide'); await p.wait(500); }
await p.shot(`shots/talk-${tag}-table.png`);
for (const [name, title] of [['mara', 'Mara'], ['you', 'Alex']]) {
  await p.eval(`(() => { const e = [...document.querySelectorAll('.seat-pill')].find((x) => x.innerText.includes(${JSON.stringify(title)})); e.closest('button').click() })()`);
  await p.wait(400);
  await p.shot(`shots/talk-${tag}-${name}.png`);
  await press('^close$');
  await p.wait(200);
}
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
