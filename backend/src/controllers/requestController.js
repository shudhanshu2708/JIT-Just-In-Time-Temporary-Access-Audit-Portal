const mongoose = require('mongoose');
const AccessRequest = require('../models/AccessRequest');
const Resource = require('../models/Resource');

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
const EXPIRED_NOTE =
  'Access grant automatically expired after duration elapsed.';

async function expireStaleGrants() {
  const now = new Date();
  return AccessRequest.updateMany(
    { status: 'active', expiresAt: { $lte: now } },
    {
      $set: { status: 'expired' },
      $push: {
        auditTrail: {
          action: 'EXPIRED',
          actor: 'system',
          timestamp: now,
          note: EXPIRED_NOTE,
        },
      },
    }
  );
}

function isValidObjectId(id) {
  return mongoose.isObjectIdOrHexString(id);
}

function sanitizeNote(note) {
  return typeof note === 'string' ? note.trim().slice(0, 300) : '';
}

function sendError(res, status, message) {
  return res.status(status).json({ error: message });
}

async function findTransitionTarget(res, id, expectedStatus) {
  const request = await AccessRequest.findById(id);
  if (!request) {
    sendError(res, 404, 'Access request not found');
    return null;
  }

  sendError(res, 409, `Access request is not ${expectedStatus}`);
  return null;
}

async function listRequests(req, res, next) {
  try {
    await expireStaleGrants();

    const status = req.query.status === undefined ? 'all' : req.query.status;
    if (typeof status !== 'string' || !ALLOWED_STATUSES.has(status)) {
      return sendError(res, 400, 'Invalid status filter');
    }

    const filter =
      status === 'all'
        ? {}
        : status === 'closed'
          ? { status: { $in: CLOSED_STATUSES } }
          : { status };

    const [requests, summaryResult] = await Promise.all([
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

    return res.json({
      requests,
      summary: summaryResult[0] || { pending: 0, active: 0, closed: 0 },
    });
  } catch (err) {
    return next(err);
  }
}

async function createRequest(req, res, next) {
  try {
    await expireStaleGrants();

    if (req.actor.role !== 'developer') {
      return sendError(
        res,
        403,
        'Only developers can create access requests'
      );
    }

    const body = req.body || {};
    const { resourceId } = body;
    if (!isValidObjectId(resourceId)) {
      return sendError(res, 400, 'Invalid resourceId');
    }

    const rawDuration = body.durationMinutes;
    const durationIsValid =
      (typeof rawDuration === 'number' && Number.isSafeInteger(rawDuration)) ||
      (typeof rawDuration === 'string' &&
        /^\d+$/.test(rawDuration) &&
        Number.isSafeInteger(Number(rawDuration)));
    if (!durationIsValid || Number(rawDuration) < 5) {
      return sendError(res, 400, 'durationMinutes must be a whole integer of at least 5');
    }
    const durationMinutes = Number(rawDuration);

    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 10) {
      return sendError(res, 400, 'reason must be at least 10 characters');
    }

    const resource = await Resource.findById(resourceId);
    if (!resource) {
      return sendError(res, 404, 'Resource not found');
    }
    if (durationMinutes > resource.maxDurationMinutes) {
      return sendError(
        res,
        400,
        'durationMinutes exceeds the resource maximum'
      );
    }

    const duplicate = await AccessRequest.exists({
      requesterEmail: req.actor.email,
      resourceId: resource._id,
      status: { $in: ['pending', 'active'] },
    });
    if (duplicate) {
      return sendError(
        res,
        409,
        'A pending or active request already exists for this resource'
      );
    }

    const now = new Date();
    const request = await AccessRequest.create({
      requesterEmail: req.actor.email,
      resourceId: resource._id,
      reason,
      durationMinutes,
      status: 'pending',
      auditTrail: [
        {
          action: 'REQUESTED',
          actor: req.actor.email,
          timestamp: now,
          note: reason,
        },
      ],
    });

    await request.populate('resourceId', RESOURCE_FIELDS);
    return res.status(201).json({ request });
  } catch (err) {
    return next(err);
  }
}

async function logRequestAction(req, res, next) {
  try {
    await expireStaleGrants();

    if (req.actor.role !== 'developer') {
      return sendError(res, 403, 'Only developers can log access actions');
    }

    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return sendError(res, 400, 'Invalid request ID');
    }

    const actionNote =
      typeof req.body?.actionNote === 'string'
        ? req.body.actionNote.trim()
        : '';
    if (actionNote.length < 5 || actionNote.length > 300) {
      return sendError(
        res,
        400,
        'actionNote must be between 5 and 300 characters'
      );
    }

    const actorEmail = req.actor.email.toLowerCase();
    const existing = await AccessRequest.findById(id);
    if (!existing) {
      return sendError(res, 404, 'Access request not found');
    }
    if (existing.status !== 'active') {
      return sendError(res, 409, 'Access request is not active');
    }
    if (existing.requesterEmail !== actorEmail) {
      return sendError(
        res,
        403,
        'You can only log actions for your own access request'
      );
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
          auditTrail: {
            action: 'ACCESS_USED',
            actor: req.actor.email,
            timestamp: now,
            note: actionNote,
          },
        },
      },
      { returnDocument: 'after' }
    );

    if (!request) {
      await expireStaleGrants();
      const current = await AccessRequest.findById(id);
      if (!current) {
        return sendError(res, 404, 'Access request not found');
      }
      if (current.status !== 'active') {
        return sendError(res, 409, 'Access request is not active');
      }
      if (current.requesterEmail !== actorEmail) {
        return sendError(
          res,
          403,
          'You can only log actions for your own access request'
        );
      }
      return sendError(res, 409, 'Access request is not active');
    }

    await request.populate('resourceId', RESOURCE_FIELDS);
    return res.json({ request });
  } catch (err) {
    return next(err);
  }
}

