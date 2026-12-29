import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, tap } from 'rxjs';
import type {
  AuditLog,
  Colleague,
  Crop,
  Device,
  Farm,
  Incident,
  IncidentDetail,
  IngestionKey,
  Organization,
  Overview,
  Page,
  Reading,
  Recommendation,
  Rejection,
  Rule,
  Trend,
  User,
  WaterReport,
  Zone,
} from './models';

export type Query = Record<string, string | number | boolean | null | undefined>;

export function toParams(query: Query): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== '') params = params.set(key, String(value));
  }
  return params;
}

/** Create, read, update and archive for one collection of the catalogue. */
export class Collection<T> {
  constructor(
    private readonly http: HttpClient,
    private readonly url: string,
  ) {}
  list(query: Query = {}): Observable<Page<T>> {
    return this.http.get<Page<T>>(this.url, { params: toParams({ pageSize: 100, ...query }) });
  }
  get(id: number): Observable<T> {
    return this.http.get<T>(`${this.url}/${id}`);
  }
  create(body: object): Observable<T> {
    return this.http.post<T>(this.url, body);
  }
  update(id: number, body: object): Observable<T> {
    return this.http.patch<T>(`${this.url}/${id}`, body);
  }
  archive(id: number): Observable<T> {
    return this.http.post<T>(`${this.url}/${id}/archive`, {});
  }
  restore(id: number): Observable<T> {
    return this.http.post<T>(`${this.url}/${id}/restore`, {});
  }
}

const V1 = '/api/v1';

/** The only place that knows URLs. */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  readonly organizations = new Collection<Organization>(this.http, `${V1}/organizations`);
  readonly users = new Collection<User>(this.http, `${V1}/users`);
  readonly farms = new Collection<Farm>(this.http, `${V1}/farms`);
  readonly crops = new Collection<Crop>(this.http, `${V1}/crops`);
  readonly zones = new Collection<Zone>(this.http, `${V1}/zones`);
  readonly devices = new Collection<Device>(this.http, `${V1}/devices`);
  readonly rules = new Collection<Rule>(this.http, `${V1}/rules`);

  overview = () => this.http.get<Overview>(`${V1}/analytics/overview`);
  trend = (query: Query) => this.http.get<Trend>(`${V1}/analytics/trends`, { params: toParams(query) });
  water = (query: Query) => this.http.get<WaterReport>(`${V1}/analytics/water`, { params: toParams(query) });

  readings = (query: Query) =>
    this.http.get<Page<Reading>>(`${V1}/telemetry/readings`, { params: toParams(query) });
  rejections = (query: Query) =>
    this.http.get<Page<Rejection>>(`${V1}/telemetry/rejections`, { params: toParams(query) });

  incidents = (query: Query) => this.http.get<Page<Incident>>(`${V1}/incidents`, { params: toParams(query) });
  incident = (id: number) => this.http.get<IncidentDetail>(`${V1}/incidents/${id}`);
  incidentAction = (
    id: number,
    action: 'acknowledge' | 'assign' | 'comments' | 'resolve',
    body: object = {},
  ) => this.http.post<IncidentDetail>(`${V1}/incidents/${id}/${action}`, body);
  colleagues = () => this.http.get<Colleague[]>(`${V1}/users/colleagues`);

  recommendations = (query: Query) =>
    this.http.get<Page<Recommendation>>(`${V1}/recommendations`, { params: toParams(query) });
  refreshRecommendations = () => this.http.post<void>(`${V1}/recommendations/refresh`, {});
  decide = (id: number, decision: 'accepted' | 'dismissed') =>
    this.http.post<Recommendation>(`${V1}/recommendations/${id}/decision`, { decision });

  auditLogs = (query: Query) =>
    this.http.get<Page<AuditLog>>(`${V1}/audit-logs`, { params: toParams(query) });
  keys = () => this.http.get<IngestionKey[]>(`${V1}/ingestion-keys`);
  createKey = (name: string) => this.http.post<IngestionKey>(`${V1}/ingestion-keys`, { name });
  revokeKey = (id: number) => this.http.post<IngestionKey>(`${V1}/ingestion-keys/${id}/revoke`, {});
  changePassword = (body: object) => this.http.post<void>(`${V1}/auth/change-password`, body);

  /** Downloads through HttpClient rather than a plain link, because the request needs the access token. */
  exportCsv(kind: 'readings' | 'incidents' | 'water', query: Query): Observable<Blob> {
    return this.http
      .get(`${V1}/analytics/export/${kind}.csv`, { params: toParams(query), responseType: 'blob' })
      .pipe(
        tap((blob) => {
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = `agrisense-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        }),
      );
  }
}
