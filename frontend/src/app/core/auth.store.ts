import { HttpClient, HttpContext, HttpContextToken } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { Organization, Profile, Role, Session } from './models';

/** Set on the authentication calls themselves, so that the interceptor leaves them alone. */
export const SKIP_AUTH = new HttpContextToken(() => false);
const context = () => new HttpContext().set(SKIP_AUTH, true);

/**
 * Holds the session. The access token lives in memory only, out of reach of anything that reads browser
 * storage; the refresh token is an HttpOnly cookie that JavaScript never sees.
 */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private refreshing: Promise<boolean> | null = null;

  readonly token = signal<string | null>(null);
  readonly user = signal<Profile | null>(null);
  /** Organization chosen by a platform administrator; null means all of them. */
  readonly organization = signal<Pick<Organization, 'id' | 'name'> | null>(null);

  readonly isAdmin = computed(() => this.user()?.role === 'platform_admin');
  readonly canManage = computed(() => this.hasRole('platform_admin', 'farm_manager'));
  /** Creating something needs one precise organization. */
  readonly canCreate = computed(() => this.canManage() && (!this.isAdmin() || this.organization() !== null));

  hasRole(...roles: Role[]): boolean {
    const role = this.user()?.role;
    return !!role && roles.includes(role);
  }

  async login(email: string, password: string): Promise<void> {
    this.accept(
      await firstValueFrom(
        this.http.post<Session>('/api/v1/auth/login', { email, password }, { context: context() }),
      ),
    );
  }

  /** Concurrent callers share one request: the refresh token can only be used once. */
  refresh(): Promise<boolean> {
    this.refreshing ??= firstValueFrom(
      this.http.post<Session>('/api/v1/auth/refresh', {}, { context: context() }),
    )
      .then((session) => {
        this.accept(session);
        return true;
      })
      .catch(() => {
        this.clear();
        return false;
      })
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/v1/auth/logout', {}, { context: context() }));
    } finally {
      this.clear();
    }
  }

  private accept(session: Session): void {
    this.token.set(session.accessToken);
    this.user.set(session.user);
  }

  private clear(): void {
    this.token.set(null);
    this.user.set(null);
    this.organization.set(null);
  }
}
