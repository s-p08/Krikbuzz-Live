import mongoose from 'mongoose';

const scoreSnapshotSchema = new mongoose.Schema(
  {
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    extras: { type: Number, required: true },
    legalBalls: { type: Number, required: true },
    overs: { type: String, required: true },
    runRate: { type: Number, required: true },
  },
  { _id: false }
);

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true, min: 1 },
    cycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true, min: 1 },
    ballInOver: { type: Number, required: true, min: 0, max: 6 },
    overs: { type: String, required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    batter: { type: String, required: true },
    bowler: { type: String, required: true },
    batRuns: { type: Number, required: true, min: 0 },
    extraRuns: { type: Number, required: true, min: 0 },
    totalRuns: { type: Number, required: true, min: 0 },
    extraType: {
      type: String,
      enum: [null, 'wide', 'noball', 'bye', 'legbye'],
      default: null,
    },
    isLegal: { type: Boolean, required: true },
    isWicket: { type: Boolean, required: true, default: false },
    wicketType: { type: String, default: null },
    dismissedBatter: { type: String, default: null },
    event: { type: String, required: true },
    overCompleted: { type: Boolean, required: true, default: false },
    inningsCompleted: { type: Boolean, required: true, default: false },
    matchCompleted: { type: Boolean, required: true, default: false },
    scoreSnapshot: { type: scoreSnapshotSchema, required: true },
    commentary: { type: String, default: null },
    timestamp: { type: Date, required: true, default: Date.now },
  },
  {
    versionKey: false,
  }
);

// Guarantee strictly unique, ordered sequence numbers per match
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

export const BallModel =
  mongoose.models.Ball ?? mongoose.model('Ball', ballSchema);
