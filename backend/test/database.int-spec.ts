import './harness';
import { validateEnv } from '../src/config/env';
import { dataSourceOptions, openDataSource } from '../src/database/data-source';

describe('Database connection', () => {
  it.each([
    ['true', /^TLS/],
    ['false', /^$/],
  ])('follows DB_SSL=%s', async (value, cipher) => {
    const env = validateEnv({ ...process.env, DB_SSL: value, DB_NAME: 'information_schema' });
    const ds = await openDataSource(dataSourceOptions(env));
    try {
      const [{ Value }] = await ds.query(`SHOW SESSION STATUS LIKE 'Ssl_cipher'`);
      expect(Value).toMatch(cipher);
    } finally {
      await ds.destroy();
    }
  });
});
