import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const out = 'frames';
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.goto('file://' + path.resolve('darkframe/index.html'));
await page.waitForFunction(() => typeof window.draw === 'function');
for (let i = 0; i < 480; i++) {
  const t = i / 60;
  await page.evaluate((time) => window.draw(time), t);
  await page.locator('#c').screenshot({ path: path.join(out, `frame-${String(i).padStart(4, '0')}.png`) });
}
await browser.close();
