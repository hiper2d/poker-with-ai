// Do words and a deleted table reach the other page by themselves? Run join-local.mjs first: this uses (and deletes) its table.
//   node scripts/live-local.mjs http://localhost:3214
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214'] = process.argv.slice(2);
const hers = base.replace('localhost', '127.0.0.1');
const press = (page, text, which = -1) => page.eval(`(() => { const b = [...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test(b.ariaLabel || b.innerText.trim() || b.title)).at(${which}); b?.click(); return !!b })()`);
const until = async (page, text, ms = 12_000) => {
  for (const start = Date.now(); Date.now() < start + ms; await page.wait(50)) if (await page.eval(`document.body.innerText.includes(${JSON.stringify(text)})`)) return `${Date.now() - start} ms`;
  return 'never';
};

const host = await open(`${base}/rules`, 1280, 900);
await host.eval(`document.cookie = 'local-player=; path=/; max-age=0'`);
await host.goto(`${base}/games`);
await host.wait(600);
const path = await host.eval(`document.querySelector('a[href^="/games/a-riverboat"]')?.getAttribute('href')`);
if (!path) throw new Error('no table: run join-local.mjs first');
const rita = await open(`${hers}/rules`, 390, 844);
await rita.eval(`document.cookie = 'local-player=Rita; path=/'`);
await rita.goto(hers + path);
await host.goto(base + path);
await rita.wait(1200);
await press(rita, 'talk|chat');
await rita.wait(400);
await rita.eval(`[...document.querySelectorAll('input,textarea')].find((e) => e.offsetParent)?.focus()`);
await rita.type('Hello from the river, Silas you coward');
let sent = false;
for (let i = 0; i < 40 && !(sent = await press(rita, '^send$')); i++) await rita.wait(100); // off while the characters talk
console.log('pressed send:', sent);
console.log('the host reads her words after', await until(host, 'Hello from the river'));
await rita.wait(2500);
await rita.shot('shots/live-guest.png');
await host.shot('shots/live-host.png');
const list = await open(`${base}/games`, 1280, 900);
await list.wait(600);
await press(list, '^delete the A riverboat', 0); // the newest, as above
await list.wait(300);
await press(list, '^delete( table| it|$)');
console.log('the guest hears that the table is deleted after', await until(rita, 'This table is closed'));
await rita.shot('shots/live-gone.png');
for (const page of [list, rita, host]) await page.close();
