import mongoose from 'mongoose';

const connectionRequestSchema = new mongoose.Schema(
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
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected'],
      default: 'pending',
    },
  },
  { timestamps: true }
);

// Only one connection request record may ever exist for a student-alumni pair
connectionRequestSchema.index({ studentId: 1, alumniId: 1 }, { unique: true });
connectionRequestSchema.index({ alumniId: 1, status: 1, createdAt: -1 });
connectionRequestSchema.index({ studentId: 1, status: 1, createdAt: -1 });

export default mongoose.model('ConnectionRequest', connectionRequestSchema);
