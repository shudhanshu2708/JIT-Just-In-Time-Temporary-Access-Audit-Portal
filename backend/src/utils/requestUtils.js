const mongoose = require('mongoose');

const ALLOWED_STATUSES = new Set([
  'all',
  'pending',
  'active',
  'denied',
  'expired',
  'revoked',
  'closed',
]);
const CLOSED_STATUSES = ['denied', 'expired', 'revoked'];
const RESOURCE_FIELDS = 'name environment maxDurationMinutes description';

class RequestError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function isValidObjectId(value) {
  return mongoose.isObjectIdOrHexString(value);
}

function parseDuration(value) {
  const isInteger =
    (typeof value === 'number' && Number.isSafeInteger(value)) ||
    (typeof value === 'string' &&
      /^\d+$/.test(value) &&
      Number.isSafeInteger(Number(value)));
  const duration = Number(value);
  return isInteger && duration >= 5 ? duration : null;
}

function buildAuditEntry(action, actor, note, timestamp = new Date()) {
  return { action, actor, timestamp, note };
}

function sanitizeNote(note) {
  return typeof note === 'string' ? note.trim().slice(0, 300) : '';
}

function requestError(statusCode, message) {
  return new RequestError(statusCode, message);
}

module.exports = {
  ALLOWED_STATUSES,
  CLOSED_STATUSES,
  RESOURCE_FIELDS,
  buildAuditEntry,
  isValidObjectId,
  parseDuration,
  requestError,
  sanitizeNote,
};
