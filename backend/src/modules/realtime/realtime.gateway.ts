import { Injectable, Logger } from '@nestjs/common';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Role } from '../../common/enums';
import { resolveScope } from '../../common/request-context';
import { AuthService } from '../auth/auth.service';

/** Events pushed to browsers. Payloads are small; clients refetch over REST when they need more. */
export interface RealtimeEvents {
  readings: { deviceId: number; zoneId: number; metric: string; value: number; recordedAt: string }[];
  'device.status': { deviceId: number; zoneId: number; name: string; status: string; at: string };
  incident: { id: number; type: string; title: string; severity: string; status: string; zoneId: number };
  recommendations: { zoneId: number };
}

const ALL_ORGANIZATIONS = 'org:*';

@Injectable()
@WebSocketGateway({ path: '/api/realtime', cors: false, transports: ['websocket', 'polling'] })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);
  @WebSocketServer() private readonly server?: Server;

  constructor(private readonly auth: AuthService) {}

  /** The room is chosen by the server from the verified token, so a client cannot subscribe to another tenant. */
  async handleConnection(socket: Socket): Promise<void> {
    try {
      const { token, organizationId } = socket.handshake.auth as { token?: string; organizationId?: number };
      const { user, expiresAt } = await this.auth.authenticate(String(token ?? ''));
      const scope = resolveScope(user, organizationId ? String(organizationId) : undefined);
      const room =
        scope.organizationId === null && user.role === Role.PLATFORM_ADMIN
          ? ALL_ORGANIZATIONS
          : `org:${scope.organizationId}`;
      await socket.join(room);
      // A socket never outlives its token: the client reconnects with a fresh one.
      const timer = setTimeout(() => socket.disconnect(true), Math.max(0, expiresAt - Date.now()));
      socket.on('disconnect', () => clearTimeout(timer));
      socket.emit('ready');
    } catch {
      this.logger.debug('Rejected a WebSocket handshake');
      socket.emit('unauthorized');
      socket.disconnect(true);
    }
  }

  emit<K extends keyof RealtimeEvents>(organizationId: number, event: K, payload: RealtimeEvents[K]): void {
    this.server?.to([`org:${organizationId}`, ALL_ORGANIZATIONS]).emit(event, payload);
  }
}
