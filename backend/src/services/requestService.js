const AccessRequest = require('../models/AccessRequest');
const Resource = require('../models/Resource');
const { ENVIRONMENT_RISK } = require('../utils/environmentRisk');
const {
  ALLOWED_STATUSES,
  CLOSED_STATUSES,
  RESOURCE_FIELDS,
  buildAuditEntry,
  isValidObjectId,
  parseDuration,
  requestError,
  sanitizeNote,
} = require('../utils/requestUtils');

const EXPIRED_NOTE =
  'Access grant automatically expired after duration elapsed.';

// Run before request reads or state changes so expired grants cannot appear active.
async function expireStaleGrants() {
  const now = new Date();
  return AccessRequest.updateMany(
    { status: 'active', expiresAt: { $lte: now } },
    {
      $set: { status: 'expired' },
      $push: {
        auditTrail: buildAuditEntry('EXPIRED', 'system', EXPIRED_NOTE, now),
      },
    }
  );
}

async function listRequests(status = 'all') {
  await expireStaleGrants();
  if (!ALLOWED_STATUSES.has(status)) {
    throw requestError(400, 'Invalid status filter');
  }

  const filter =
    status === 'all'
      ? {}
      : status === 'closed'
        ? { status: { $in: CLOSED_STATUSES } }
        : { status };

  const [requests, summaries] = await Promise.all([
    AccessRequest.find(filter)
      .populate('resourceId', RESOURCE_FIELDS)
      .sort({ createdAt: -1 }),
    AccessRequest.aggregate([
      {
        $group: {
          _id: null,
          pending: {
            $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] },
          },
          active: {
            $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] },
          },
          closed: {
            $sum: {
              $cond: [{ $in: ['$status', CLOSED_STATUSES] }, 1, 0],
            },
          },
        },
      },
      { $project: { _id: 0, pending: 1, active: 1, closed: 1 } },
    ]),
  ]);
  const summary = summaries[0] || { pending: 0, active: 0, closed: 0 };

  return { requests, summary };
}

async function createRequest(actor, body = {}) {
  await expireStaleGrants();
  if (actor.role !== 'developer') {
    throw requestError(403, 'Only developers can create access requests');
  }
  const actorEmail = actor.email.trim().toLowerCase();
  if (!isValidObjectId(body.resourceId)) {
    throw requestError(400, 'Invalid resourceId');
  }

  const durationMinutes = parseDuration(body.durationMinutes);
  if (durationMinutes === null) {
    throw requestError(400, 'durationMinutes must be a whole integer of at least 5');
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 10) {
    throw requestError(400, 'reason must be at least 10 characters');
  }

  const resource = await Resource.findById(body.resourceId);
  if (!resource) throw requestError(404, 'Resource not found');
  if (durationMinutes > resource.maxDurationMinutes) {
    throw requestError(400, 'durationMinutes exceeds the resource maximum');
  }

  const duplicate = await AccessRequest.exists({
    requesterEmail: actorEmail,
    resourceId: resource._id,
    status: { $in: ['pending', 'active'] },
  });
  if (duplicate) {
    throw requestError(
      409,
      'A pending or active request already exists for this resource'
    );
  }

  const now = new Date();
  const request = await AccessRequest.create({
    requesterEmail: actorEmail,
    resourceId: resource._id,
    reason,
    durationMinutes,
    status: 'pending',
    auditTrail: [buildAuditEntry('REQUESTED', actorEmail, reason, now)],
  });
  await request.populate('resourceId', RESOURCE_FIELDS);
  return { request };
}

async function logRequestAction(id, actor, actionNote) {
  await expireStaleGrants();
  if (actor.role !== 'developer') {
    throw requestError(403, 'Only developers can log access actions');
  }
  if (!isValidObjectId(id)) throw requestError(400, 'Invalid request ID');

  const note = typeof actionNote === 'string' ? actionNote.trim() : '';
  if (note.length < 5 || note.length > 300) {
    throw requestError(400, 'actionNote must be between 5 and 300 characters');
  }

  const actorEmail = actor.email.trim().toLowerCase();
  const existing = await AccessRequest.findById(id);
  if (!existing) throw requestError(404, 'Access request not found');
  if (existing.status !== 'active') {
    throw requestError(409, 'Access request is not active');
  }
  if (existing.requesterEmail !== actorEmail) {
    throw requestError(403, 'You can only log actions for your own access request');
  }

  const now = new Date();
  const request = await AccessRequest.findOneAndUpdate(
    {
      _id: id,
      status: 'active',
      requesterEmail: actorEmail,
      expiresAt: { $gt: now },
    },
    {
      $push: {
        auditTrail: buildAuditEntry('ACCESS_USED', actorEmail, note, now),
      },
    },
    { returnDocument: 'after' }
  );

  if (!request) {
    // The conditional update prevents logging against a grant that expired concurrently.
    await expireStaleGrants();
    const current = await AccessRequest.findById(id);
    if (!current) throw requestError(404, 'Access request not found');
    if (current.status !== 'active') {
      throw requestError(409, 'Access request is not active');
    }
    if (current.requesterEmail !== actorEmail) {
      throw requestError(403, 'You can only log actions for your own access request');
    }
    throw requestError(409, 'Access request is not active');
  }

  await request.populate('resourceId', RESOURCE_FIELDS);
  return { request };
}

