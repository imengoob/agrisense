/**
 * Records the demonstration video: drives the real application in a real browser and films the screen.
 * Runs in .github/workflows/demo-video.yml (needs an X display, ffmpeg and the Compose stack).
 * Nothing is mocked. Only waiting time is cut, and the captions say so.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const APP = 'http://localhost:8080';
const { LIVE_URL, RUN_URL, REPO_URL, DEMO_PASSWORD = 'dev-only-Demo-2027', OUT = 'demo-out' } = process.env;
const SIZE = '1920x1080';
const SCALE = 1.5; // The page is laid out at 1280 × 720 and filmed at 1920 × 1080.
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  headless: false,
  ignoreDefaultArgs: ['--enable-automation'],
  args: ['--window-position=0,0', '--window-size=1280,860', `--force-device-scale-factor=${SCALE}`],
});
const page = await (await browser.newContext({ viewport: null, locale: 'en-GB' })).newPage();
page.setDefaultTimeout(30_000);
const pause = (seconds) => page.waitForTimeout(seconds * 1000);

// Gives the page exactly 1280 × 720, and films below the toolbar of the browser.
const cdp = await page.context().newCDPSession(page);
const { windowId } = await cdp.send('Browser.getWindowForTarget');
const toolbar = await page.evaluate(() => window.outerHeight - window.innerHeight);
await cdp.send('Browser.setWindowBounds', {
  windowId,
  bounds: { left: 0, top: 0, width: 1280, height: 720 + toolbar },
});
await pause(1);
const view = await page.evaluate(() => [
  window.innerWidth,
  window.innerHeight,
  window.screenX,
  window.screenY,
]);
console.log('page size and position', view, 'toolbar', toolbar);
// The scale can round the height up by one pixel.
if (!/^1280,72[01],0,0$/.test(view.join())) throw new Error('The window does not have the expected size');
const CAMERA = `${process.env.DISPLAY}+0,${Math.round(toolbar * SCALE)}`;

// --- Filming ---------------------------------------------------------------------------------------------
const clips = [];
async function scene(name, action) {
  await page.evaluate(() => document.getElementById('demo-caption')?.remove());
  const file = `${OUT}/${String(clips.length).padStart(2, '0')}-${name}.mkv`;
  const camera = spawn(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'x11grab',
      '-draw_mouse',
      '0',
      '-framerate',
      '25',
      '-video_size',
      SIZE,
    ].concat(['-i', CAMERA, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', file]),
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const started = Date.now();
  const clip = { file, skip: 0.4 };
  await pause(0.5);
  /** Drops everything filmed until `lead` seconds ago: used after a wait. */
  await action((lead) => (clip.skip = Math.max(clip.skip, (Date.now() - started) / 1000 - lead)));
  camera.stdin.write('q');
  await new Promise((resolve) => camera.on('close', resolve));
  clips.push(clip);
  console.log(`filmed ${name}`);
}

/** Shows a caption long enough to be read. */
async function say(text) {
  await page.evaluate((value) => {
    let bar = document.getElementById('demo-caption');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'demo-caption';
      bar.style.cssText =
        'position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:2147483647;max-width:980px;' +
        'width:max-content;padding:13px 24px;background:#052E16;color:#fff;border:2px solid #22C55E;border-radius:8px;' +
        'font:600 19px/1.4 "Manrope Variable",Inter,sans-serif;text-align:center;pointer-events:none;box-shadow:0 6px 24px #0006';
      document.body.append(bar);
    }
    bar.textContent = value;
  }, text);
  await pause(Math.max(4.5, text.split(' ').length * 0.48));
}

/** Circles an element, so that the viewer sees what is about to be used. */
async function show(target) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  await page.evaluate((b) => {
    const ring = document.createElement('div');
    ring.style.cssText =
      `position:fixed;left:${b.x - 6}px;top:${b.y - 6}px;width:${b.width + 12}px;height:${b.height + 12}px;` +
      'z-index:2147483646;border:4px solid #F59E0B;border-radius:10px;pointer-events:none';
    document.body.append(ring);
    setTimeout(() => ring.remove(), 900);
  }, box);
  await pause(1);
}
const click = async (target) => (await show(target), await target.click());

