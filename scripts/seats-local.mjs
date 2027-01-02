// What overlaps on a phone's felt? Opens /dev/table in many sizes, takes pictures and names the seats that lie on something.
//   node scripts/seats-local.mjs http://localhost:3214 [name] [WIDTHxHEIGHT:show&theme=...,...]
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', name = 'seats', sizes = '390x844:,390x844:result,360x640:,390x844:four,844x390:,390x844:won'] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });

/** Runs in the page. */
const measure = () => {
  const visible = (selector) => [...document.querySelectorAll(selector)].filter((e) => e.offsetParent);
  const box = (e) => e.getBoundingClientRect();
  const touch = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const seats = visible('.table-felt .seat-pill').map((e) => ({ name: e.querySelector('.seat-title span').innerText, box: box(e) }));
  const cards = visible('.table-felt .card-face-red, .table-felt [class*=card-suit]').map(box);
  const bets = visible('.table-felt .chip-pop').map((e) => ({ text: e.innerText, box: box(e) }));
  const wrong = [];
  seats.forEach((a, i) => {
    if (a.box.left < 0 || a.box.right > innerWidth) wrong.push(`${a.name} off the screen`);
    for (const b of seats.slice(i + 1)) if (touch(a.box, b.box)) wrong.push(`${a.name} on ${b.name}`);
    for (const b of bets) if (touch(a.box, b.box)) wrong.push(`${a.name} on the bet ${b.text}`);
    if (cards.some((c) => touch(a.box, c))) wrong.push(`${a.name} on a card`);
  });
  const felt = box(visible('.table-felt')[0]);
  return { felt: `${Math.round(felt.width)}x${Math.round(felt.height)}`, wrong };
};

const jobs = sizes.split(',');
// Three pages at once, but one picture at a time: together they come out tiled.
let camera = Promise.resolve();
await Promise.all([0, 1, 2].map(async (lane) => {
  for (const job of jobs.filter((_, i) => i % 3 === lane)) {
    const [size, show] = job.split(':');
    const [width, height] = size.split('x').map(Number);
    const p = await open(`${base}/dev/table?show=${show || 'turn'}`, width, height);
    await p.wait(2600); // cards and faces have arrived
    const { felt, wrong } = await p.eval(`(${measure})()`);
    console.log(`${job} felt ${felt}: ${wrong.join(', ') || 'nothing overlaps'}`);
    await (camera = camera.then(() => p.shot(`shots/${name}-${size}-${(show || 'turn').replace(/\W+/g, '-')}.png`)));
    await p.close();
  }
}));
