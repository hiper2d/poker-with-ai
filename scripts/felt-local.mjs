// Does the felt fit? Opens /dev/table on several computer screens and reports what lies on something else.
//   node scripts/felt-local.mjs http://localhost:3214
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214'] = process.argv.slice(2);
let turn = Promise.resolve(); // tabs captured at once come out tiled

async function look(w, h) {
  const p = await open(`${base}/dev/table`, w, h);
  try {
    for (const show of ['', 'result', 'out', 'won']) {
      await p.goto(`${base}/dev/table${show && `?show=${show}`}`);
      await p.wait(700);
      const found = await p.eval(`(() => {
        const box = (e) => e?.getBoundingClientRect();
        const felt = box(document.querySelector('.table-felt'));
        const banner = box(document.querySelector('.event-banner'));
        const seats = [...document.querySelectorAll('.table-felt .seat-pill')].map(box);
        const end = [...document.querySelectorAll('.r-md')].map((e) => e.innerText?.includes('New table') ? box(e) : null).find(Boolean);
        return JSON.stringify({
          felt: [felt.width, felt.height].map(Math.round).join('x'),
          underBanner: Math.round(Math.min(...seats.map((s) => s.top)) - banner.bottom),
          aboveEnd: end ? Math.round(end.top - Math.max(...seats.map((s) => s.bottom))) : undefined,
          aboveBottom: Math.round(innerHeight - Math.max(...seats.map((s) => s.bottom))),
        });
      })()`);
      turn = turn.then(() => p.shot(`shots/felt-${h}-${show || 'play'}.png`));
      await turn;
      console.log(`${w}x${h}`, show || 'play', found);
    }
  } finally {
    await p.close();
  }
}
await Promise.all([look(1440, 900), look(1280, 720), look(1366, 650)]);
