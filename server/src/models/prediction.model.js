import mongoose from 'mongoose';

const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true, min: 1 },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true },
    bucket: {
      type: String,
      enum: ['0-5', '6-10', '11+'],
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'scored'],
      default: 'pending',
    },
    scored: { type: Boolean, default: false, index: true },
    actualRuns: { type: Number, default: null },
    actualBucket: {
      type: String,
      enum: [null, '0-5', '6-10', '11+'],
      default: null,
    },
    pointsAwarded: { type: Number, default: null },
    scoredAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Enforce strictly one prediction per fan per over in a given match cycle & innings
predictionSchema.index(
  { matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 },
  { unique: true }
);

export const PredictionModel =
  mongoose.models.Prediction ?? mongoose.model('Prediction', predictionSchema);