async function card(title, lines, images = []) {
  const pictures = images
    .map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}">`)
    .join('');
  await page.goto('about:blank');
  await page.setContent(`<style>
    body{margin:0;height:100vh;box-sizing:border-box;padding:40px 90px 110px;background:#052E16;color:#fff;display:flex;
      flex-direction:column;justify-content:center;gap:12px;font-family:Manrope,Inter,sans-serif}
    h1{font-size:54px;margin:0} p{font-size:23px;margin:0;color:#D4A373} div{display:flex;gap:28px;align-items:flex-start}
    img{height:400px;border-radius:8px}</style><h1>${title}</h1>${lines.map((l) => `<p>${l}</p>`).join('')}<div>${pictures}</div>`);
  await pause(1.5); // Lets the page be painted before the camera starts.
}

// --- The application -------------------------------------------------------------------------------------
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first();
const menu = (name) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true });

async function signIn(email) {
  await page.context().clearCookies();
  await page.goto(`${APP}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await button('Sign in').click();
  await page.getByText('Live updates on').first().waitFor({ state: 'attached' });
  await pause(2);
}
async function simulate(device, mode) {
  await page.getByLabel('Name', { exact: true }).fill(device);
  const select = page.getByLabel(`What ${device} simulates`);
  await show(select);
  await select.selectOption(mode);
  await page.getByText(`${device} now simulates`).waitFor();
  await pause(1);
}

async function record() {
  await card('AgriSense', [
    'Water the zones that need it. Leave the rest alone.',
    'Angular · NestJS · MySQL · Docker · CI/CD',
    'Technical assessment, PFE 2027, Qartis Technologies',
  ]);
  await scene('title', () => pause(5));

  await signIn('manager@oasis.demo');
  const zone = await page.getByRole('link', { name: 'Tomato house' }).first().getAttribute('href');
  await scene('overview', async () => {
    await say('A farm manager signs in. Each column is a soil core: green is the moisture level now.');
    await say(
      'The dashed lines are the optimal band of the crop. All values come from MySQL and from live sensors.',
    );
    await click(menu('Live'));
    await say(
      '33 virtual sensors, in two organizations, send readings: soil, air, humidity, water flow and reservoir level.',
    );
  });

  await menu('Devices').click();
  await scene('devices', async () => {
    await say('Let us create two real problems. First, the soil of the pepper house dries out.');
    await simulate('Soil probe A, Pepper house', 'abnormal_low');
    await simulate('Soil probe B, Pepper house', 'abnormal_low');
    await say('Then a humidity sensor of the tomato house is disconnected.');
    await simulate('Air humidity, Tomato house', 'disconnected');
  });

  await menu('Overview').click();
  await scene('live-alert', async (cut) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    void say('No reload: the alert arrives by itself through the live connection. (Waiting time is cut.)');
    await page
      .getByRole('link', { name: /Low soil moisture on Soil probe/ })
      .first()
      .waitFor({ timeout: 180_000 });
    cut(6);
    await pause(2);
    await say('A rule was broken: one incident is opened for this sensor, even if many bad readings follow.');
  });

  await menu('Devices').click();
  await page.getByLabel('Name', { exact: true }).fill('Air humidity, Tomato house');
  const row = page.getByRole('row').filter({ hasText: 'Air humidity, Tomato house' });
  await row.getByText('Offline').waitFor({ timeout: 180_000 });
  await scene('offline', async () => {
    await show(row);
    await say(
      'The silent sensor is now offline, shown with a word and an icon, and it raises its own alert.',
    );
  });

  await menu('Advice').click();
  const advice = page
    .locator('h2')
    .filter({ hasText: /^\s*Irrigate: soil moisture/ })
    .first();
  for (let i = 0; i < 30 && !(await advice.isVisible()); i++) {
    await button('Check again now').click();
    await pause(5);
  }
  await scene('advice', async () => {
    await show(advice);
    await say('Irrigation advice: the zone, the priority, the volume in litres and the reason.');
    await say(
      'Every number used is listed with its source: measurement, crop profile or rule. The user decides.',
    );
    await click(button('Accept'));
    await pause(1.5);
  });

  await signIn('operator@oasis.demo');
  await menu('Incidents').click();
  await scene('incident', async () => {
    await say('The operator of the same organization opens the incident.');
    await click(
      page
        .getByRole('table')
        .getByRole('link', { name: /Low soil moisture on Soil probe/ })
        .first(),
    );
    await click(button('Acknowledge'));
    await page.getByText('Acknowledged by').first().waitFor();
    await click(button('Assign to me'));
    await page.getByText('Assigned to').first().waitFor();
    await click(button('Resolve'));
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('What was found and done')
      .pressSequentially('Clogged dripper replaced', { delay: 45 });
    await click(button('Resolve', dialog));
    await page.getByText('Clogged dripper replaced').first().waitFor();
    await say('Acknowledge, assign, resolve: each step stays in the history with its author and its time.');
  });

  await signIn('manager@oasis.demo');
  await menu('Rules').click();
  await scene('rules', async () => {
    await say('Rules are data, not code: threshold, severity, cooldown and escalation.');
    await click(button('Edit Low reservoir level'));
    await show(page.getByLabel('Minimum'));
    await page.getByLabel('Minimum').fill('140');
    await button('Save changes').click();
    await say('An impossible threshold is refused, with an explanation.');
    await page.getByLabel('Minimum').fill('24');
    await click(button('Save changes'));
    await page.getByText('Reservoir level below 24 %').waitFor();
    await say('The new threshold applies at once, without a deployment.');
  });

  await menu('Water and trends').click();
  await pause(3);
  await scene('water', async () => {
    await say('Water used is measured. The saving is an estimate, and it is always labelled as one.');
    await click(button('Export CSV'));
    await pause(1);
    await click(page.getByText('How savings are estimated'));
    await say('Baseline, formula, units and assumptions are written on the page.');
  });

  await menu('Audit trail').click();
  await pause(2);
  await scene('audit', () =>
    say('Audit trail: who did what, when, and on which resource. Operators cannot open it.'),
  );

  await signIn('manager@sahel.demo');
  await scene('isolation', async () => {
    await say('Now a manager of another organization. They only see their own farms.');
    await page.goto(new URL(zone, APP).href);
    await page.getByText('Zone not found').first().waitFor();
    await say('Typing the address of a zone of the first organization shows nothing: the server refuses it.');
  });

  const evidence = (name) => `../docs/evidence/${name}.png`;
  await card(
    'Phone, tablet, desktop',
    ['Checked at 360, 768 and 1280 px, with automated accessibility tests'],
    ['mobile-overview', 'tablet-overview', 'desktop-overview'].map(evidence),
  );
  await scene('responsive', () => pause(5));

  await page.goto(RUN_URL);
  await pause(3);
  await scene('pipeline', async () => {
    await say(
      'Deployment. Each push to main runs lint, 137 tests, builds, image scan, then publishes the images.',
    );
    await say(
      'If a check fails, nothing is deployed. If the new version is unhealthy, the previous one comes back.',
    );
  });

  await page.goto(`${LIVE_URL}/login`);
  await pause(2);
  await scene('live-site', async () => {
    await say('The application is live on Railway, over HTTPS. MySQL is not reachable from the Internet.');
  });

  await page.goto(`${LIVE_URL}/api/docs`);
  await page.locator('.opblock').first().waitFor();
  await pause(2);
  await scene('api-docs', async () => {
    await say('Every endpoint is documented with OpenAPI: access, parameters, examples and errors.');
    await page.mouse.move(600, 300);
    for (let i = 0; i < 12; i++) (await page.mouse.wheel(0, 90), await pause(0.15));
    await pause(1);
  });

  await card('Thank you', [
    REPO_URL,
    LIVE_URL,
    'Filmed by a script on the real application. AI use is described in AI_USAGE.md',
  ]);
  await scene('end', () => pause(5));
}

try {
  await record();
} catch (error) {
  await page.screenshot({ path: `${OUT}/failure.png` });
  throw error;
} finally {
  await browser.close();
}

// --- Editing ---------------------------------------------------------------------------------------------
const inputs = clips.flatMap((c) => ['-ss', c.skip.toFixed(2), '-i', c.file]);
const filter = clips.map((_, i) => `[${i}:v]setpts=PTS-STARTPTS[v${i}]`).join(';');
const joined = clips.map((_, i) => `[v${i}]`).join('');
writeFileSync(`${OUT}/filter.txt`, `${filter};${joined}concat=n=${clips.length}:v=1[out]`);
const edit = spawnSync(
  'ffmpeg',
  ['-y', '-loglevel', 'error', ...inputs, '-filter_complex_script', `${OUT}/filter.txt`, '-map', '[out]']
    .concat([
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '24',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
    ])
    .concat([`${OUT}/agrisense-demo.mp4`]),
  { stdio: 'inherit' },
);
process.exit(edit.status ?? 1);
