import { useEffect, useRef } from 'react';
import { getApiBaseUrl } from './api.js';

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

export interface RealtimeEvent {
  type: 'connected' | 'crud' | 'ping';
  channels?: RealtimeChannel[];
  action?: string;
  method?: string;
  path?: string;
  timestamp: string;
}

type EventListenerFn = (event: RealtimeEvent) => void;

class RealtimeClient {
  private listeners = new Set<EventListenerFn>();
  private ws: WebSocket | null = null;
  private sse: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private connecting = false;
  private wsFailureCount = 0;

  private getWsUrl(): string {
    const apiBase = getApiBaseUrl();
    if (apiBase.startsWith('/')) {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${window.location.host}/ws`;
    }
    try {
      const u = new URL(apiBase);
      const wsProto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${u.host}/ws`;
    } catch {
      return 'ws://localhost:8080/ws';
    }
  }

  private getSseUrl(): string {
    return `${getApiBaseUrl()}/realtime/events`;
  }

  private connect(): void {
    if (typeof window === 'undefined') return;
    if (this.connecting || this.ws?.readyState === WebSocket.OPEN || this.sse?.readyState === EventSource.OPEN) {
      return;
    }

    // If WebSocket failed repeatedly (e.g. restrictive proxy), fall back to SSE EventSource
    if (this.wsFailureCount >= 2 && typeof EventSource !== 'undefined') {
      this.connectSse();
      return;
    }

    this.connecting = true;
    let opened = false;
    try {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        opened = true;
        this.connecting = false;
        this.reconnectAttempt = 0;
        this.wsFailureCount = 0;
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as RealtimeEvent;
          if (parsed && parsed.type === 'crud') {
            this.emit(parsed);
          }
        } catch {
          // ignore non-JSON frames
        }
      };

      ws.onerror = () => {
        if (!opened) {
          this.wsFailureCount += 1;
        }
      };

      ws.onclose = () => {
        this.connecting = false;
        this.ws = null;
        if (!opened) {
          this.wsFailureCount += 1;
        }
        if (this.listeners.size > 0) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.connecting = false;
      this.wsFailureCount += 1;
      this.scheduleReconnect();
    }
  }

  private connectSse(): void {
    if (typeof EventSource === 'undefined') return;
    this.connecting = true;
    try {
      const sse = new EventSource(this.getSseUrl());
      this.sse = sse;

      sse.onopen = () => {
        this.connecting = false;
        this.reconnectAttempt = 0;
      };

      sse.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as RealtimeEvent;
          if (parsed && parsed.type === 'crud') {
            this.emit(parsed);
          }
        } catch {
          // ignore keepalive comments
        }
      };

      sse.onerror = () => {
        this.connecting = false;
        sse.close();
        this.sse = null;
        if (this.listeners.size > 0) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.connecting = false;
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.listeners.size === 0) return;
    const delayMs = Math.min(15000, 1000 * Math.pow(1.6, Math.min(this.reconnectAttempt, 6)));
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.listeners.size > 0) {
        this.connect();
      }
    }, delayMs);
  }

  private emit(event: RealtimeEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch (err) {
        console.error('[Realtime] Listener error:', err);
      }
    }
  }

  public subscribe(fn: EventListenerFn): () => void {
    this.listeners.add(fn);
    this.connect();
    return () => {
      this.listeners.delete(fn);
      if (this.listeners.size === 0) {
        if (this.reconnectTimer !== null) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.ws) {
          this.ws.close();
          this.ws = null;
        }
        if (this.sse) {
          this.sse.close();
          this.sse = null;
        }
      }
    };
  }
}

export const realtimeClient = new RealtimeClient();

/**
 * Automatically invokes `onRefresh` when any backend CRUD operation broadcasts
 * on one of the subscribed `channels`. Debounced cleanly to prevent duplicate bursts.
 */
export function useRealtimeRefresh(
  channels: RealtimeChannel[],
  onRefresh: (event: RealtimeEvent) => void,
  debounceMs: number = 250
): void {
  const callbackRef = useRef(onRefresh);
  callbackRef.current = onRefresh;

  const channelKey = channels.join(',');

  useEffect(() => {
    const channelSet = new Set(channels);
    let timer: number | null = null;

    const unsubscribe = realtimeClient.subscribe((event) => {
      if (event.type !== 'crud') return;
      const evtChannels = event.channels || [];
      const matches =
        channelSet.has('all') ||
        evtChannels.includes('all') ||
        evtChannels.some(c => channelSet.has(c));

      if (!matches) return;

      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        timer = null;
        callbackRef.current(event);
      }, debounceMs);
    });

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      unsubscribe();
    };
  }, [channelKey, debounceMs]);
}
