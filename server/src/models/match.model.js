import mongoose from 'mongoose';

const extrasBreakdownSchema = new mongoose.Schema(
  {
    wides: { type: Number, default: 0 },
    noBalls: { type: Number, default: 0 },
    byes: { type: Number, default: 0 },
    legByes: { type: Number, default: 0 },
  },
  { _id: false }
);

const firstInningsSchema = new mongoose.Schema(
  {
    team: { type: String, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    extras: { type: Number, required: true },
    legalBalls: { type: Number, required: true },
    overs: { type: String, required: true },
    runRate: { type: Number, required: true },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    status: {
      type: String,
      enum: ['upcoming', 'live', 'completed'],
      default: 'live',
    },
    cycle: { type: Number, default: 1, min: 1 },
    oversPerInnings: { type: Number, default: 5, min: 1 },
    teams: {
      home: { type: String, required: true },
      away: { type: String, required: true },
    },
    innings: { type: Number, enum: [1, 2], default: 1 },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, default: 0, min: 0 },
    wickets: { type: Number, default: 0, min: 0, max: 10 },
    extras: { type: Number, default: 0, min: 0 },
    extrasBreakdown: { type: extrasBreakdownSchema, default: () => ({}) },
    legalBalls: { type: Number, default: 0, min: 0 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0, min: 0 },
    target: { type: Number, default: null },
    firstInnings: { type: firstInningsSchema, default: null },
    lastSeq: { type: Number, default: 0, min: 0 },
    lastResult: { type: String, default: null },
    pendingTransition: {
      type: String,
      enum: [null, 'innings2', 'newCycle'],
      default: null,
    },
    battingStats: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    bowlingStats: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    currentBatters: {
      strikerIdx: { type: Number, default: 0 },
      nonStrikerIdx: { type: Number, default: 1 },
      nextBatterIdx: { type: Number, default: 2 },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const MatchModel =
  mongoose.models.Match ?? mongoose.model('Match', matchSchema);
