import { useCallback, useEffect, useRef, useState } from 'react';
import type { AlbumSpread, CollaboratorPresence, ThemeCategory } from '../types/studio';

export interface PhotoshopReturnEvent {
  jobId: string;
  fileName: string;
  targetType: 'spread' | 'photo';
  spreadId: string;
  elementId: string | null;
}

interface UseCollaborationOptions {
  roomId: string;
  userName: string;
  activeSpreadId: string;
  onRemoteSpreadsUpdate: (spreads: AlbumSpread[], themeId?: ThemeCategory) => void;
  onPhotoshopReturn?: (event: PhotoshopReturnEvent) => void;
}

const COLLAB_COLORS = ['#E5A93C', '#38BDF8', '#34D399', '#F472B6', '#A78BFA'];

export function useCollaboration({
  roomId,
  userName,
  activeSpreadId,
  onRemoteSpreadsUpdate,
  onPhotoshopReturn,
}: UseCollaborationOptions) {
  const [connected, setConnected] = useState(false);
  const [peers, setPeers] = useState<CollaboratorPresence[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const clientIdRef = useRef<string>(`studio-${Math.random().toString(36).slice(2, 9)}`);
  const colorRef = useRef<string>(
    COLLAB_COLORS[Math.floor(Math.random() * COLLAB_COLORS.length)]
  );
  const lastCursorSentRef = useRef<number>(0);
  const callbackRef = useRef(onRemoteSpreadsUpdate);
  callbackRef.current = onRemoteSpreadsUpdate;
  const psReturnRef = useRef(onPhotoshopReturn);
  psReturnRef.current = onPhotoshopReturn;

  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        return;
      }
      wsRef.current = socket;

      socket.onopen = () => {
        setConnected(true);
        socket.send(
          JSON.stringify({
            type: 'room:join',
            roomId,
            clientId: clientIdRef.current,
            name: userName,
            color: colorRef.current,
            spreadId: activeSpreadId,
          })
        );
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          if (msg.type === 'presence:list' && Array.isArray(msg.users)) {
            const others = (msg.users as CollaboratorPresence[]).filter(
              (u) => u.clientId !== clientIdRef.current
            );
            setPeers(others);
          } else if (msg.type === 'cursor:update') {
            const incoming = msg as unknown as CollaboratorPresence;
            if (incoming.clientId === clientIdRef.current) return;
            setPeers((prev) => {
              const exists = prev.some((p) => p.clientId === incoming.clientId);
              if (!exists) return [...prev, { ...incoming, lastSeen: Date.now() }];
              return prev.map((p) =>
                p.clientId === incoming.clientId
                  ? { ...p, ...incoming, lastSeen: Date.now() }
                  : p
              );
            });
          } else if (
            msg.type === 'spread:update' &&
            msg.clientId !== clientIdRef.current &&
            Array.isArray(msg.spreads)
          ) {
            callbackRef.current(
              msg.spreads as AlbumSpread[],
              msg.themeId as ThemeCategory | undefined
            );
          } else if (msg.type === 'photoshop:returned' && psReturnRef.current) {
            psReturnRef.current({
              jobId: String(msg.jobId || ''),
              fileName: String(msg.fileName || 'Edited.psd'),
              targetType: msg.targetType === 'photo' ? 'photo' : 'spread',
              spreadId: String(msg.spreadId || ''),
              elementId: msg.elementId ? String(msg.elementId) : null,
            });
          }
        } catch {
          // ignore malformed messages
        }
      };

      socket.onclose = () => {
        setConnected(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [roomId, userName]);

  const sendCursor = useCallback(
    (x: number, y: number, spreadId: string, activeElementId: string | null) => {
      const now = Date.now();
      if (now - lastCursorSentRef.current < 60) return;
      lastCursorSentRef.current = now;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'cursor:move',
            x,
            y,
            spreadId,
            activeElementId,
          })
        );
      }
    },
    []
  );

  const broadcastSpreads = useCallback((spreads: AlbumSpread[], themeId: ThemeCategory) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'spread:update',
          spreads,
          themeId,
        })
      );
    }
  }, []);

  return {
    connected,
    peers,
    clientId: clientIdRef.current,
    sendCursor,
    broadcastSpreads,
  };
}
