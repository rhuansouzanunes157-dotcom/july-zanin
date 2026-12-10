import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const s of [512, 192]) {
  const p = await b.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: s / 512 });
  await p.goto('file:///tmp/icon.html');
  await p.screenshot({ path: `/home/user/jz/site/assets/img/icon-${s}.png`, clip: { x: 0, y: 0, width: 512, height: 512 } });
}
await b.close();
