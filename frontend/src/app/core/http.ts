import { HttpErrorResponse, HttpHandlerFn, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { AuthStore, SKIP_AUTH } from './auth.store';
import type { Role } from './models';

/** Adds credentials, and renews an expired access token once before giving up. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.context.get(SKIP_AUTH)) return next(req);
  const auth = inject(AuthStore);
  const router = inject(Router);
  const send = (handler: HttpHandlerFn, request: HttpRequest<unknown>) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${auth.token()}` };
    const organization = auth.organization();
    if (organization) headers['X-Organization-Id'] = String(organization.id);
    return handler(request.clone({ setHeaders: headers }));
  };
  return send(next, req).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401) return throwError(() => error);
      return from(auth.refresh()).pipe(
        switchMap((renewed) => {
          if (renewed) return send(next, req);
          void router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
          return throwError(() => error);
        }),
      );
    }),
  );
};

interface ApiError {
  error?: { code: string; message: string; details?: { field: string; message: string }[] };
  requestId?: string;
}

/** Turns any failure into a sentence that says what to do next. */
export function messageOf(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) return 'Something went wrong. Reload the page and try again.';
  if (error.status === 0) return 'AgriSense cannot be reached. Check your connection, then try again.';
  const body = error.error as ApiError | null;
  if (body?.error) {
    const { message } = body.error;
    return error.status >= 500 && body.requestId ? `${message} (${body.requestId})` : message;
  }
  return error.status >= 500
    ? 'The server is not available right now. Try again in a moment.'
    : 'The request was refused.';
}

/** Server-side validation messages, by field. */
export function fieldErrors(error: unknown): Record<string, string> {
  const details =
    error instanceof HttpErrorResponse ? ((error.error as ApiError | null)?.error?.details ?? []) : [];
  return Object.fromEntries(details.map((d) => [d.field, d.message]));
}

/** Convenience only: the server enforces every role again. */
export const requireRole =
  (...roles: Role[]): CanActivateFn =>
  (_, state) => {
    const auth = inject(AuthStore);
    const router = inject(Router);
    if (!auth.user()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    return roles.length === 0 || auth.hasRole(...roles) || router.createUrlTree(['/']);
  };
