import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../context/auth-context';

function resolveWebSocketUrl() {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL;
  if (typeof window === 'undefined') return '';
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
  if (apiUrl.startsWith('http')) return new URL(apiUrl).origin;
  return `${window.location.protocol}//${window.location.hostname}:4000`;
}

export function useRealtime() {
  const { user } = useAuth();
  const socketRef = useRef<Socket | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (!user) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setSocket(null);
      setIsConnected(false);
      return;
    }

    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;

    const client = io(resolveWebSocketUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });

    client.on('connect', () => {
      setIsConnected(true);
      const schoolId = localStorage.getItem('schoolId');
      if (schoolId) {
        client.emit('join-school', schoolId);
      }
      client.emit('join-platform');
    });
    client.on('disconnect', () => setIsConnected(false));
    client.on('connect_error', () => setIsConnected(false));

    socketRef.current = client;
    setSocket(client);

    return () => {
      client.disconnect();
      socketRef.current = null;
      setSocket(null);
      setIsConnected(false);
    };
  }, [user]);

  return { socket, isConnected };
}

export function useRealtimeEvent(
  socket: Socket | null,
  event: string,
  callback: (data: any) => void,
) {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!socket) return;

    const handler = (data: any) => callbackRef.current(data);
    socket.on(event, handler);

    return () => {
      socket.off(event, handler);
    };
  }, [socket, event]);
}