async function getAlerts(actor) {
  await expireStaleGrants();
  if (actor.role !== 'approver') throw requestError(403, 'Approver role required');

  const pending = await AccessRequest.find({ status: 'pending' })
    .populate('resourceId', RESOURCE_FIELDS)
    .sort({ createdAt: -1 });
  const pendingCritical = pending.filter((request) =>
    ['high', 'critical'].includes(
      ENVIRONMENT_RISK[request.resourceId?.environment]
    )
  );
  const recentEvents = await AccessRequest.aggregate([
    { $unwind: '$auditTrail' },
    { $sort: { 'auditTrail.timestamp': -1 } },
    { $limit: 10 },
    {
      $lookup: {
        from: Resource.collection.name,
        localField: 'resourceId',
        foreignField: '_id',
        as: 'resource',
      },
    },
    { $unwind: { path: '$resource', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        requestId: { $toString: '$_id' },
        resourceName: { $ifNull: ['$resource.name', null] },
        environment: { $ifNull: ['$resource.environment', null] },
        action: '$auditTrail.action',
        actor: '$auditTrail.actor',
        timestamp: '$auditTrail.timestamp',
        note: '$auditTrail.note',
      },
    },
  ]);
  return { pendingCritical, recentEvents };
}

const TRANSITIONS = {
  approve: {
    role: 'approver',
    from: 'pending',
    to: 'active',
    auditAction: 'APPROVED',
    message: 'pending',
  },
  deny: {
    role: 'approver',
    from: 'pending',
    to: 'denied',
    auditAction: 'DENIED',
    message: 'pending',
  },
  revoke: {
    role: 'approver',
    from: 'active',
    to: 'revoked',
    auditAction: 'REVOKED',
    message: 'active',
  },
};

async function transitionRequest(action, id, actor, note) {
  await expireStaleGrants();
  const transition = TRANSITIONS[action];
  if (actor.role !== transition.role) {
    throw requestError(403, 'Approver role required');
  }
  const actorEmail = actor.email.trim().toLowerCase();
  if (!isValidObjectId(id)) throw requestError(400, 'Invalid request ID');

  const existing = await AccessRequest.findById(id);
  if (!existing) throw requestError(404, 'Access request not found');
  if (existing.status !== transition.from) {
    throw requestError(409, `Access request is not ${transition.message}`);
  }
  if (action === 'approve' && existing.requesterEmail === actorEmail) {
    throw requestError(403, 'You cannot approve your own request');
  }

  const now = new Date();
  const fields = { status: transition.to, reviewedBy: actorEmail };
  if (action === 'approve') {
    fields.approvedAt = now;
    fields.expiresAt = new Date(
      now.getTime() + existing.durationMinutes * 60_000
    );
  } else if (action === 'revoke') {
    fields.expiresAt = now;
  }

  const query = { _id: id, status: transition.from };
  if (action === 'approve') query.requesterEmail = { $ne: actorEmail };
  if (action === 'revoke') query.expiresAt = { $gt: now };

  // The status predicate prevents concurrent reviewers from applying the same transition.
  const request = await AccessRequest.findOneAndUpdate(
    query,
    {
      $set: fields,
      $push: {
        auditTrail: buildAuditEntry(
          transition.auditAction,
          actorEmail,
          sanitizeNote(note),
          now
        ),
      },
    },
    { returnDocument: 'after' }
  );

  if (!request) {
    const current = await AccessRequest.findById(id);
    if (!current) throw requestError(404, 'Access request not found');
    if (action === 'approve' && current.requesterEmail === actorEmail) {
      throw requestError(403, 'You cannot approve your own request');
    }
    throw requestError(409, `Access request is not ${transition.message}`);
  }
  return { request };
}

module.exports = {
  createRequest,
  expireStaleGrants,
  getAlerts,
  listRequests,
  logRequestAction,
  transitionRequest,
};
