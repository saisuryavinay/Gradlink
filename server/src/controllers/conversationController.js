import mongoose from 'mongoose';
import path from 'path';
import Conversation from '../models/Conversation.js';
import ConnectionRequest from '../models/ConnectionRequest.js';
import Message from '../models/Message.js';
import {
  getAuthorizedConversation,
  assertCanSendInConversation,
  persistConversationMessage,
  markMessagesAsRead,
} from '../utils/chatHelpers.js';
import { uploadChatFile, streamChatFile } from '../utils/chatStorage.js';
import { isUserOnline, emitMessageToConversation } from '../socket/index.js';

// GET /api/conversations — list accepted conversations for student or alumni
export const getMyConversations = async (req, res, next) => {
  try {
    const isStudent = req.user.role === 'student';
    const query = isStudent ? { studentId: req.user._id } : { alumniId: req.user._id };

    const conversations = await Conversation.find(query)
      .populate('studentId', 'name email avatar department graduationYear')
      .populate('alumniId', 'name avatar currentCompany currentRole department graduationYear')
      .populate('connectionRequestId', 'status')
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .lean();

    const acceptedConvs = conversations.filter(
      (c) => c.connectionRequestId?.status === 'accepted'
    );
    const convIds = acceptedConvs.map((c) => c._id);

    const unreadAgg = convIds.length
      ? await Message.aggregate([
          {
            $match: {
              conversationId: { $in: convIds },
              senderId: { $ne: req.user._id },
              readAt: null,
            },
          },
          { $group: { _id: '$conversationId', count: { $sum: 1 } } },
        ])
      : [];
    const unreadMap = new Map(unreadAgg.map((u) => [u._id.toString(), u.count]));

    const enriched = acceptedConvs.map((c) => {
      const peer = isStudent ? c.alumniId : c.studentId;
      const peerId = peer?._id?.toString() || '';
      return {
        _id: c._id,
        studentId: c.studentId?._id || c.studentId,
        alumniId: c.alumniId?._id || c.alumniId,
        peer,
        peerOnline: isUserOnline(peerId),
        firstMessageSent: c.firstMessageSent,
        lastMessageAt: c.lastMessageAt,
        lastMessagePreview: c.lastMessagePreview,
        unreadCount: unreadMap.get(c._id.toString()) || 0,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    });

    res.json({ conversations: enriched });
  } catch (error) {
    next(error);
  }
};

// GET /api/conversations/:id/messages — paginated message history (participants only)
export const getConversationMessages = async (req, res, next) => {
  try {
    const { conversation, peerId } = await getAuthorizedConversation(req.params.id, req.user);

    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const before = req.query.before;

    const query = { conversationId: conversation._id };
    if (before && !Number.isNaN(new Date(before).getTime())) {
      query.createdAt = { $lt: new Date(before) };
    }

    const total = await Message.countDocuments({ conversationId: conversation._id });
    const skip = before ? 0 : (page - 1) * limit;

    // Fetch newest-first then reverse so UI receives chronological oldest -> newest
    const batch = await Message.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const messages = batch.reverse();
    const hasMore = before ? batch.length === limit : skip + batch.length < total;

    // Mark undelivered peer messages as delivered when fetched
    const undeliveredIds = messages
      .filter((m) => m.senderId.toString() !== req.user._id.toString() && !m.deliveredAt)
      .map((m) => m._id);

    if (undeliveredIds.length > 0) {
      const deliveredAt = new Date();
      await Message.updateMany({ _id: { $in: undeliveredIds } }, { $set: { deliveredAt } });
      for (const m of messages) {
        if (undeliveredIds.some((uid) => uid.equals(m._id))) {
          m.deliveredAt = deliveredAt;
        }
      }
      emitMessageToConversation(conversation, 'message_delivered', {
        conversationId: conversation._id.toString(),
        messageIds: undeliveredIds.map((uid) => uid.toString()),
        deliveredAt,
      });
    }

    res.json({
      messages,
      total,
      hasMore,
      firstMessageSent: conversation.firstMessageSent,
      peerOnline: isUserOnline(peerId),
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/conversations/:id/messages — send a text message (student initiates first)
export const sendTextMessage = async (req, res, next) => {
  try {
    const { content, clientTempId } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ message: 'Message content is required.' });
    }

    const { conversation, peerId } = await getAuthorizedConversation(req.params.id, req.user);
    const { message, deduplicated } = await persistConversationMessage({
      conversation,
      user: req.user,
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

    res.status(deduplicated ? 200 : 201).json({ message, deduplicated });
  } catch (error) {
    next(error);
  }
};

// POST /api/conversations/:id/read — mark unread peer messages as read
export const markConversationRead = async (req, res, next) => {
  try {
    const { conversation } = await getAuthorizedConversation(req.params.id, req.user);
    const { messageIds, readAt } = await markMessagesAsRead(conversation._id, req.user._id);

    if (messageIds.length > 0) {
      emitMessageToConversation(conversation, 'message_read', {
        conversationId: conversation._id.toString(),
        readerId: req.user._id.toString(),
        messageIds,
        readAt,
      });
    }

    res.json({ updatedCount: messageIds.length, messageIds, readAt });
  } catch (error) {
    next(error);
  }
};

// POST /api/conversations/:id/attachments — upload PDF/doc/image attachment (participants only)
export const uploadConversationAttachment = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No attachment file uploaded.' });
    }

    const { conversation, peerId } = await getAuthorizedConversation(req.params.id, req.user);
    // Enforce student-first-message rule BEFORE uploading to cloud storage
    assertCanSendInConversation(conversation, req.user);

    const { storageProvider, storageKey } = await uploadChatFile(
      req.file,
      conversation._id.toString(),
      req.user._id.toString()
    );

    const messageId = new mongoose.Types.ObjectId();
    const convId = conversation._id.toString();
    const fileUrl = `/api/conversations/${convId}/attachments/${messageId.toString()}/download`;

    const { message } = await persistConversationMessage({
      messageId,
      conversation,
      user: req.user,
      peerId,
      messageType: 'file',
      content: req.body.content ? String(req.body.content) : '',
      fileUrl,
      fileName: path.basename(req.file.originalname),
      fileSize: req.file.size,
      fileMimeType: req.file.mimetype,
      storageProvider,
      storageKey,
      clientTempId: req.body.clientTempId,
      peerIsOnline: isUserOnline(peerId),
    });

    emitMessageToConversation(conversation, 'receive_message', {
      conversationId: convId,
      message,
    });

    res.status(201).json({ message });
  } catch (error) {
    next(error);
  }
};

// GET /api/conversations/:id/attachments/:messageId/download — participant-only file download
export const downloadConversationAttachment = async (req, res, next) => {
  try {
    const { conversation } = await getAuthorizedConversation(req.params.id, req.user);

    if (!mongoose.Types.ObjectId.isValid(req.params.messageId)) {
      return res.status(400).json({ message: 'Invalid message ID.' });
    }

    const message = await Message.findOne({
      _id: req.params.messageId,
      conversationId: conversation._id,
      messageType: 'file',
    }).select('+storageProvider +storageKey');

    if (!message) {
      return res.status(404).json({ message: 'Attachment not found.' });
    }

    return await streamChatFile(message, res, next);
  } catch (error) {
    next(error);
  }
};
