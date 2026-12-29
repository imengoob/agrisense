import { deriveSecrets } from './hosted';

describe('Hosted entry point', () => {
  const DB_PASSWORD = 'a-generated-database-password-0123';

  it('derives stable, independent secrets', () => {
    const first = deriveSecrets({ DB_PASSWORD });
    const keys = first.SIMULATOR_KEYS.split(',');
    expect(first).toEqual(deriveSecrets({ DB_PASSWORD }));
    expect(new Set([first.JWT_SECRET, ...keys.map((k) => k.slice(4))]).size).toBe(3);
    expect(first.JWT_SECRET).toHaveLength(64);
    expect(first.DEMO_PASSWORD).toMatch(/^Agri-[0-9a-f]{16}$/);
    expect(first).not.toEqual(deriveSecrets({ DB_PASSWORD: `${DB_PASSWORD}x` }));
  });

  it('keeps configured secrets and refuses a weak database password', () => {
    const configured = { JWT_SECRET: 'j', SIMULATOR_KEYS: 'k', DEMO_PASSWORD: 'd' };
    expect(deriveSecrets(configured)).toEqual(configured);
    expect(() => deriveSecrets({ DB_PASSWORD: 'short' })).toThrow('at least 24');
  });
});
