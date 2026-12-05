import mongoose from 'mongoose';
import Conversation from '../models/Conversation.js';
import ConnectionRequest from '../models/ConnectionRequest.js';
import Message from '../models/Message.js';

/**
 * Verifies that `user` (must be student or alumni) is an authorized participant
 * of `conversationId` and that the underlying ConnectionRequest is accepted.
 */
export async function getAuthorizedConversation(conversationId, user) {
  if (!user || !['student', 'alumni'].includes(user.role)) {
    throw Object.assign(new Error('Access denied.'), { statusCode: 403 });
  }
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw Object.assign(new Error('Invalid conversation ID.'), { statusCode: 400 });
  }

  const conversation = await Conversation.findById(conversationId);
  if (!conversation) {
    throw Object.assign(new Error('Conversation not found.'), { statusCode: 404 });
  }

  const isStudentParticipant = conversation.studentId.equals(user._id);
  const isAlumniParticipant = conversation.alumniId.equals(user._id);
  if (!isStudentParticipant && !isAlumniParticipant) {
    throw Object.assign(new Error('You are not a participant in this conversation.'), { statusCode: 403 });
  }

  const connReq = await ConnectionRequest.findById(conversation.connectionRequestId);
  if (!connReq || connReq.status !== 'accepted') {
    throw Object.assign(new Error('Chat is only available for accepted connections.'), { statusCode: 403 });
  }

  const peerId = isStudentParticipant ? conversation.alumniId : conversation.studentId;
  return { conversation, peerId, isStudentParticipant };
}

/**
 * Enforces the rule that only the student may send the first message in a conversation.
 */
export function assertCanSendInConversation(conversation, user) {
  if (!conversation.firstMessageSent && user.role !== 'student') {
    throw Object.assign(
      new Error('Waiting for the student to send the first message before you can reply.'),
      { statusCode: 403 }
    );
  }
}

/**
 * Persists a text or file message (with optional clientTempId deduplication) and
 * updates conversation metadata.
 */
export async function persistConversationMessage({
  messageId,
  conversation,
  user,
  peerId,
  messageType,
  content = '',
  fileUrl = '',
  fileName = '',
  fileSize = 0,
  fileMimeType = '',
  storageProvider = '',
  storageKey = '',
  clientTempId,
  peerIsOnline = false,
}) {
  assertCanSendInConversation(conversation, user);

  if (clientTempId) {
    const existing = await Message.findOne({
      conversationId: conversation._id,
      senderId: user._id,
      clientTempId: String(clientTempId),
    });
    if (existing) {
      return { message: existing, deduplicated: true };
    }
  }

  const now = new Date();
  let message;
  try {
    message = await Message.create({
      ...(messageId ? { _id: messageId } : {}),
      conversationId: conversation._id,
      senderId: user._id,
      messageType,
      content: content.trim(),
      fileUrl,
      fileName,
      fileSize,
      fileMimeType,
      storageProvider,
      storageKey,
      clientTempId: clientTempId ? String(clientTempId) : undefined,
      deliveredAt: peerIsOnline ? now : null,
    });
  } catch (err) {
    if (err.code === 11000 && clientTempId) {
      const existing = await Message.findOne({
        conversationId: conversation._id,
        senderId: user._id,
        clientTempId: String(clientTempId),
      });
      if (existing) return { message: existing, deduplicated: true };
    }
    throw err;
  }

  const preview =
    messageType === 'file'
      ? `Attachment: ${fileName}`.slice(0, 200)
      : content.trim().slice(0, 200);

  await Conversation.findByIdAndUpdate(conversation._id, {
    $set: {
      firstMessageSent: true,
      lastMessageAt: message.createdAt,
      lastMessagePreview: preview,
    },
  });

  // Return sanitized object (strip internal storageProvider/storageKey)
  const sanitized = await Message.findById(message._id).lean();
  return { message: sanitized, deduplicated: false };
}

/**
 * Marks all unread peer messages in a conversation as read.
 */
export async function markMessagesAsRead(conversationId, readerId) {
  const unread = await Message.find({
    conversationId,
    senderId: { $ne: readerId },
    readAt: null,
  }).select('_id deliveredAt');

  if (!unread.length) return { messageIds: [], readAt: null };

  const now = new Date();
  const ids = unread.map((m) => m._id);

  await Message.updateMany(
    { _id: { $in: ids } },
    [
      {
        $set: {
          readAt: now,
          deliveredAt: { $ifNull: ['$deliveredAt', now] },
        },
      },
    ]
  );

  return { messageIds: ids.map((id) => id.toString()), readAt: now };
}
