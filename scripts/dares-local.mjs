// Opens a table, looks at its dares, then goes all in until one of them is done or the night is over. Two seats: whoever wins the night has
// sent the rival home, so every second run shows a dare that is done. It also prints the dares that come within reach. `calls` as the last word: no all-ins, `near`: stop at the first dare within reach.
//   node scripts/dares-local.mjs http://localhost:3214 [width height] [calls | near]
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '900', manner = ''] = process.argv.slice(2);
const p = await open(`${base}/games/new`, Number(width), Number(height));
const shot = (name) => p.shot(`shots/dares-${width}-${name}.png`);
const buttonAt = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test(b.innerText.trim()))`;
const press = (text) => p.eval(`(() => { const b = ${buttonAt(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(80)) if (await p.eval(js)) return true;
  await shot('stuck');
  await p.close();
  throw new Error(`waited for ${js}`);
};
await until(`!!${buttonAt('^\\d+$')}`);
await p.wait(800); // hydration
for (const [placeholder, text] of [['Dune', 'A night train'], ['Paul', 'Alex']]) {
  await p.click(`input[placeholder^="${placeholder}"]`);
  await p.eval('document.activeElement.select()'); // the form remembers the last table
  await p.type(text);
}
await press('^2$');
await press('Deal the characters');
await until(`!!${buttonAt('open the table|take your seat')}`);
await press('open the table|take your seat');
await until(`location.pathname.startsWith('/games/') && !!${buttonAt('^dares \\d')}`);
await p.wait(800);
await shot('start');
await press('^dares \\d');
await p.wait(300);
await shot('list');
console.log(await p.eval(`document.querySelector('[role=dialog]')?.innerText`));
await press('^close$');

const done = `document.querySelector('[role=status]')?.innerText`;
const near = new Set();
for (const end = Date.now() + 20_000; Date.now() < end; await p.wait(60)) {
  const news = await p.eval(done);
  if (news && /within reach/i.test(news) && !near.has(news)) {
    near.add(news);
    await p.wait(400);
    await shot(`near-${near.size}`);
    console.log(news.replace(/\n/g, ' '));
    if (manner === 'near') break;
  }
  if (news && /dare done/i.test(news)) {
    await p.wait(400);
    await shot('done');
    console.log(news.replace(/\n/g, ' '));
    break;
  }
  if (await p.eval(`!!${buttonAt('^play them again$')} && !/dare done/i.test(${done} ?? '')`)) {
    await shot('over');
    console.log('the night is over:', await p.eval(`document.body.innerText.match(/.* takes? it all/)?.[0]`), await p.eval(`${buttonAt('^dares \\d')}?.innerText ?? document.body.innerText.match(/\\d of 3 dares/i)?.[0] ?? 'no dares on the screen'`));
    break;
  }
  if (await press('^deal next hand$')) continue;
  if (!(await p.eval(`!!${buttonAt('^fold$')}`))) continue;
  if (manner !== 'calls' && (await press('^(raise|bet)'))) {
    await p.wait(100);
    await press('^all in$');
    await p.wait(100);
    await p.eval(`[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && /^(all in|(raise|bet) [\\d,]+)$/i.test(b.innerText.trim())).at(-1)?.click()`);
  } else await press('^(check|call)');
}
console.log(p.logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
await p.close();
