// Two people at one local table (POKER_LOCAL=1): the host opens it and invites, Rita takes a character's seat.
//   node scripts/join-local.mjs http://localhost:3214 [width height] [away|gone|short|end]
//   away: Rita never acts, for 75 seconds.  gone: the host deals and leaves, and Rita's page takes over after 30 seconds
//   end: both go all in until the night is over, then both ends are photographed
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', width = '1280', height = '900', manner = ''] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });
const p = await open(`${base}/games/new`, Number(width), Number(height));
const button = (text) => `[...document.querySelectorAll('button')].find((b) => !b.disabled && b.offsetParent && new RegExp(${JSON.stringify(text)}, 'i').test((b.innerText.trim() || b.title || b.ariaLabel || '')))`;
const press = (text) => p.eval(`(() => { const b = ${button(text)}; b?.click(); return !!b })()`);
const until = async (js, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(100)) if (await p.eval(js)) return true;
  await p.shot('shots/join-stuck.png');
  throw new Error(`waited in vain for ${js}`);
};
const fill = async (sel, text) => { await p.click(sel); await p.eval("document.activeElement.select?.()"); await p.type(text); };
const be = (name) => p.eval(`document.cookie = 'local-player=${name}; path=/${name ? '' : '; max-age=0'}'`);
const table = () => p.eval('document.body.innerText');

