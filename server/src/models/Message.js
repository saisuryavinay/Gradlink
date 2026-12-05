import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    messageType: {
      type: String,
      enum: ['text', 'file'],
      required: true,
    },
    content: {
      type: String,
      trim: true,
      maxlength: 4000,
      default: '',
    },
    fileUrl: {
      type: String,
      trim: true,
      default: '',
    },
    fileName: {
      type: String,
      trim: true,
      default: '',
    },
    fileSize: {
      type: Number,
      default: 0,
    },
    fileMimeType: {
      type: String,
      trim: true,
      default: '',
    },
    // Internal storage metadata — never exposed in JSON responses or to admin
    storageProvider: {
      type: String,
      enum: ['cloudinary', 'gridfs', ''],
      default: '',
      select: false,
    },
    storageKey: {
      type: String,
      default: '',
      select: false,
    },
    // Client-generated idempotency key to prevent duplicate messages on reconnect
    clientTempId: {
      type: String,
      trim: true,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ conversationId: 1, senderId: 1, readAt: 1 });
messageSchema.index(
  { conversationId: 1, senderId: 1, clientTempId: 1 },
  { unique: true, sparse: true }
);

export default mongoose.model('Message', messageSchema);
