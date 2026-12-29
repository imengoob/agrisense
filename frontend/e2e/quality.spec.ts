import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn } from './support';

const PAGES = [
  '/',
  '/live',
  '/incidents',
  '/advice',
  '/analytics',
  '/farms',
  '/devices',
  '/rules',
  '/users',
  '/audit',
  '/settings',
];
const VIEWPORTS = [
  { name: 'mobile', width: 360, height: 740 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 800 },
];
/** Screenshots committed as evidence when E2E_EVIDENCE names a folder. */
const EVIDENCE = process.env['E2E_EVIDENCE'];

for (const { name, width, height } of VIEWPORTS) {
  test(`responsive at ${width} px: no page scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await signIn(page, 'manager@oasis.demo');
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('.skeleton:visible')).toHaveCount(0);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} at ${width} px`).toBeLessThanOrEqual(0);
      if (EVIDENCE && ['/', '/live', '/incidents', '/analytics', '/advice', '/devices'].includes(path)) {
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${EVIDENCE}/${name}-${path.slice(1) || 'overview'}.png` });
      }
    }
  });
}

test('accessibility: no WCAG A or AA violation on any page', async ({ page }) => {
  const scan = async (where: string) => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${where}: ${v.id} ${v.nodes[0].target}`)).toEqual([]);
  };
  await page.goto('/login');
  await scan('/login');
  await signIn(page, 'manager@oasis.demo');
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('.skeleton:visible')).toHaveCount(0);
    await scan(path);
  }
  await page.goto('/rules');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await scan('rule form');
});

test('keyboard: skip link, visible focus, and a dialog that closes with Escape', async ({ page }) => {
  await signIn(page, 'manager@oasis.demo');
  await page.goto('/farms');
  await expect(page.getByRole('heading', { name: 'Chenini Palm Grove' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByText('Skip to content')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#content')).toBeFocused();
  const button = page.getByRole('button', { name: 'Add farm' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
