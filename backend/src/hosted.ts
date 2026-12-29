/**
 * Entry point for hosted platforms with few free services: runs the API and the simulator in one container.
 *
 * `JWT_SECRET`, `SIMULATOR_KEYS` and `DEMO_PASSWORD` are derived from the generated database password when they
 * are not set, so that nobody has to create or store them. Each purpose gets an independent key (HMAC-SHA256).
 * `node dist/hosted.js demo-password`, in the console of the container, shows the demo password.
 */
import { ChildProcess, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { join } from 'node:path';

const RESTART_DELAY_MS = 5_000;
const MIN_PASSWORD_LENGTH = 24;

type HostedSecrets = Record<'JWT_SECRET' | 'SIMULATOR_KEYS' | 'DEMO_PASSWORD', string>;

export function deriveSecrets(env: NodeJS.ProcessEnv): HostedSecrets {
  const derive = (purpose: string) => {
    const root = env.DB_PASSWORD ?? '';
    if (root.length < MIN_PASSWORD_LENGTH) {
      throw new Error(
        `DB_PASSWORD must have at least ${MIN_PASSWORD_LENGTH} characters to derive secrets from it`,
      );
    }
    return createHmac('sha256', root).update(`agrisense:${purpose}`).digest('hex');
  };
  return {
    JWT_SECRET: env.JWT_SECRET || derive('jwt'),
    SIMULATOR_KEYS: env.SIMULATOR_KEYS || ['oasis', 'sahel'].map((name) => `ags_${derive(name)}`).join(','),
    DEMO_PASSWORD: env.DEMO_PASSWORD || `Agri-${derive('demo').slice(0, 16)}`,
  };
}

function runSimulator(): void {
  let child: ChildProcess;
  let stopping = false;
  const start = () => {
    child = spawn(process.execPath, ['--max-old-space-size=64', join(__dirname, 'simulator', 'main.js')], {
      stdio: 'inherit',
      env: { ...process.env, NODE_OPTIONS: '', SIM_API_URL: `http://localhost:${process.env.PORT || 3000}` },
    });
    child.once('exit', () => {
      if (!stopping) setTimeout(start, RESTART_DELAY_MS).unref();
    });
  };
  process.once('exit', () => {
    stopping = true;
    child.kill();
  });
  start();
}

if (require.main === module) {
  const secrets = deriveSecrets(process.env);
  if (process.argv[2] === 'demo-password') {
    process.stdout.write(`${secrets.DEMO_PASSWORD}\n`);
  } else {
    Object.assign(process.env, secrets);
    runSimulator();
    // Loaded last: it reads the environment as soon as it is imported.
    void import('./main');
  }
}
