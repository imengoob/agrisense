import { expect, test } from '@playwright/test';
import { open, signIn, simulate } from './support';

const MANAGER = 'manager@oasis.demo';
const OPERATOR = 'operator@oasis.demo';

test('signing in: errors are explained, the session survives a reload and ends at sign-out', async ({
  page,
}) => {
  await page.goto('/rules');
  await expect(page).toHaveURL(/\/login\?returnUrl=%2Frules/);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Enter your password')).toBeVisible();
  await page.getByLabel('Email').fill(MANAGER);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid credentials');

  await signIn(page, MANAGER);
  await page.reload();
  await expect(page.getByText('Leila Mansouri')).toBeVisible();
  // Nothing sensitive is kept where a script could read it later.
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie])),
  ).not.toMatch(/eyJ|agrisense_refresh/);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('roles: an operator sees no administration, even by address', async ({ page }) => {
  await signIn(page, OPERATOR);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Rules' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Audit trail' })).toHaveCount(0);
  await open(page, 'Rules');
  await expect(page.getByRole('heading', { name: 'Low soil moisture' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add rule' })).toHaveCount(0);
  await page.goto('/audit');
  await expect(page.getByRole('heading', { name: 'Audit trail' })).toHaveCount(0);
});

test('tenant isolation: the address of a zone of another organization shows nothing', async ({
  page,
  browser,
}) => {
  await signIn(page, MANAGER);
  await open(page, 'Farms and zones');
  const href = await page.getByRole('link', { name: 'Tomato house' }).getAttribute('href');
  const other = await (await browser.newContext()).newPage();
  await signIn(other, 'manager@sahel.demo');
  await expect(other.getByRole('link', { name: 'Old olives' })).toBeVisible();
  await expect(other.getByText('Tomato house')).toHaveCount(0);
  await other.goto(href!);
  await expect(other.getByRole('alert')).toContainText('Zone not found');
});

test('abnormal readings: an incident appears live, then is acknowledged, assigned and resolved', async ({
  page,
  browser,
}) => {
  const sensor = 'Soil probe A, Pepper house';
  const operator = await (await browser.newContext()).newPage();
  await signIn(operator, OPERATOR);
  await open(operator, 'Incidents');

  await signIn(page, MANAGER);
  await simulate(page, sensor, 'abnormal_low');
  // The operator's page is never reloaded: the row arrives through the live connection.
  const link = operator.getByRole('link', { name: `Low soil moisture on ${sensor}` }).first();
  await expect(link).toBeVisible({ timeout: 120_000 });
  await simulate(page, sensor, 'normal');

  await operator
    .getByRole('table')
    .getByRole('link', { name: `Low soil moisture on ${sensor}` })
    .click();
  await operator.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(operator.getByText('Acknowledged by Sami Trabelsi')).toBeVisible();
  await operator.getByRole('button', { name: 'Assign to me' }).click();
  await expect(operator.getByText('Assigned to Sami Trabelsi')).toBeVisible();
  await operator.getByRole('button', { name: 'Resolve' }).click();
  await operator.getByRole('dialog').getByRole('button', { name: 'Resolve' }).click();
  await expect(operator.getByText('Fill in this field')).toBeVisible();
  await operator.getByLabel('What was found and done').fill('Clogged dripper replaced');
  await operator.getByRole('dialog').getByRole('button', { name: 'Resolve' }).click();
  await expect(operator.getByRole('listitem').filter({ hasText: 'Clogged dripper replaced' })).toBeVisible();
  await expect(operator.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
});

test('disconnected sensor: it turns offline, raises an alert, and recovers', async ({ page }) => {
  const sensor = 'Air humidity, Tomato house';
  await signIn(page, MANAGER);
  await simulate(page, sensor, 'disconnected');
  const row = page.getByRole('row').filter({ hasText: sensor });
  await expect(row.getByText('Offline')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('link', { name: 'View incident' }).first()).toBeVisible({ timeout: 60_000 });
  await simulate(page, sensor, 'normal');
  await expect(row.getByText('Online')).toBeVisible({ timeout: 40_000 });
});

test('live monitoring: values change without a reload', async ({ page }) => {
  await signIn(page, OPERATOR);
  await open(page, 'Live');
  const value = page.locator('[data-serial="OV-F1Z1-AT"]');
  const before = await value.textContent();
  await expect.poll(() => value.textContent(), { timeout: 45_000 }).not.toBe(before);
});

test('rules: invalid thresholds are refused, valid ones are saved', async ({ page }) => {
  await signIn(page, MANAGER);
  await open(page, 'Rules');
  await page.getByRole('button', { name: 'Edit Low reservoir level' }).click();
  const minimum = page.getByLabel('Minimum');
  await minimum.fill('140');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('alert')).toContainText('between 0 and 100 %');
  await minimum.fill('24');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Reservoir level below 24 %')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('farms: create, then archive after a confirmation', async ({ page }) => {
  const name = `Test farm ${Date.now()}`;
  await signIn(page, MANAGER);
  await open(page, 'Farms and zones');
  await page.getByRole('button', { name: 'Add farm' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Location').fill('Mareth, Gabès');
  await page.getByRole('dialog').getByRole('button', { name: 'Add farm' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Archive ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Archive ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive farm' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0);
});

test('analytics: the report labels savings as estimates and exports CSV', async ({ page }) => {
  await signIn(page, OPERATOR);
  await open(page, 'Water and trends');
  await expect(page.getByText('That is an estimated')).toBeVisible();
  await page.getByText('How savings are estimated').click();
  await expect(page.getByText('Estimated saving (L) = baseline')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).first().click();
  expect((await download).suggestedFilename()).toMatch(/^agrisense-water-.*\.csv$/);
});
