const mongoose = require('mongoose');

const resourceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    environment: {
      type: String,
      required: true,
      enum: ['dev', 'staging', 'prod'],
    },
    maxDurationMinutes: {
      type: Number,
      required: true,
      min: 5,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Resource', resourceSchema);
