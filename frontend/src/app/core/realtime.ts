import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { AuthStore } from './auth.store';
import type { LiveDeviceStatus, LiveIncident, LiveReading } from './models';

/** Live events of the current organization. Follows sign-in, sign-out and the choice of organization by itself. */
@Injectable({ providedIn: 'root' })
export class Realtime {
  private readonly auth = inject(AuthStore);
  private socket: Socket | null = null;

  readonly connected = signal(false);
  readonly readings$ = new Subject<LiveReading[]>();
  readonly deviceStatus$ = new Subject<LiveDeviceStatus>();
  readonly incidents$ = new Subject<LiveIncident>();
  readonly recommendations$ = new Subject<{ zoneId: number }>();
  /** Fires when the connection comes back: screens reload, since events sent in between were missed. */
  readonly resumed$ = new Subject<void>();

  constructor() {
    effect(() => {
      const userId = this.auth.user()?.id;
      const organizationId = this.auth.organization()?.id;
      untracked(() => {
        this.close();
        if (userId) this.open(organizationId);
      });
    });
  }

  private open(organizationId: number | undefined): void {
    let lost = false;
    const socket = io({
      path: '/api/realtime',
      transports: ['websocket', 'polling'],
      // Read at every attempt, so that a reconnection always presents a current token.
      auth: (cb) => cb({ token: this.auth.token(), organizationId }),
    });
    this.socket = socket;
    socket.on('ready', () => {
      this.connected.set(true);
      if (lost) this.resumed$.next();
      lost = false;
    });
    socket.on('readings', (e: LiveReading[]) => this.readings$.next(e));
    socket.on('device.status', (e: LiveDeviceStatus) => this.deviceStatus$.next(e));
    socket.on('incident', (e: LiveIncident) => this.incidents$.next(e));
    socket.on('recommendations', (e: { zoneId: number }) => this.recommendations$.next(e));
    socket.on('disconnect', (reason) => {
      this.connected.set(false);
      lost = true;
      // The server closes the socket when the token expires; Socket.IO does not reconnect by itself in that case.
      if (reason === 'io server disconnect' && this.socket === socket) {
        void this.auth.refresh().then((ok) => ok && this.socket === socket && socket.connect());
      }
    });
  }

  private close(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.connected.set(false);
  }
}
