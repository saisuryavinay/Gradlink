import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { conversationsApi, getSocketBaseUrl } from '../services/api';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState(new Set());
  const [unreadTotal, setUnreadTotal] = useState(0);
  const activeConversationRef = useRef(null);

  const refreshUnreadCount = useCallback(async () => {
    if (!user || !['student', 'alumni'].includes(user.role)) {
      setUnreadTotal(0);
      return;
    }
    try {
      const res = await conversationsApi.getAll();
      const total = (res.data.conversations || []).reduce(
        (sum, c) => sum + (c.unreadCount || 0),
        0
      );
      setUnreadTotal(total);
    } catch {
      // silent — avoid interrupting user on transient network failure
    }
  }, [user]);

  useEffect(() => {
    const token = localStorage.getItem('gradlink_token');
    if (!user || !token || !['student', 'alumni'].includes(user.role)) {
      setSocket(null);
      setConnected(false);
      setOnlineUserIds(new Set());
      setUnreadTotal(0);
      return;
    }

    refreshUnreadCount();

    const s = io(getSocketBaseUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });

    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));

    s.on('presence_sync', ({ onlineUserIds: ids } = {}) => {
      setOnlineUserIds(new Set(ids || []));
    });

    s.on('user_online', ({ userId } = {}) => {
      if (!userId) return;
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        next.add(userId);
        return next;
      });
    });

    s.on('user_offline', ({ userId } = {}) => {
      if (!userId) return;
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
    });

    s.on('receive_message', ({ conversationId, message } = {}) => {
      if (!message) return;
      const isFromPeer = message.senderId?.toString() !== user._id?.toString();
      if (isFromPeer && activeConversationRef.current !== conversationId) {
        setUnreadTotal((prev) => prev + 1);
      }
    });

    s.on('message_read', () => {
      refreshUnreadCount();
    });

    setSocket(s);

    return () => {
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [user?._id, user?.role, refreshUnreadCount]);

  const isUserOnline = useCallback(
    (userId) => Boolean(userId && onlineUserIds.has(userId.toString())),
    [onlineUserIds]
  );

  const setActiveConversationId = useCallback((convId) => {
    activeConversationRef.current = convId;
  }, []);

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        onlineUserIds,
        isUserOnline,
        unreadTotal,
        refreshUnreadCount,
        setActiveConversationId,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export const useSocket = () => {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used inside SocketProvider');
  return ctx;
};