async function listAlerts(req, res, next) {
  try {
    await expireStaleGrants();

    if (req.actor.role !== 'approver') {
      return sendError(res, 403, 'Approver role required');
    }

    const pendingRequests = await AccessRequest.find({ status: 'pending' })
      .populate('resourceId', RESOURCE_FIELDS)
      .sort({ createdAt: -1 });
    const pendingCritical = pendingRequests.filter((request) =>
      ['prod', 'staging'].includes(request.resourceId?.environment)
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
      {
        $unwind: {
          path: '$resource',
          preserveNullAndEmptyArrays: true,
        },
      },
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

    return res.json({ pendingCritical, recentEvents });
  } catch (err) {
    return next(err);
  }
}

async function approveRequest(req, res, next) {
  try {
    await expireStaleGrants();

    if (req.actor.role !== 'approver') {
      return sendError(res, 403, 'Approver role required');
    }
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return sendError(res, 400, 'Invalid request ID');
    }

    const existing = await AccessRequest.findById(id);
    if (!existing) {
      return sendError(res, 404, 'Access request not found');
    }
    if (existing.status !== 'pending') {
      return sendError(res, 409, 'Access request is not pending');
    }
    if (existing.requesterEmail === req.actor.email) {
      return sendError(res, 403, 'You cannot approve your own request');
    }

    const now = new Date();
    const request = await AccessRequest.findOneAndUpdate(
      {
        _id: id,
        status: 'pending',
        requesterEmail: { $ne: req.actor.email },
      },
      {
        $set: {
          status: 'active',
          reviewedBy: req.actor.email,
          approvedAt: now,
          expiresAt: new Date(
            now.getTime() + existing.durationMinutes * 60_000
          ),
        },
        $push: {
          auditTrail: {
            action: 'APPROVED',
            actor: req.actor.email,
            timestamp: now,
            note: sanitizeNote(req.body && req.body.note),
          },
        },
      },
      { returnDocument: 'after' }
    );

    if (!request) {
      const current = await AccessRequest.findById(id);
      if (!current) {
        return sendError(res, 404, 'Access request not found');
      }
      if (current.requesterEmail === req.actor.email) {
        return sendError(res, 403, 'You cannot approve your own request');
      }
      return sendError(res, 409, 'Access request is not pending');
    }

    return res.json({ request });
  } catch (err) {
    return next(err);
  }
}

async function denyRequest(req, res, next) {
  try {
    await expireStaleGrants();

    if (req.actor.role !== 'approver') {
      return sendError(res, 403, 'Approver role required');
    }
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return sendError(res, 400, 'Invalid request ID');
    }

    const request = await AccessRequest.findOneAndUpdate(
      { _id: id, status: 'pending' },
      {
        $set: { status: 'denied', reviewedBy: req.actor.email },
        $push: {
          auditTrail: {
            action: 'DENIED',
            actor: req.actor.email,
            timestamp: new Date(),
            note: sanitizeNote(req.body && req.body.note),
          },
        },
      },
      { returnDocument: 'after' }
    );

    if (!request) {
      await findTransitionTarget(res, id, 'pending');
      return;
    }
    return res.json({ request });
  } catch (err) {
    return next(err);
  }
}

async function revokeRequest(req, res, next) {
  try {
    await expireStaleGrants();

    if (req.actor.role !== 'approver') {
      return sendError(res, 403, 'Approver role required');
    }
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return sendError(res, 400, 'Invalid request ID');
    }

    const now = new Date();
    const request = await AccessRequest.findOneAndUpdate(
      { _id: id, status: 'active' },
      {
        $set: { status: 'revoked', reviewedBy: req.actor.email, expiresAt: now },
        $push: {
          auditTrail: {
            action: 'REVOKED',
            actor: req.actor.email,
            timestamp: now,
            note: sanitizeNote(req.body && req.body.note),
          },
        },
      },
      { returnDocument: 'after' }
    );

    if (!request) {
      await findTransitionTarget(res, id, 'active');
      return;
    }
    return res.json({ request });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listRequests,
  createRequest,
  logRequestAction,
  listAlerts,
  approveRequest,
  denyRequest,
  revokeRequest,
  expireStaleGrants,
};
