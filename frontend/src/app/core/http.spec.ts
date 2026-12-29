import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthStore } from './auth.store';
import { authInterceptor, fieldErrors, messageOf } from './http';

const session = (accessToken: string) => ({
  accessToken,
  expiresIn: 900,
  user: {
    id: 1,
    email: 'a@b.c',
    fullName: 'A',
    role: 'operator',
    organizationId: 1,
    organizationName: 'Org',
  },
});
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('authInterceptor', () => {
  let http: HttpClient;
  let server: HttpTestingController;
  let auth: AuthStore;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthStore);
    auth.token.set('old');
  });

  it('renews an expired token once for parallel requests, then replays them', async () => {
    const results: unknown[] = [];
    http.get('/api/v1/a').subscribe((r) => results.push(r));
    http.get('/api/v1/b').subscribe((r) => results.push(r));
    for (const url of ['/api/v1/a', '/api/v1/b']) {
      const req = server.expectOne(url);
      expect(req.request.headers.get('Authorization')).toBe('Bearer old');
      req.flush({}, { status: 401, statusText: 'Unauthorized' });
    }
    server.expectOne('/api/v1/auth/refresh').flush(session('new')); // Exactly one: the refresh token is single-use.
    await settle();
    for (const url of ['/api/v1/a', '/api/v1/b']) {
      const req = server.expectOne(url);
      expect(req.request.headers.get('Authorization')).toBe('Bearer new');
      req.flush('ok');
    }
    expect(results).toEqual(['ok', 'ok']);
    server.verify();
  });

  it('signs out when the session cannot be renewed', async () => {
    let status = 0;
    http.get('/api/v1/a').subscribe({ error: (e: HttpErrorResponse) => (status = e.status) });
    server.expectOne('/api/v1/a').flush({}, { status: 401, statusText: 'Unauthorized' });
    server.expectOne('/api/v1/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect(status).toBe(401);
    expect(auth.user()).toBeNull();
  });

  it('sends the organization chosen by an administrator', () => {
    auth.organization.set({ id: 7, name: 'Org' });
    http.get('/api/v1/farms').subscribe();
    expect(server.expectOne('/api/v1/farms').request.headers.get('X-Organization-Id')).toBe('7');
  });
});

describe('error messages', () => {
  const failure = (status: number, error: unknown = null) => new HttpErrorResponse({ status, error });
  it('tells the user what to do, and never shows raw errors', () => {
    expect(messageOf(failure(0))).toContain('Check your connection');
    expect(messageOf(failure(502))).toContain('Try again');
    expect(messageOf(failure(422, { error: { code: 'X', message: 'moistureMin must be lower' } }))).toBe(
      'moistureMin must be lower',
    );
    expect(messageOf(new Error('secret stack'))).not.toContain('secret');
  });
  it('maps validation details to fields', () => {
    expect(
      fieldErrors(failure(400, { error: { details: [{ field: 'name', message: 'too short' }] } })),
    ).toEqual({ name: 'too short' });
  });
});
