#!/usr/bin/env node
/**
 * Deploys a published version to Railway:  node deploy/railway.mjs <image tag>
 *
 * Needs RAILWAY_TOKEN (project token), RAILWAY_ENVIRONMENT_ID, RAILWAY_API_SERVICE_ID, RAILWAY_WEB_SERVICE_ID
 * and IMAGE_PREFIX, such as ghcr.io/<owner>/agrisense. The API goes first, then the web server. Railway only
 * switches traffic to a version that passes its health check. If one does not, the previous images are restored.
 * Writes the version it replaced to GITHUB_OUTPUT as `previous`.
 */
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const URL = process.env.RAILWAY_API_URL ?? 'https://backboard.railway.com/graphql/v2';
const POLL_MS = Number(process.env.POLL_MS ?? 5_000);
const TIMEOUT_MS = 10 * 60_000;
const FAILED = ['FAILED', 'CRASHED', 'REMOVED', 'SKIPPED'];

const required = (name) => {
  if (!process.env[name]) throw new Error(`${name} is missing`);
  return process.env[name];
};

async function call(query, variables) {
  const response = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Project-Access-Token': required('RAILWAY_TOKEN') },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors) {
    throw new Error(`Railway: ${body.errors?.map((e) => e.message).join('; ') ?? `HTTP ${response.status}`}`);
  }
  return body.data;
}

const environmentId = required('RAILWAY_ENVIRONMENT_ID');
const services = [
  { name: 'api', serviceId: required('RAILWAY_API_SERVICE_ID') },
  { name: 'web', serviceId: required('RAILWAY_WEB_SERVICE_ID') },
];

async function currentImage({ serviceId }) {
  const data = await call(
    `query ($serviceId: String!, $environmentId: String!) {
      serviceInstance(serviceId: $serviceId, environmentId: $environmentId) { source { image } }
    }`,
    { serviceId, environmentId },
  );
  return data.serviceInstance.source.image;
}

async function deploy({ name, serviceId }, image) {
  await call(
    `mutation ($serviceId: String!, $environmentId: String!, $input: ServiceInstanceUpdateInput!) {
      serviceInstanceUpdate(serviceId: $serviceId, environmentId: $environmentId, input: $input)
    }`,
    { serviceId, environmentId, input: { source: { image } } },
  );
  const { serviceInstanceDeployV2: id } = await call(
    `mutation ($serviceId: String!, $environmentId: String!) {
      serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId)
    }`,
    { serviceId, environmentId },
  );
  const deadline = Date.now() + TIMEOUT_MS;
  for (let last; Date.now() < deadline; await sleep(POLL_MS)) {
    const { deployment } = await call('query ($id: String!) { deployment(id: $id) { status } }', { id });
    if (deployment.status !== last) console.log(`${name}: ${image} ${deployment.status}`);
    last = deployment.status;
    if (last === 'SUCCESS') return;
    if (FAILED.includes(last)) throw new Error(`${name}: deployment ${last}`);
  }
  throw new Error(`${name}: no result after ${TIMEOUT_MS / 60_000} minutes`);
}

const tag = process.argv[2] ?? '';
if (!/^[A-Za-z0-9._-]+$/.test(tag)) throw new Error('usage: node deploy/railway.mjs <image tag>');
const prefix = required('IMAGE_PREFIX');

const previous = [];
for (const service of services) previous.push(await currentImage(service));
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `previous=${previous[0]?.split(':').pop() ?? ''}\n`);
}

const touched = [];
try {
  for (const [i, service] of services.entries()) {
    touched.push([service, previous[i]]);
    await deploy(service, `${prefix}-${service.name}:${tag}`);
  }
  console.log(`Deployed ${tag}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  for (const [service, image] of touched) {
    if (!image || image === `${prefix}-${service.name}:${tag}`) continue;
    console.error(`${service.name}: rolling back to ${image}`);
    await deploy(service, image).catch((e) => console.error(e.message));
  }
}
