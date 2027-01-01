// Insults Mara in every hand of a local game (POKER_LOCAL=1, delay 20) and calls everything, until the table says what her
// mood threw in (lib/game/tell.ts). With `crush` it frightens Mara instead and bets after the flop, until Mara leaves chips behind.
//   node scripts/tell-local.mjs http://localhost:3214 [width height] [seconds] [crush]
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '800', seconds = '60', manner = ''] = process.argv.slice(2);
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

const say = async (text) => {
  const ready = await p.eval(`(() => { const e = [...document.querySelectorAll('textarea, input')].find((x) => x.offsetParent && /Say something/.test(x.placeholder)); if (!e || e.disabled) return false; e.setAttribute('data-say', '1'); return true })()`);
  if (!ready) return false;
  await p.click('[data-say]');
  await p.type(text);
  await p.wait(100);
  for (const type of ['keyDown', 'keyUp']) await p.cmd('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
  return true;
};
let hands = 0, insulted = -1, raised = -1;
const told = new Set();
for (const end = Date.now() + Number(seconds) * 1000; Date.now() < end; await p.wait(80)) {
  const text = await p.eval('document.body.innerText');
  for (const line of text.match(/\w+ was (?:(?:bold|reckless):|\w+ and left) [^\n]*/g) ?? []) {
    if (told.has(line)) continue;
    told.add(line);
    console.log(`hand ${hands + 1}: ${line}`);
    await p.shot(`shots/tell-local-${width}-${told.size}.png`);
  }
  if (/takes? it all|You are out in/.test(text)) { await p.wait(1500); break; }
  if (await press('^deal next hand$')) { hands++; await p.wait(250); continue; }
  if (await p.eval(`!!${button('^fold')}`)) {
    if (insulted !== hands && await say(manner === 'crush' ? 'Mara, I will crush you' : 'Mara, you coward')) { insulted = hands; await p.wait(500); }
    // One small raise, so that the pot is worth a word, then everything after the flop, as in show-local: the stand-ins call a bet of the pot nearly always.
    if (manner === 'crush' && (await press('^bet…'))) {
      await p.wait(100);
      await press('^all in$');
      await p.wait(100);
      await p.eval(`[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && /^(all in|bet [\\d,]+)$/i.test(b.innerText.trim())).at(-1)?.click()`);
    } else if (manner === 'crush' && raised !== hands && (await press('^raise…'))) {
      raised = hands;
      await p.wait(100);
      await press('^min$');
      await p.wait(100);
      await p.eval(`[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && /^raise (to )?[\\d,]+$/i.test(b.innerText.trim())).at(-1)?.click()`);
    } else await press('^(check|call)');
    await p.wait(200);
  }
}
await p.shot(`shots/tell-local-${width}-end.png`);
console.log({ hands: hands + 1, told: told.size });
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
