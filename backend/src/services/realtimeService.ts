import http from 'node:http';
import crypto from 'node:crypto';
import type { Duplex } from 'node:stream';
import type { Request, Response, NextFunction } from 'express';

export type RealtimeChannel =
  | 'complaints'
  | 'assignments'
  | 'workers'
  | 'teams'
  | 'drives'
  | 'problems'
  | 'approvals'
  | 'certificates'
  | 'communities'
  | 'posts'
  | 'feedback'
  | 'evidence'
  | 'attendance'
  | 'support'
  | 'notifications'
  | 'analytics'
  | 'admin'
  | 'all';

export interface RealtimeEventPayload {
  type: 'connected' | 'crud' | 'ping';
  channels?: RealtimeChannel[];
  action?: string;
  method?: string;
  path?: string;
  timestamp: string;
}

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  if (len < 126) {
    const frame = Buffer.allocUnsafe(2 + len);
    frame[0] = 0x80 | opcode;
    frame[1] = len;
    payload.copy(frame, 2);
    return frame;
  }
  if (len < 65536) {
    const frame = Buffer.allocUnsafe(4 + len);
    frame[0] = 0x80 | opcode;
    frame[1] = 126;
    frame.writeUInt16BE(len, 2);
    payload.copy(frame, 4);
    return frame;
  }
  const frame = Buffer.allocUnsafe(10 + len);
  frame[0] = 0x80 | opcode;
  frame[1] = 127;
  frame.writeBigUInt64BE(BigInt(len), 2);
  payload.copy(frame, 10);
  return frame;
}

export class RealtimeService {
  private static wsClients = new Set<Duplex>();
  private static sseClients = new Set<Response>();
  private static heartbeatStarted = false;

  public static attachWebSocketServer(server: http.Server): void {
    server.on('upgrade', (req, socket, _head) => {
      const urlPath = (req.url || '').split('?')[0];
      if (urlPath !== '/ws' && urlPath !== '/api/ws') {
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key || typeof key !== 'string') {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const acceptKey = crypto
        .createHash('sha1')
        .update(key + WS_MAGIC_GUID)
        .digest('base64');

      const responseHeaders = [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '\r\n'
      ].join('\r\n');

      socket.write(responseHeaders);
      if (typeof (socket as any).setNoDelay === 'function') {
        (socket as any).setNoDelay(true);
      }

      this.wsClients.add(socket);

      // Handle minimal incoming control frames (Ping -> Pong, Close -> Destroy)
      socket.on('data', (chunk: Buffer) => {
        if (!chunk || chunk.length < 2) return;
        const opcode = chunk[0] & 0x0f;
        if (opcode === 0x08) {
          // Close frame
          try {
            socket.write(encodeWsFrame(0x08, Buffer.alloc(0)));
          } catch {
            // ignore
          }
          socket.destroy();
        } else if (opcode === 0x09) {
          // Ping -> Pong
          try {
            socket.write(encodeWsFrame(0x0a, Buffer.alloc(0)));
          } catch {
            // ignore
          }
        }
      });

      const cleanup = () => {
        this.wsClients.delete(socket);
      };

      socket.on('close', cleanup);
      socket.on('end', cleanup);
      socket.on('error', cleanup);

      // Send initial welcome frame
      this.sendToWsClient(socket, {
        type: 'connected',
        channels: ['all'],
        timestamp: new Date().toISOString()
      });
    });

    this.ensureHeartbeat();
  }

  public static handleSseConnection(req: Request, res: Response): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    if (typeof (res as any).flushHeaders === 'function') {
      (res as any).flushHeaders();
    }

    RealtimeService.sseClients.add(res);
    RealtimeService.ensureHeartbeat();

    const welcome: RealtimeEventPayload = {
      type: 'connected',
      channels: ['all'],
      timestamp: new Date().toISOString()
    };
    res.write(`data: ${JSON.stringify(welcome)}\n\n`);

    req.on('close', () => {
      RealtimeService.sseClients.delete(res);
    });
  }

  private static sendToWsClient(socket: Duplex, payload: RealtimeEventPayload): void {
    try {
      if (socket.destroyed || !socket.writable) {
        this.wsClients.delete(socket);
        return;
      }
      const buf = Buffer.from(JSON.stringify(payload), 'utf8');
      socket.write(encodeWsFrame(0x01, buf));
    } catch {
      this.wsClients.delete(socket);
    }
  }

