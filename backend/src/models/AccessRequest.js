const mongoose = require('mongoose');

const auditTrailSchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: [
        'REQUESTED',
        'APPROVED',
        'DENIED',
        'REVOKED',
        'EXPIRED',
        'ACCESS_USED',
      ],
    },
    actor: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    note: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const accessRequestSchema = new mongoose.Schema(
  {
    requesterEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    resourceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Resource',
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 500,
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 5,
    },
    status: {
      type: String,
      enum: ['pending', 'active', 'denied', 'expired', 'revoked'],
      default: 'pending',
    },
    reviewedBy: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    auditTrail: {
      type: [auditTrailSchema],
      default: [],
    },
  },
  { timestamps: true }
);

accessRequestSchema.index({ requesterEmail: 1, resourceId: 1, status: 1 });
accessRequestSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.model('AccessRequest', accessRequestSchema);
