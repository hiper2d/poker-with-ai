// A table for two until "Double or nothing" can be offered (hand 10), then offers it. With `provoke` it insults the rival until they say yes.
// Photographs the dialog, the run of the board and the end. Use delay 20.   node scripts/duel-local.mjs http://localhost:3214 [width height seconds provoke]
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '800', seconds = '55', mode = ''] = process.argv.slice(2);
const p = await open(`${base}/games/new`, Number(width), Number(height));
const phone = Number(width) < 1024;
const buttonAt = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test(b.innerText.trim() || b.title || b.ariaLabel || ''))`;
const press = (text) => p.eval(`(() => { const b = ${buttonAt(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(60)) if (await p.eval(js)) return true;
  return false;
};
const say = async (text) => {
  if (phone) { await press('talk'); await p.wait(250); }
  await until(`(() => { const e = [...document.querySelectorAll('textarea, input')].find((x) => x.offsetParent && /Say something/.test(x.placeholder)); if (!e || e.disabled) return false; e.setAttribute('data-say', '1'); return true })()`, 5000);
  await p.click('[data-say]');
  await p.type(text);
  for (const type of ['keyDown', 'keyUp']) await p.cmd('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
};
await until(`!!${buttonAt('^\\d+$')}`);
await p.wait(800); // hydration
for (const [placeholder, text] of [['Dune', 'A night train'], ['Paul', 'Alex']]) {
  await p.click(`input[placeholder^="${placeholder}"]`);
  await p.eval('document.activeElement.select()');
  await p.type(text);
}
await press('^2$');
await press('Deal the characters');
await until(`!!${buttonAt('open the table|take your seat')}`);
await press('open the table|take your seat');
await until(`location.pathname.startsWith('/games/') && !!${buttonAt('^(fold|deal next hand)$')}`, 30_000);

const shot = (what) => p.shot(`shots/duel-${width}-${what}.png`);
const dialog = `document.querySelector('[role=dialog][aria-label="Double or nothing"]')?.innerText`;
const seen = [];
let offered = 0;
let refused = 0;
for (const end = Date.now() + Number(seconds) * 1000; Date.now() < end; await p.wait(60)) {
  if (await p.eval(`!!${buttonAt('^(play them again|skip to the end)$')}`)) break;
  if (await p.eval(`!!${buttonAt('^double or nothing$')}`)) {
    await press('^double or nothing$');
    await p.wait(200);
    const text = await p.eval(dialog);
    const answer = text?.match(/[^\n]*(says (yes|no)|has just done)[^\n]*/)?.[0];
    if (answer !== seen.at(-1)) seen.push(answer);
    // Without words the answer seldom changes: five refusals are enough to have seen it.
    if (mode !== 'provoke' && /says no/.test(answer) && ++refused === 5) break;
    if (!offered++) await shot('offer');
    if (await press('^put in [\\d,]+$')) {
      await p.wait(1200);
      await shot('board');
      await until(`!!${buttonAt('^(play them again|deal next hand)$')}`, 20_000);
      await p.wait(600);
      await shot('after');
      seen.push(await p.eval(`document.body.innerText.match(/[^\\n]*(offers double or nothing|wins? [\\d,]+)[^\\n]*/g)?.slice(-3).join(' | ')`));
      continue;
    }
    await press('^close$');
    if (mode === 'provoke') { await say('You are an idiot and a coward'); if (phone) await press('^(talk|close|hide)'); await p.wait(400); }
  }
  if (await press('^deal next hand$')) { await p.wait(200); continue; }
  await press('^(check|fold|fold anyway.)$');
}
console.log(seen.join('\n---\n'));
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
