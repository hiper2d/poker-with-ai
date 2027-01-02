// Checks and calls until the table says what a friendship or an enmity did ("Mara likes you and only checked with ..."). Insults everybody first with `enemy`.
// Once in about 30 hands, so run several side by side.   node scripts/bond-local.mjs http://localhost:3214 [width height seconds enemy]
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '800', seconds = '60', mode = ''] = process.argv.slice(2);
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
await press('^3$');
await press('Deal the characters');
await until(`!!${buttonAt('open the table|take your seat')}`);
await press('open the table|take your seat');
await until(`location.pathname.startsWith('/games/') && !!${buttonAt('^(fold|deal next hand)$')}`, 30_000);

const line = `(document.body.innerText.match(/\\S+ (is a close friend of yours|likes|dislikes|hates)[^\\n]*(only (checked|called) with|and paid)[^\\n]*/) ?? [])[0]`;
let hand = 1;
let said = false;
let seen;
for (const end = Date.now() + Number(seconds) * 1000; Date.now() < end && !seen; await p.wait(60)) {
  if (await p.eval(`!!${buttonAt('^(play them again|skip to the end)$')}`)) break;
  if (await p.eval(`!!${buttonAt('^deal next hand$')}`)) {
    seen = await p.eval(line);
    if (seen) break;
    await press('^deal next hand$');
    hand++;
    await p.wait(150);
    continue;
  }
  if (!(await p.eval(`!!${buttonAt('^fold$')}`))) continue;
  if (mode === 'enemy' && !said) { said = true; await say('You are all idiots'); if (phone) await press('^(talk|close|hide)'); }
  await press('^(check|call)');
}
await p.wait(500);
if (seen) await p.shot(`shots/bond-${width}-${mode || 'friend'}.png`);
console.log({ hand, seen });
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
