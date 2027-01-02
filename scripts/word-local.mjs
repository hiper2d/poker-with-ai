// Says "I have aces" in every hand and calls, until the cards prove it a lie or the truth. Prints what the table said. A minute at most.
//   node scripts/word-local.mjs http://localhost:3214 [width height seconds]
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '800', seconds = '35'] = process.argv.slice(2);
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

const proof = `(document.body.innerText.match(/You (said|claimed)[^\\n]*/) ?? [])[0]`;
let said = false;
let hand = 1;
let heard = false;
const seen = [];
for (const end = Date.now() + Number(seconds) * 1000; Date.now() < end && seen.length < 2; await p.wait(80)) {
  if (await p.eval(`!!${buttonAt('^(play them again|skip to the end)$')}`)) break;
  if (await p.eval(`!!${buttonAt('^deal next hand$')}`)) {
    const text = await p.eval(proof);
    if (text && said) {
      seen.push(text);
      await p.wait(500);
      await p.shot(`shots/word-${width}-${seen.length}.png`);
    }
    await press('^deal next hand$');
    said = false;
    hand++;
    await p.wait(200);
    continue;
  }
  if (!(await p.eval(`!!${buttonAt('^fold$')}`))) continue;
  if (!said) {
    said = true;
    await say('I have aces');
    const ok = await until(`/heard you claim a strong hand/.test(document.body.innerText)`, 4000);
    if (ok && !heard) { heard = true; await p.shot(`shots/word-${width}-heard.png`); }
    if (phone) { await press('^(talk|close|hide)'); await p.wait(250); }
    if (hand === 1) await p.shot(`shots/word-${width}-claimed.png`);
  }
  await press('^(check|call)');
}
await p.eval(`(() => { const e = [...document.querySelectorAll('.seat-pill')].find((x) => x.innerText.includes('Alex')); (e?.closest('button') ?? e)?.click() })()`);
await p.wait(400);
await p.shot(`shots/word-${width}-you.png`);
console.log({ hand, heard, seen, yours: await p.eval(`(document.body.innerText.match(/Your word:[^\\n]*\\n[^\\n]*/) ?? [])[0]`) });
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
