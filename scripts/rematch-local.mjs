// Insults somebody, plays the local game to its end, all in, then presses "Play them again" and says what the second night starts with.
//   node scripts/rematch-local.mjs http://localhost:3214 [seats] [width height] [watch]    (watch: not skipping the rest after going out)
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', seats = '2', width = '1280', height = '900', watch] = process.argv.slice(2);
const p = await open(`${base}/games/new`, Number(width), Number(height));
const shot = (name) => p.shot(`shots/rematch-${width}-${name}.png`);
const buttonAt = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test(b.innerText.trim()))`;
const press = (text) => p.eval(`(() => { const b = ${buttonAt(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(80)) if (await p.eval(js)) return true;
  return false;
};
const fail = async (why) => {
  await shot('stuck');
  const text = (await p.eval('document.body.innerText')).slice(-400);
  await p.close(); // an open tab would keep asking for its table
  throw new Error(`${why}: ${text}`);
};
const fill = async (placeholder, text) => { await p.click(`input[placeholder^="${placeholder}"]`); await p.eval("document.activeElement.select?.()"); await p.type(text); };

await until(`!!${buttonAt('^\\d+$')}`);
await p.wait(800); // hydration
await press('Deal the characters');
await p.wait(700);
await shot('no-theme');
await fill('Dune', 'A riverboat casino, 1890');
await fill('Paul', 'Alex');
await press(`^${seats}$`);
await press('Deal the characters');
if (!(await until(`!!${buttonAt('open the table|take your seat')}`))) await fail('no table to open');
await press('open the table|take your seat');
await until(`location.pathname.startsWith('/games/') && !location.pathname.endsWith('/new')`);

// The end of the night quotes it.
const phone = Number(width) < 1024;
if (phone) await press('talk');
if (await until(`(() => { const e = [...document.querySelectorAll('textarea, input')].find((x) => x.offsetParent && /Say something/.test(x.placeholder)); if (!e || e.disabled) return false; e.setAttribute('data-say', '1'); return true })()`, 8000)) {
  await p.click('[data-say]');
  await p.type('Mara, you play like a pathetic coward');
  await p.wait(150);
  for (const type of ['keyDown', 'keyUp']) await p.cmd('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
  await p.wait(1000);
} else console.log('nothing could be said');
if (phone) await press('talk|close|hide');

const end = Date.now() + 50_000;
while (!(await p.eval(`!!${buttonAt('^play them again$')}`))) {
  if (Date.now() > end) await fail('the night did not end in a minute');
  if (await p.eval(`!!${buttonAt('^skip to the end$')}`)) {
    await shot('out');
    await press(watch ? '^watch$' : '^skip to the end$');
    if (!watch) { await p.wait(900); await shot('skipping'); }
  }
  else if (!(await press('^deal next hand$')) && (await p.eval(`!!${buttonAt('^fold$')}`))) {
    if (await press('^(raise|bet)')) {
      await p.wait(100);
      await press('^all in$');
      await p.wait(100);
      // Two buttons are called that now: the size, and behind it the move itself.
      await p.eval(`[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && /^(all in|(raise|bet) [\\d,]+)$/i.test(b.innerText.trim())).at(-1)?.click()`);
    } else await press('^(check|call)');
  }
  await p.wait(120);
}
await p.wait(2500); // the last words are said, and the felt takes its new size
await shot('over');
const first = await p.eval('location.pathname');
await press('^play them again$');
if (!(await until(`location.pathname.startsWith('/games/') && location.pathname !== ${JSON.stringify(first)}`))) await fail('no second table');
await p.wait(1200);
await shot('second');
await press('^dares \\d');
await p.wait(300);
console.log(await p.eval(`document.querySelector('[role=dialog]')?.innerText`)); // whoever sent you home is in it
await press('^close$');
console.log({ first, second: await p.eval('location.pathname') });
console.log((await p.eval('document.body.innerText')).slice(0, 400));
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
