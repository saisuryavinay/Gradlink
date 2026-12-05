import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import ConnectionRequest from '../models/ConnectionRequest.js';
import Message from '../models/Message.js';
import {
  getAuthorizedConversation,
  persistConversationMessage,
  markMessagesAsRead,
} from '../utils/chatHelpers.js';

let ioInstance = null;
// Map<userIdString, Set<socketId>>
const onlineUsers = new Map();

export function isUserOnline(userId) {
  const key = userId?.toString();
  return Boolean(key && onlineUsers.get(key)?.size > 0);
}

export function getOnlineUserIds() {
  return [...onlineUsers.keys()];
}

export function getIO() {
  return ioInstance;
}

export function emitMessageToConversation(conversation, event, payload) {
  if (!ioInstance || !conversation) return;
  const convId = conversation._id.toString();
  const studentId = conversation.studentId.toString();
  const alumniId = conversation.alumniId.toString();

  ioInstance
    .to(`conv:${convId}`)
    .to(`user:${studentId}`)
    .to(`user:${alumniId}`)
    .emit(event, payload);
}

async function getAcceptedPeerIds(user) {
  const filter =
    user.role === 'student'
      ? { studentId: user._id, status: 'accepted' }
      : { alumniId: user._id, status: 'accepted' };
  const conns = await ConnectionRequest.find(filter).select('studentId alumniId').lean();
  return conns.map((c) =>
    (user.role === 'student' ? c.alumniId : c.studentId).toString()
  );
}

export function initSocketIO(httpServer, allowedOrigins = []) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error(`Socket CORS: Origin ${origin} not allowed.`));
        }
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  // Authenticate every socket handshake via JWT
  ioInstance.use(async (socket, next) => {
    try {
      const rawAuth =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization ||
        '';
      const token = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7) : rawAuth;

      if (!token) {
        return next(new Error('Authentication required.'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('name email role avatar isActive isVerified');
      if (!user || !user.isActive || !user.isVerified) {
        return next(new Error('Invalid or inactive account.'));
      }

      // Admin cannot join private Socket.IO conversation rooms or participate in chat
      if (!['student', 'alumni'].includes(user.role)) {
        return next(new Error('Private messaging sockets are restricted to students and alumni.'));
      }

      socket.user = user;
      next();
    } catch {
      next(new Error('Invalid or expired authentication token.'));
    }
  });

  ioInstance.on('connection', async (socket) => {
    const userId = socket.user._id.toString();
    socket.join(`user:${userId}`);

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }
    const socketsSet = onlineUsers.get(userId);
    const becameOnline = socketsSet.size === 0;
    socketsSet.add(socket.id);

    // Notify connected peers only (never broadcast globally to unrelated/admin sockets)
    let peerIds = [];
    try {
      peerIds = await getAcceptedPeerIds(socket.user);
      const onlinePeers = peerIds.filter((pid) => isUserOnline(pid));
      socket.emit('presence_sync', { onlineUserIds: onlinePeers });

      if (becameOnline && peerIds.length > 0) {
        for (const pid of peerIds) {
          ioInstance.to(`user:${pid}`).emit('user_online', { userId });
        }
      }
    } catch {
      // Presence sync failure should not drop socket connection
    }

    socket.on('join_conversation', async ({ conversationId } = {}, ack) => {
      try {
        const { conversation, peerId } = await getAuthorizedConversation(conversationId, socket.user);
        const room = `conv:${conversation._id.toString()}`;
        socket.join(room);

        // Mark undelivered peer messages as delivered now that this user is active
        const undelivered = await Message.find({
          conversationId: conversation._id,
          senderId: { $ne: socket.user._id },
          deliveredAt: null,
        }).select('_id');

        if (undelivered.length > 0) {
          const deliveredAt = new Date();
          const ids = undelivered.map((m) => m._id);
          await Message.updateMany({ _id: { $in: ids } }, { $set: { deliveredAt } });
          emitMessageToConversation(conversation, 'message_delivered', {
            conversationId: conversation._id.toString(),
            messageIds: ids.map((id) => id.toString()),
            deliveredAt,
          });
        }

        ack?.({
          ok: true,
          conversationId: conversation._id.toString(),
          peerOnline: isUserOnline(peerId),
        });
      } catch (err) {
        ack?.({ ok: false, message: err.message });
      }
    });

    socket.on('send_message', async ({ conversationId, content, clientTempId } = {}, ack) => {
      try {
        if (!content || !String(content).trim()) {
          return ack?.({ ok: false, message: 'Message content cannot be empty.' });
        }

        const { conversation, peerId } = await getAuthorizedConversation(conversationId, socket.user);
        const { message, deduplicated } = await persistConversationMessage({
          conversation,
          user: socket.user,
          peerId,
          messageType: 'text',
          content: String(content),
          clientTempId,
          peerIsOnline: isUserOnline(peerId),
        });

        if (!deduplicated) {
          emitMessageToConversation(conversation, 'receive_message', {
            conversationId: conversation._id.toString(),
            message,
          });
        }

        ack?.({ ok: true, message });
      } catch (err) {
        ack?.({ ok: false, message: err.message });
      }
    });

    socket.on('message_delivered', async ({ conversationId, messageId } = {}, ack) => {
      try {
        const { conversation } = await getAuthorizedConversation(conversationId, socket.user);
        const query = {
          conversationId: conversation._id,
          senderId: { $ne: socket.user._id },
          deliveredAt: null,
        };
        if (messageId) query._id = messageId;

        const targets = await Message.find(query).select('_id');
        if (targets.length > 0) {
          const deliveredAt = new Date();
          const ids = targets.map((m) => m._id);
          await Message.updateMany({ _id: { $in: ids } }, { $set: { deliveredAt } });
          emitMessageToConversation(conversation, 'message_delivered', {
            conversationId: conversation._id.toString(),
            messageIds: ids.map((id) => id.toString()),
            deliveredAt,
          });
        }
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, message: err.message });
      }
    });

    socket.on('message_read', async ({ conversationId } = {}, ack) => {
      try {
        const { conversation } = await getAuthorizedConversation(conversationId, socket.user);
        const { messageIds, readAt } = await markMessagesAsRead(conversation._id, socket.user._id);
        if (messageIds.length > 0) {
          emitMessageToConversation(conversation, 'message_read', {
            conversationId: conversation._id.toString(),
            readerId: userId,
            messageIds,
            readAt,
          });
        }
        ack?.({ ok: true, messageIds, readAt });
      } catch (err) {
        ack?.({ ok: false, message: err.message });
      }
    });

    socket.on('disconnect', async () => {
      const set = onlineUsers.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          onlineUsers.delete(userId);
          try {
            const currentPeers = await getAcceptedPeerIds(socket.user);
            for (const pid of currentPeers) {
              ioInstance.to(`user:${pid}`).emit('user_offline', { userId });
            }
          } catch {
            // ignore disconnect broadcast error
          }
        }
      }
    });
  });

  return ioInstance;
}