  private static ensureHeartbeat(): void {
    if (this.heartbeatStarted) return;
    this.heartbeatStarted = true;
    const timer = setInterval(() => {
      const pingFrame = encodeWsFrame(0x09, Buffer.alloc(0));
      for (const sock of this.wsClients) {
        try {
          if (sock.destroyed || !sock.writable) {
            this.wsClients.delete(sock);
          } else {
            sock.write(pingFrame);
          }
        } catch {
          this.wsClients.delete(sock);
        }
      }
      for (const res of this.sseClients) {
        try {
          if (res.writableEnded || res.destroyed) {
            this.sseClients.delete(res);
          } else {
            res.write(': keepalive\n\n');
          }
        } catch {
          this.sseClients.delete(res);
        }
      }
    }, 25000);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  public static broadcast(
    channels: RealtimeChannel | RealtimeChannel[],
    action: string,
    extra?: { method?: string; path?: string }
  ): void {
    const channelList = Array.isArray(channels) ? channels : [channels];
    const payload: RealtimeEventPayload = {
      type: 'crud',
      channels: channelList,
      action,
      method: extra?.method,
      path: extra?.path,
      timestamp: new Date().toISOString()
    };

    for (const sock of this.wsClients) {
      this.sendToWsClient(sock, payload);
    }

    const sseLine = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of this.sseClients) {
      try {
        if (res.writableEnded || res.destroyed) {
          this.sseClients.delete(res);
        } else {
          res.write(sseLine);
        }
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  public static inferChannelsFromPath(rawPath: string): RealtimeChannel[] {
    const p = rawPath.toLowerCase();
    const channels = new Set<RealtimeChannel>();

    // Ignore read-only / validation / auth utility endpoints that happen to use POST
    if (
      p.includes('/auth/login') ||
      p.includes('/auth/logout') ||
      p.includes('/auth/refresh') ||
      p.includes('/auth/signup/') ||
      p.includes('/auth/forgot-password') ||
      p.includes('/complaints/validate-') ||
      p.includes('/complaints/classify-image') ||
      p.includes('/complaints/check-duplicates') ||
      p.includes('/community-head/ai-suggest-activity') ||
      p.includes('/ward/complaints/preview')
    ) {
      return [];
    }

    if (p.includes('/complaints') || p.includes('/citizen-feedback')) {
      channels.add('complaints');
      channels.add('analytics');
      channels.add('notifications');
      if (p.includes('/feedback') || p.includes('/citizen-feedback')) {
        channels.add('feedback');
      }
      if (
        p.includes('/assign') ||
        p.includes('/verify-evidence') ||
        p.includes('/reject-evidence') ||
        p.includes('/add-evidence') ||
        p.includes('/verify-complete') ||
        p.includes('/reopen') ||
        p.includes('/add-worker') ||
        p.includes('/remove-worker') ||
        p.includes('/geofence-override')
      ) {
        channels.add('assignments');
        channels.add('workers');
        channels.add('teams');
        channels.add('evidence');
        channels.add('attendance');
      }
    }
    if (p.includes('/support/')) {
      channels.add('support');
      channels.add('feedback');
      channels.add('notifications');
    }
    if (p.includes('/assignments') || p.includes('/worker/')) {
      channels.add('assignments');
      channels.add('workers');
      channels.add('teams');
      channels.add('complaints');
      channels.add('evidence');
      channels.add('attendance');
      channels.add('analytics');
      channels.add('notifications');
    }
    if (p.includes('/teams')) {
      channels.add('teams');
      channels.add('workers');
      channels.add('assignments');
      channels.add('attendance');
    }
    if (p.includes('/workers')) {
      channels.add('workers');
      channels.add('teams');
      channels.add('attendance');
      channels.add('admin');
    }
    if (
      p.includes('/drives') ||
      p.includes('/organization-drives') ||
      p.includes('/community-head/') ||
      p.includes('/community/activities') ||
      p.includes('/community/registrations') ||
      p.includes('/community/questions') ||
      p.includes('/activities/')
    ) {
      channels.add('drives');
      channels.add('approvals');
      channels.add('communities');
      channels.add('evidence');
      channels.add('notifications');
      channels.add('analytics');
      if (p.includes('/publish-completion')) {
        channels.add('posts');
      }
    }
    if (p.includes('/approvals') || p.includes('/auth/register-community')) {
      channels.add('approvals');
      channels.add('drives');
      channels.add('communities');
      channels.add('notifications');
    }
    if (p.includes('/community-problems') || p.includes('/ward-problems') || p.includes('/problem-proposals')) {
      channels.add('problems');
      channels.add('approvals');
      channels.add('drives');
      channels.add('notifications');
    }
    if (p.includes('/certificates')) {
      channels.add('certificates');
      channels.add('drives');
      channels.add('notifications');
    }
    if (p.includes('/communities') || p.includes('/recognition-posts') || p.includes('/challenges')) {
      channels.add('communities');
      channels.add('posts');
      channels.add('notifications');
    }
    if (p.includes('/notifications')) {
      channels.add('notifications');
    }
    if (p.includes('/ai-analytics')) {
      channels.add('analytics');
      if (p.includes('/quick-action')) {
        channels.add('problems');
        channels.add('posts');
        channels.add('communities');
        channels.add('assignments');
        channels.add('notifications');
      }
    }
    if (p.includes('/admin/')) {
      channels.add('admin');
      channels.add('analytics');
    }

    if (channels.size === 0) {
      channels.add('all');
    }

    return Array.from(channels);
  }

  public static crudBroadcastMiddleware = (req: Request, res: Response, next: NextFunction): void => {
    const method = req.method.toUpperCase();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      next();
      return;
    }

    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const fullPath = req.originalUrl || req.url || '';
        const channels = RealtimeService.inferChannelsFromPath(fullPath);
        if (channels.length > 0) {
          RealtimeService.broadcast(channels, `${method} ${fullPath.split('?')[0]}`, {
            method,
            path: fullPath.split('?')[0]
          });
        }
      }
    });

    next();
  };
}
