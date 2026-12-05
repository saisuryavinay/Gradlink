import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    alumniId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    connectionRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ConnectionRequest',
      required: true,
      unique: true,
    },
    firstMessageSent: {
      type: Boolean,
      default: false,
    },
    lastMessageAt: {
      type: Date,
      default: null,
    },
    lastMessagePreview: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
  },
  { timestamps: true }
);

// One conversation per accepted student-alumni pair
conversationSchema.index({ studentId: 1, alumniId: 1 }, { unique: true });
conversationSchema.index({ studentId: 1, lastMessageAt: -1 });
conversationSchema.index({ alumniId: 1, lastMessageAt: -1 });

export default mongoose.model('Conversation', conversationSchema);
