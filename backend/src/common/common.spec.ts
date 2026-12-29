import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { validateEnv } from '../config/env';
import { redact } from '../modules/audit/audit.service';
import { canTransition, sourcesOf } from '../modules/incidents/incident-workflow';
import { IncidentStatus as S, Role } from './enums';
import { mapException } from './exception.filter';
import { AuthUser, resolveScope } from './request-context';

const user = (role: Role, organizationId: number | null): AuthUser => ({
  id: 1,
  email: 'a@b.c',
  fullName: 'A',
  role,
  organizationId,
});

describe('resolveScope', () => {
  it('pins managers and operators to their own organization', () => {
    expect(resolveScope(user(Role.FARM_MANAGER, 7), undefined)).toEqual({ organizationId: 7 });
    expect(() => resolveScope(user(Role.OPERATOR, 7), '8')).toThrow(ForbiddenException);
  });
  it('lets platform administrators see everything or pick one organization', () => {
    expect(resolveScope(user(Role.PLATFORM_ADMIN, null), undefined)).toEqual({ organizationId: null });
    expect(resolveScope(user(Role.PLATFORM_ADMIN, null), '8')).toEqual({ organizationId: 8 });
    expect(() => resolveScope(user(Role.PLATFORM_ADMIN, null), '1 OR 1=1')).toThrow(BadRequestException);
  });
});

describe('incident workflow', () => {
  it('only moves forward and never leaves resolved', () => {
    expect(canTransition(S.OPEN, S.ACKNOWLEDGED)).toBe(true);
    expect(canTransition(S.OPEN, S.RESOLVED)).toBe(true);
    expect(canTransition(S.ACKNOWLEDGED, S.OPEN)).toBe(false);
    expect(canTransition(S.RESOLVED, S.OPEN)).toBe(false);
    expect(sourcesOf(S.RESOLVED)).toEqual([S.OPEN, S.ACKNOWLEDGED]);
  });
});

describe('mapException', () => {
  it('hides internal details', () => {
    expect(mapException(new Error('secret path /srv')).message).not.toContain('secret');
  });
  it('reports a database outage as 503 and a duplicate as 409', () => {
    const failed = (code: string) =>
      new QueryFailedError('INSERT', [], Object.assign(new Error('x'), { code }));
    expect(mapException(failed('ECONNREFUSED')).status).toBe(503);
    expect(mapException(failed('ER_DUP_ENTRY'))).toMatchObject({ status: 409, code: 'ALREADY_EXISTS' });
  });
});

it('removes secrets from audit details', () => {
  expect(redact({ email: 'a@b.c', password: 'x', newPassword: 'y' })).toEqual({
    email: 'a@b.c',
    password: '[redacted]',
    newPassword: '[redacted]',
  });
});

describe('validateEnv', () => {
  const base = { DB_HOST: 'h', DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'n', JWT_SECRET: 'x'.repeat(32) };
  it('applies defaults, also for empty strings', () => {
    expect(validateEnv({ ...base, DB_PORT: '', SEED_DEMO_DATA: 'false' })).toMatchObject({
      DB_PORT: 3306,
      SEED_DEMO_DATA: false,
    });
  });
  it('refuses a weak secret without printing it', () => {
    expect(() => validateEnv({ ...base, JWT_SECRET: 'hunter2' })).toThrow(/JWT_SECRET/);
    expect(() => validateEnv({ ...base, JWT_SECRET: 'hunter2' })).not.toThrow(/hunter2/);
  });
  it('refuses development secrets in production', () => {
    expect(() =>
      validateEnv({ ...base, NODE_ENV: 'production', JWT_SECRET: `dev-only-${'x'.repeat(32)}` }),
    ).toThrow(/development secrets/);
  });
});
