import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';
import { getAccessToken, getSocketOrigin, refreshAccessToken } from '../api/client';
import type { AppNotification } from '../api/types';
import { useAuth } from './AuthContext';

export type SocketConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

interface SocketContextValue {
  socket: Socket | null;
  connectionState: SocketConnectionState;
  reconnectCount: number;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  connectionState: 'disconnected',
  reconnectCount: 0,
});

interface NotificationsQueryCache {
  success: true;
  data: AppNotification[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
    unreadCount: number;
  };
}

export function SocketProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connectionState, setConnectionState] = useState<SocketConnectionState>('disconnected');
  const [reconnectCount, setReconnectCount] = useState(0);
  const connectedOnceRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      connectedOnceRef.current = false;
      setConnectionState('disconnected');
      setSocket(null);
      return;
    }

    setConnectionState('connecting');
    const instance = io(getSocketOrigin(), {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
      auth: (cb) => {
        cb({ token: getAccessToken() ?? '' });
      },
    });

    instance.on('connect', () => {
      setConnectionState('connected');
      if (connectedOnceRef.current) {
        setReconnectCount((c) => c + 1);
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      } else {
        connectedOnceRef.current = true;
      }
    });

    instance.on('disconnect', () => {
      if (connectedOnceRef.current) {
        setConnectionState('reconnecting');
      } else {
        setConnectionState('disconnected');
      }
    });

    instance.on('connect_error', (err: Error) => {
      if (err.message.includes('UNAUTHORIZED')) {
        void (async () => {
          const refreshed = await refreshAccessToken();
          if (refreshed && instance.disconnected) {
            instance.connect();
          }
        })();
      }
      if (connectedOnceRef.current) {
        setConnectionState('reconnecting');
      }
    });

    instance.on('notification:new', (incoming: AppNotification) => {
      queryClient.setQueryData<NotificationsQueryCache>(['notifications'], (prev) => {
        if (!prev) return prev;
        if (prev.data.some((n) => n._id === incoming._id)) {
          return prev;
        }
        return {
          ...prev,
          data: [incoming, ...prev.data],
          pagination: {
            ...prev.pagination,
            total: prev.pagination.total + 1,
            unreadCount: prev.pagination.unreadCount + (incoming.read ? 0 : 1),
          },
        };
      });
    });

    setSocket(instance);

    return () => {
      connectedOnceRef.current = false;
      instance.removeAllListeners();
      instance.disconnect();
      setSocket(null);
      setConnectionState('disconnected');
    };
  }, [isAuthenticated, user?._id, queryClient, user]);

  return (
    <SocketContext.Provider value={{ socket, connectionState, reconnectCount }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket(): SocketContextValue {
  return useContext(SocketContext);
}
