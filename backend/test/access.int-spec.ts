import { createHarness, Harness, Client, KEYS, PASSWORD } from './harness';

let h: Harness;
let admin: Client, oasis: Client, oasisOp: Client, sahel: Client;
beforeAll(async () => {
  h = await createHarness();
  [admin, oasis, oasisOp, sahel] = await Promise.all(
    ['admin@agrisense.demo', 'manager@oasis.demo', 'operator@oasis.demo', 'manager@sahel.demo'].map(h.as),
  );
});
afterAll(() => h.close());

const cookieOf = (res: { headers: Record<string, unknown> }) => (res.headers['set-cookie'] as string[])[0];

describe('Authentication', () => {
  const login = (email: string, password: string) =>
    h.http().post('/api/v1/auth/login').send({ email, password });

  it('signs in with a hardened refresh cookie and never returns the hash', async () => {
    const res = await login('manager@oasis.demo', PASSWORD).expect(200);
    expect(cookieOf(res)).toMatch(/HttpOnly.*SameSite=Strict/);
    expect(JSON.stringify(res.body)).not.toMatch(/hash|argon2/i);
    const [row] = await h.db.query('SELECT password_hash AS hash FROM users WHERE email = ?', [
      'manager@oasis.demo',
    ]);
    expect(row.hash).toMatch(/^\$argon2id\$/);
  });

  it('gives the same answer for an unknown account and a wrong password', async () => {
    const a = await login('nobody@oasis.demo', 'x').expect(401);
    const b = await login('manager@sahel.demo', 'x').expect(401);
    expect(a.body.error).toEqual(b.body.error);
  });

  it('locks the account after five failures, even for the right password', async () => {
    for (let i = 0; i < 5; i++) await login('operator@sahel.demo', 'wrong').expect(401);
    await login('operator@sahel.demo', PASSWORD).expect(401);
    const operator = (await sahel.get('/users?role=operator')).body.data[0];
    await sahel.patch(`/users/${operator.id}`, { password: PASSWORD }).expect(200); // A manager can lift the lock.
    await login('operator@sahel.demo', PASSWORD).expect(200);
  });

  it('rotates refresh tokens and revokes the session when an old one is replayed', async () => {
    const refresh = (cookie: string) =>
      h.http().post('/api/v1/auth/refresh').set('Cookie', cookie.split(';')[0]);
    const first = cookieOf(await login('operator@oasis.demo', PASSWORD).expect(200));
    const second = cookieOf(await refresh(first).expect(200));
    expect(second).not.toBe(first);
    // Age the rotation beyond the grace period granted to parallel tabs.
    await h.db.query(
      'UPDATE sessions SET rotated_at = DATE_SUB(rotated_at, INTERVAL 1 MINUTE) WHERE rotated_at IS NOT NULL',
    );
    await refresh(first).expect(401);
    await refresh(second).expect(401);
  });

  it('rejects missing and forged tokens with the common error format', async () => {
    const res = await h.http().get('/api/v1/farms').expect(401);
    expect(res.body).toMatchObject({
      statusCode: 401,
      error: { code: 'UNAUTHENTICATED' },
      path: '/api/v1/farms',
    });
    expect(res.body.requestId).toBeTruthy();
    await h
      .http()
      .get('/api/v1/farms')
      .set('Authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOjF9.')
      .expect(401);
  });

  it('applies a deactivation immediately, without waiting for the token to expire', async () => {
    const created = await oasis
      .post('/users', {
        email: 'temp@oasis.demo',
        fullName: 'Temp User',
        role: 'operator',
        password: PASSWORD,
      })
      .expect(201);
    const temp = await h.as('temp@oasis.demo');
    await temp.get('/farms').expect(200);
    await oasis.patch(`/users/${created.body.id}`, { isActive: false }).expect(200);
    await temp.get('/farms').expect(401);
  });
});

describe('Role-based access', () => {
  it('lets operators read but not configure', async () => {
    await oasisOp.get('/farms').expect(200);
    await oasisOp.post('/farms', { name: 'Nope', location: 'Nowhere' }).expect(403);
    await oasisOp.patch('/rules/1', { thresholdMin: 1 }).expect(403);
    await oasisOp.get('/audit-logs').expect(403);
    await oasisOp.get('/users').expect(403);
  });
  it('keeps organization management for platform administrators', async () => {
    await oasis.get('/organizations').expect(403);
    await admin.get('/organizations').expect(200);
  });
  it('stops a manager from creating a platform administrator', async () => {
    await oasis
      .post('/users', {
        email: 'evil@oasis.demo',
        fullName: 'Evil',
        role: 'platform_admin',
        password: PASSWORD,
      })
      .expect(403);
  });
  it('asks an administrator to choose an organization before writing', async () => {
    await admin.post('/farms', { name: 'X farm', location: 'Y' }).expect(400);
    await admin
      .post('/farms', { name: 'Admin farm', location: 'Gabès' })
      .set('X-Organization-Id', String(oasis.organizationId))
      .expect(201);
  });
});