try {
  await be('');
  await p.goto(`${base}/games/new`);
  await until(`!!${button('^\\d+$')}`);
  await p.wait(800); // hydration
  await fill('input[placeholder^="Dune"]', 'A riverboat casino, 1890');
  await fill('input[placeholder^="Paul"]', 'Alex');
  await press('^3$');
  await press('Deal the characters');
  await until(`!!${button('open the table|take your seat|start|sit down')}`);
  await press('open the table|take your seat|start|sit down');
  await until(`location.pathname.startsWith('/games/') && !location.pathname.endsWith('/new')`);
  const path = await p.eval('location.pathname');
  await p.wait(1500);
  if (Number(width) < 1024) { await press('menu'); await p.wait(300); }
  await press('^invite');
  await until(`!!document.querySelector('[aria-label="Invite link"]')?.value`);
  await p.shot(`shots/join-${width}-invite.png`);
  const link = await p.eval(`document.querySelector('[aria-label="Invite link"]').value`);
  await press('^close$');

  await be('Rita');
  await p.goto(link.replace(/key=.*/, 'key=wrong'));
  console.log('wrong key:', (await table()).match(/This invite[^\n]*/)?.[0]);
  await p.goto(link);
  await p.wait(800);
  await fill('#join-name', 'Rita');
  await p.shot(`shots/join-${width}-page.png`);
  await press('^sit down for');
  await until(`!!document.querySelector('[role=alert]')?.innerText || !location.pathname.endsWith('/join')`);
  console.log('during a hand:', await p.eval(`document.querySelector('form [role=alert]')?.innerText ?? 'sat down'`));

  await be('');
  await p.goto(base + path);
  for (const end = Date.now() + 30_000; Date.now() < end && !(await p.eval(`!!${button('^(deal|watch the) next hand$')}`)); await p.wait(150)) await press('^fold');

  await be('Rita');
  await p.goto(link);
  await p.wait(800);
  await fill('#join-name', 'Rita');
  await press('^sit down for');
  await until(`!location.pathname.endsWith('/join')`);
  await p.wait(1500);
  await p.shot(`shots/join-${width}-seated.png`);
  await p.goto(base + path); // the join page itself knew the key
  await p.wait(500);
  const html = await p.eval('document.documentElement.outerHTML');
  console.log({ guestSeesHostEmail: /player@local/.test(html), guestSeesInvite: html.includes(new URL(link).searchParams.get('key')), sitsDownLine: /Rita sits down/.test(html) });
  await p.goto(`${base}/games`);
  console.log('in her list:', await p.eval(`!!document.querySelector('a[href="${path}"]')`));

  // Now both pages stay open, and nobody reloads. The other host name has its own cookies.
  await be('');
  await p.goto(base + path);
  const hers = base.replace('localhost', '127.0.0.1');
  const rita = await open(`${hers}/rules`, Number(width), Number(height));
  await rita.eval(`document.cookie = 'local-player=Rita; path=/'`);
  await rita.goto(hers + path);
  const pressIn = (page, text) => page.eval(`(() => { const b = ${button(text)}; b?.click(); return !!b })()`);
  if (manner === 'gone') {
    await press('^deal next hand$');
    // Out of the hand first, or the table waits a minute for the host's move.
    for (const end = Date.now() + 12_000; Date.now() < end && !(await press('^fold')); await p.wait(100)) await pressIn(rita, '^(check|call)');
    await p.wait(300);
    await p.goto(`${base}/rules`);
    const left = Date.now();
    const seen = { hands: 0 };
    for (; Date.now() < left + 80_000 && seen.hands < 2; await p.wait(200)) {
      await pressIn(rita, '^(check|call|fold)');
      if (!seen.took && (await rita.eval(`/keeps the game going/.test(document.body.innerText)`))) { seen.took = `${Math.round((Date.now() - left) / 1000)} s`; await rita.shot(`shots/join-${width}-took-over.png`); }
      if (seen.took && (await pressIn(rita, '^deal next hand$'))) seen.hands++;
    }
    console.log('the host left:', seen);
    await p.goto(base + path);
  }
  if (manner === 'end') {
    const over = (page) => page.eval(`/takes? it all/.test(document.body.innerText)`);
    const allIn = async (page) => {
      if (!(await page.eval(`!!${button('^fold$')}`))) return;
      if (!(await pressIn(page, '^(raise|bet)'))) return pressIn(page, '^(check|call)');
      await page.wait(100);
      await pressIn(page, '^all in$');
      await page.wait(100);
      // Two buttons are called that now: the size, and behind it the move itself.
      await page.eval(`[...document.querySelectorAll('button')].filter((b) => !b.disabled && b.offsetParent && /^(all in|(raise|bet) [\\d,]+)$/i.test(b.innerText.trim())).at(-1)?.click()`);
    };
    const end = Date.now() + 35_000;
    const seen = {};
    while (Date.now() < end && !((await over(p)) && (await over(rita)))) {
      await Promise.all([p, rita].map(allIn));
      for (const [who, page] of [['host', p], ['guest', rita]]) {
        if (!seen[who] && (await page.eval(`/You are out in/.test(document.body.innerText)`))) { seen[who] = 'went out'; await page.shot(`shots/join-${width}-${who}-out.png`); }
      }
      if (await press('^skip to the end$')) seen.skipped = true;
      await press('^(deal next hand|watch)$');
      await p.wait(50);
    }
    await p.wait(2000);
    for (const [who, page] of [['host', p], ['guest', rita]]) {
      await page.shot(`shots/join-${width}-${who}-end.png`);
      console.log(who, await over(page), await page.eval(`document.body.innerText.match(/(They call you[^\\n]*|So far:[^\\n]*)/g)?.join(' ')`));
    }
    console.log(seen);
  }
  const turns = { host: 0, rita: 0, hands: 0 };
  for (const end = Date.now() + ({ away: 75_000, gone: 6_000, short: 2_000, end: 0 }[manner] ?? 15_000); Date.now() < end; await p.wait(250)) {
    if (await press('^(check|call)')) turns.host++;
    if (await press('^deal next hand$')) turns.hands++;
    if (manner === 'away') {
      if (!turns.shot && (await p.eval(`/\\d+ seconds/i.test(document.body.innerText)`))) { turns.shot = true; await p.shot(`shots/join-${width}-clock.png`); }
      continue;
    }
    if (await pressIn(rita, '^(check|call)')) { if (!turns.rita++) await rita.shot(`shots/join-${width}-guest-turn.png`); }
  }
  console.log(turns, 'passed over:', (await table()).match(/Rita is away[^.]*\./g));
  await rita.shot(`shots/join-${width}-guest.png`);
  await p.shot(`shots/join-${width}-host.png`);
  // Who pays: the dialog behind the table's name (the hand's chip on a phone).
  for (const [who, page] of [['host', p], ['guest', rita]]) {
    await page.eval(`[...document.querySelectorAll('button')].find((b) => b.offsetParent && (b.title === 'Game cost & Pit Boss model' || /#\\d+\\s*$/.test(b.innerText)))?.click()`);
    await page.wait(400);
    console.log(`${who}'s bill:`, await page.eval(`document.body.innerText.match(/(game cost|your share) so far[\\s\\S]{0,160}/i)?.[0].replace(/\\s+/g, ' ')`));
    await page.shot(`shots/join-${width}-${who}-bill.png`);
  }
  await rita.close();
} finally {
  await be('');
  await p.close();
}
