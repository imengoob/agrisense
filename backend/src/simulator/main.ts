import { parseArgs } from 'util';
import { Scenario, SCENARIOS, Simulator, SimulatorOptions } from './simulator';

const HELP = `AgriSense sensor simulator

  --url <url>            API base URL             (SIM_API_URL, default http://localhost:3000)
  --interval <seconds>   Override every interval  (SIM_INTERVAL_SEC, default 0 = as configured per device)
  --scenario <name>      ${SCENARIOS.join(' | ')}  (SIM_SCENARIO, default live)
  --anomaly-rate <0-1>   Spontaneous faults per device and minute (SIM_ANOMALY_RATE, default 0.003)
  --noise-rate <0-1>     Batches with a duplicate, a late and an invalid reading (SIM_NOISE_RATE, default 0.02)

SIMULATOR_KEYS holds one ingestion key per organization, comma separated.
`;

const log = (msg: string, data: object = {}) =>
  process.stdout.write(
    `${JSON.stringify({ level: 30, time: new Date().toISOString(), name: 'simulator', msg, ...data })}\n`,
  );

async function main(): Promise<void> {
  for (const file of ['.env', '../.env']) {
    try {
      process.loadEnvFile(file);
    } catch {
      // Optional file.
    }
  }
  const { values } = parseArgs({
    options: {
      url: { type: 'string' },
      interval: { type: 'string' },
      scenario: { type: 'string' },
      'anomaly-rate': { type: 'string' },
      'noise-rate': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    process.stdout.write(HELP);
    return;
  }
  const env = process.env;
  const options: SimulatorOptions = {
    apiUrl: (values.url ?? (env.SIM_API_URL || 'http://localhost:3000')).replace(/\/$/, ''),
    intervalSec: Number(values.interval ?? (env.SIM_INTERVAL_SEC || 0)),
    scenario: (values.scenario ?? (env.SIM_SCENARIO || 'live')) as Scenario,
    anomalyRate: Number(values['anomaly-rate'] ?? (env.SIM_ANOMALY_RATE || 0.003)),
    noiseRate: Number(values['noise-rate'] ?? (env.SIM_NOISE_RATE || 0.02)),
  };
  if (!SCENARIOS.includes(options.scenario))
    throw new Error(`Unknown scenario "${options.scenario}"\n\n${HELP}`);
  const keys = (env.SIMULATOR_KEYS ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  if (keys.length === 0)
    throw new Error('SIMULATOR_KEYS is empty: create an ingestion key in Settings, or seed the demo data');

  log('Simulator started', { ...options, organizations: keys.length });
  const simulators = keys.map(
    (key, i) => new Simulator(key, { ...options, log: (msg, data) => log(msg, { gateway: i + 1, ...data }) }),
  );
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => (stopping = true));
  while (!stopping) {
    await Promise.all(simulators.map((s) => s.step()));
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  log('Simulator stopped');
}

main().catch((error: Error) => {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
});
