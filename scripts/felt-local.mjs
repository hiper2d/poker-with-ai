// Does the felt fit? Opens /dev/table on three computer screens and reports the distance of the seats to what is around them,
// in pixels: below zero is an overlap. Pictures go to shots/felt-*. One tab on purpose: several are slower and come out tiled.
//   node scripts/felt-local.mjs http://localhost:3214 [theme] [play|result|out|won]    (one view takes a quarter of the time)
import { pathToFileURL } from 'node:url';

const { open } = await import(pathToFileURL(`${process.cwd()}/browser.mjs`));
const [base = 'http://localhost:3214', theme = 'parlor', only] = process.argv.slice(2);
const p = await open(`${base}/dev/table`, 1440, 900);
let bad = 0;
try {
  for (const show of only ? [only] : ['play', 'result', 'out', 'won']) {
    await p.goto(`${base}/dev/table?theme=${theme}&show=${show}`);
    await p.wait(500);
    // The page follows the window, so one load does for all sizes.
    for (const [w, h] of [[1440, 900], [1280, 720], [1366, 650]]) {
      await p.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await p.wait(250);
      const found = await p.eval(`(() => {
        const box = (e) => e.getBoundingClientRect();
        const felt = box(document.querySelector('.table-felt'));
        const seats = [...document.querySelectorAll('.table-felt .seat-pill')].map(box);
        const low = Math.max(...seats.map((s) => s.bottom));
        const end = [...document.querySelectorAll('.r-md')].find((e) => e.innerText.includes('New table'));
        return {
          felt: [felt.width, felt.height].map(Math.round).join('x'),
          underBanner: Math.round(Math.min(...seats.map((s) => s.top)) - box(document.querySelector('.event-banner')).bottom),
          ...(end ? { aboveEnd: Math.round(box(end).top - low) } : {}),
          aboveBottom: Math.round(innerHeight - low),
        };
      })()`);
      if (Math.min(found.underBanner, found.aboveEnd ?? 0, found.aboveBottom) < 0) bad++;
      await p.shot(`shots/felt-${h}-${show}.png`);
      console.log(`${w}x${h}`, show, found);
    }
  }
} finally {
  await p.close();
}
if (bad) { console.error(`${bad} overlap`); process.exit(1); }