describe('Tenant isolation', () => {
  it('returns only rows of the own organization in every list', async () => {
    for (const path of [
      '/farms',
      '/zones',
      '/crops',
      '/devices',
      '/rules',
      '/incidents',
      '/telemetry/readings',
      '/audit-logs',
      '/users',
    ]) {
      const { body } = await sahel.get(`${path}?pageSize=100`).expect(200);
      expect(body.data.length).toBeGreaterThan(0);
      expect(new Set(body.data.map((r: { organizationId: number }) => r.organizationId))).toEqual(
        new Set([sahel.organizationId]),
      );
    }
  });
  it('hides resources of another organization from reads and writes', async () => {
    const farm = (await oasis.get('/farms')).body.data[0];
    const device = (await oasis.get('/devices')).body.data[0];
    const incident = (await oasis.get('/incidents')).body.data[0];
    await sahel.get(`/farms/${farm.id}`).expect(404);
    await sahel.patch(`/farms/${farm.id}`, { name: 'Stolen' }).expect(404);
    await sahel.post(`/devices/${device.id}/archive`).expect(404);
    await sahel.post(`/incidents/${incident.id}/resolve`, { note: 'not mine' }).expect(404);
    expect((await oasis.get(`/farms/${farm.id}`)).body.name).toBe(farm.name);
  });
  it('refuses links to another organization, in the API and in the schema itself', async () => {
    const farm = (await oasis.get('/farms')).body.data[0];
    const zone = {
      farmId: farm.id,
      name: 'Intruder',
      areaM2: 10,
      soilType: 'loamy',
      irrigationEfficiency: 0.8,
      baselineLM2Day: 1,
    };
    await sahel.post('/zones', zone).expect(404);
    await expect(
      h.db.query(
        `INSERT INTO zones (organization_id, farm_id, name, area_m2, soil_type, baseline_l_m2_day) VALUES (?, ?, 'x', 1, 'clay', 1)`,
        [sahel.organizationId, farm.id],
      ),
    ).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
  });
  it('ignores the organization header unless it is the own organization', async () => {
    await sahel.get('/farms').set('X-Organization-Id', String(oasis.organizationId)).expect(403);
  });
  it('refuses an organizationId smuggled into a body', async () => {
    const res = await sahel
      .post('/farms', { name: 'Smuggled', location: 'Gabès', organizationId: oasis.organizationId })
      .expect(400);
    expect(res.body.error).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ field: 'organizationId' }],
    });
  });
  it('binds an ingestion key to one organization', async () => {
    const serial = (await oasis.get('/devices')).body.data[0].serial;
    const res = await h
      .ingest(KEYS.sahel, [{ serial, value: 20, recordedAt: new Date().toISOString() }])
      .expect(200);
    expect(res.body.results[0]).toMatchObject({ outcome: 'rejected', reason: 'UNKNOWN_DEVICE' });
    await h.ingest('wrong-key', []).expect(401);
  });
});

describe('Catalogue and audit', () => {
  it('validates input and reports each invalid field', async () => {
    const res = await oasis
      .post('/crops', { name: 'A', moistureMin: 'x', moistureMax: 200, rootDepthCm: 30 })
      .expect(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toEqual(
      expect.arrayContaining(['name', 'moistureMin', 'moistureMax']),
    );
  });
  it('refuses to archive a farm that still has zones, then supports archive and restore', async () => {
    const used = (await oasis.get('/farms?search=Chenini')).body.data[0];
    await oasis.post(`/farms/${used.id}/archive`).expect(422);
    const empty = (await oasis.post('/farms', { name: 'Empty farm', location: 'Gabès' }).expect(201)).body;
    await oasis.post(`/farms/${empty.id}/archive`).expect(200);
    expect((await oasis.get('/farms?search=Empty')).body.meta.total).toBe(0);
    expect((await oasis.get('/farms?search=Empty&includeArchived=true')).body.meta.total).toBe(1);
    await oasis.post(`/farms/${empty.id}/restore`).expect(200);
  });
  it('answers 409 for a duplicate name and paginates', async () => {
    await oasis.post('/farms', { name: 'Chenini Palm Grove', location: 'Gabès' }).expect(409);
    const page = (await oasis.get('/devices?page=2&pageSize=5')).body;
    expect(page.data).toHaveLength(5);
    expect(page.meta).toMatchObject({ page: 2, pageSize: 5, total: 22, totalPages: 5 });
  });
  it('records who did what, without secrets, including refused attempts', async () => {
    const { body } = await oasis.get('/audit-logs?action=user.created').expect(200);
    expect(body.data[0]).toMatchObject({
      actorLabel: 'manager@oasis.demo',
      resourceType: 'user',
      details: { password: '[redacted]' },
    });
    expect((await oasis.get('/audit-logs?action=access.denied')).body.meta.total).toBeGreaterThan(0);
  });
});
