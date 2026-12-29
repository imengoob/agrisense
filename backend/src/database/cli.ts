import { validateEnv } from '../config/env';
import { connectWithRetry, migrate } from './data-source';
import { seedDemoData } from './seed';

/** node dist/database/cli.js migrate | revert | seed. The API also migrates and seeds by itself at startup. */
async function run(command: string | undefined): Promise<string> {
  for (const file of ['.env', '../.env']) {
    try {
      process.loadEnvFile(file);
    } catch {
      // Optional file.
    }
  }
  const env = validateEnv(process.env);
  const ds = await connectWithRetry(env);
  try {
    switch (command) {
      case 'migrate':
        return `Applied: ${(await migrate(ds)).join(', ') || 'nothing, the schema is up to date'}`;
      case 'revert':
        await ds.undoLastMigration({ transaction: 'none' });
        return 'Reverted the last migration';
      case 'seed':
        return (await seedDemoData(ds, env))
          ? 'Demo data created'
          : 'Skipped: the database already contains users';
      default:
        throw new Error('Usage: cli.js migrate | revert | seed');
    }
  } finally {
    await ds.destroy();
  }
}

run(process.argv[2]).then(
  (message) => process.stdout.write(`${message}\n`),
  (error: Error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  },
);
