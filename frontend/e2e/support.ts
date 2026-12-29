import { expect, Page } from '@playwright/test';

export const PASSWORD = process.env['DEMO_PASSWORD'] ?? 'dev-only-Demo-2027';

export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Live updates on').first()).toBeAttached();
}

/** Follows a link of the main navigation, as a user would, without reloading the application. */
export async function open(page: Page, name: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();
}

export async function simulate(page: Page, device: string, mode: string): Promise<void> {
  await open(page, 'Devices');
  await page.getByLabel('Name', { exact: true }).fill(device);
  const select = page.getByLabel(`What ${device} simulates`);
  await select.selectOption(mode);
  await expect(page.getByText(`${device} now simulates`)).toBeVisible();
}
