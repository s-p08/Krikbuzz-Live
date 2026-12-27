import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: 500 },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

export const ChatMessageModel =
  mongoose.models.ChatMessage ??
  mongoose.model('ChatMessage', chatMessageSchema);
