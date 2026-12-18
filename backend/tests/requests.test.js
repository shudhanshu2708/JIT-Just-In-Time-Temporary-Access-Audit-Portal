require('dotenv/config');

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const { DEFAULT_RESOURCES, seedResources } = require('../src/config/seed');
const AccessRequest = require('../src/models/AccessRequest');
const Resource = require('../src/models/Resource');

const TEST_EMAIL_PREFIX = `jit-test-${process.pid}-${Date.now()}`;
const TEST_EMAIL_PATTERN = new RegExp(`^${TEST_EMAIL_PREFIX}`);
const TEST_REASON = 'Need access to investigate a deployment issue.';

function actorHeaders(email, role = 'developer') {
  return {
    'x-actor-email': email,
    'x-actor-role': role,
  };
}

function testEmail(label) {
  return `${TEST_EMAIL_PREFIX}-${label}@example.com`;
}

async function postRequest(email, options = {}) {
  const resource = options.resource || (await Resource.findOne({ name: 'dev-app-logs' }));
  const payload = {
    resourceId: resource._id.toString(),
    durationMinutes: options.durationMinutes === undefined ? 5 : options.durationMinutes,
    reason: options.reason === undefined ? TEST_REASON : options.reason,
  };

  return request(app)
    .post('/api/requests')
    .set(actorHeaders(email))
    .send(payload);
}

async function createStoredRequest(email, resource, overrides = {}) {
  return AccessRequest.create({
    requesterEmail: email,
    resourceId: resource._id,
    reason: TEST_REASON,
    durationMinutes: 5,
    status: 'pending',
    ...overrides,
  });
}

async function readSummaryCounts() {
  const [pending, active, closed] = await Promise.all([
    AccessRequest.countDocuments({ status: 'pending' }),
    AccessRequest.countDocuments({ status: 'active' }),
    AccessRequest.countDocuments({
      status: { $in: ['denied', 'expired', 'revoked'] },
    }),
  ]);
  return { pending, active, closed };
}

before(async () => {
  await connectDB();
  await seedResources();
  await AccessRequest.deleteMany({ requesterEmail: TEST_EMAIL_PATTERN });
});

after(async () => {
  try {
    await AccessRequest.deleteMany({ requesterEmail: TEST_EMAIL_PATTERN });
  } finally {
    await disconnectDB();
  }
});

test('GET /api/health returns the API health response', async () => {
  const response = await request(app).get('/api/health');

  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ok');
  assert.equal(response.body.service, 'jit-access-portal-api');
});

test('GET /api/resources returns seeded resources in environment/name order', async () => {
  const response = await request(app).get('/api/resources');

  assert.equal(response.status, 200);
  const { resources } = response.body;
  const environmentOrder = { dev: 0, staging: 1, prod: 2 };
  const sortedResources = [...resources].sort(
    (left, right) =>
      environmentOrder[left.environment] - environmentOrder[right.environment] ||
      left.name.localeCompare(right.name)
  );
  assert.deepEqual(
    resources.map(({ _id }) => _id),
    sortedResources.map(({ _id }) => _id)
  );
  for (const seededResource of DEFAULT_RESOURCES) {
    assert.ok(resources.some(({ name }) => name === seededResource.name));
  }
});

test('POST /api/requests creates a pending request with a REQUESTED audit entry', async () => {
  const email = testEmail('create');
  const response = await postRequest(email, {
    reason: `  ${TEST_REASON}  `,
    durationMinutes: 15,
  });

  assert.equal(response.status, 201);
  assert.equal(response.body.request.requesterEmail, email);
  assert.equal(response.body.request.status, 'pending');
  assert.equal(response.body.request.durationMinutes, 15);
  assert.equal(response.body.request.reason, TEST_REASON);
  assert.equal(response.body.request.resourceId.name, 'dev-app-logs');
  assert.deepEqual(response.body.request.auditTrail[0], {
    action: 'REQUESTED',
    actor: email,
    timestamp: response.body.request.auditTrail[0].timestamp,
    note: TEST_REASON,
  });
  assert.ok(Number.isFinite(Date.parse(response.body.request.auditTrail[0].timestamp)));
});

test('POST /api/requests rejects approvers without creating a request', async () => {
  const email = testEmail('approver-cannot-request');
  const resource = await Resource.findOne({ name: 'dev-app-logs' });
  const countBefore = await AccessRequest.countDocuments({
    requesterEmail: email,
  });

  const response = await request(app)
    .post('/api/requests')
    .set(actorHeaders(email, 'approver'))
    .send({
      resourceId: resource._id.toString(),
      durationMinutes: 5,
      reason: TEST_REASON,
    });

  assert.equal(response.status, 403);
  assert.deepEqual(response.body, {
    error: 'Only developers can create access requests',
  });
  assert.equal(
    await AccessRequest.countDocuments({ requesterEmail: email }),
    countBefore
  );
});

test('POST /api/requests rejects invalid resource IDs, durations, and reasons', async (t) => {
  const resource = await Resource.findOne({ name: 'dev-app-logs' });
  const email = testEmail('invalid');

  const invalidIdResponse = await request(app)
    .post('/api/requests')
    .set(actorHeaders(email))
    .send({
      resourceId: 'not-an-object-id',
      durationMinutes: 5,
      reason: TEST_REASON,
    });
  assert.equal(invalidIdResponse.status, 400);

  for (const durationMinutes of [4, 5.5, true, '', null, undefined]) {
    await t.test(`rejects durationMinutes ${String(durationMinutes)}`, async () => {
      const payload = {
        resourceId: resource._id.toString(),
        durationMinutes,
        reason: TEST_REASON,
      };
      const response = await request(app)
        .post('/api/requests')
        .set(actorHeaders(email))
        .send(payload);
      assert.equal(response.status, 400);
    });
  }

  const shortReason = await postRequest(email, {
    reason: 'Too short',
    durationMinutes: 5,
  });
  assert.equal(shortReason.status, 400);

  const nonStringReason = await postRequest(email, {
    reason: { text: TEST_REASON },
    durationMinutes: 5,
  });
  assert.equal(nonStringReason.status, 400);
});

test('POST /api/requests returns 404 for missing resources and rejects excessive duration', async () => {
  const missingResource = await request(app)
    .post('/api/requests')
    .set(actorHeaders(testEmail('missing-resource')))
    .send({
      resourceId: new mongoose.Types.ObjectId().toString(),
      durationMinutes: 5,
      reason: TEST_REASON,
    });
  assert.equal(missingResource.status, 404);

  const resource = await Resource.findOne({ name: 'dev-app-logs' });
  const excessiveDuration = await postRequest(testEmail('excessive'), {
    resource,
    durationMinutes: resource.maxDurationMinutes + 1,
  });
  assert.equal(excessiveDuration.status, 400);
});

test('POST /api/requests blocks duplicate pending and active requests', async () => {
  const resource = await Resource.findOne({ name: 'dev-app-logs' });
  const pendingEmail = testEmail('duplicate-pending');
  assert.equal((await postRequest(pendingEmail, { resource })).status, 201);
  assert.equal((await postRequest(pendingEmail, { resource })).status, 409);
  assert.equal((await postRequest(pendingEmail.toUpperCase(), { resource })).status, 409);

  const activeEmail = testEmail('duplicate-active');
  await createStoredRequest(activeEmail, resource, {
    status: 'active',
    expiresAt: new Date(Date.now() + 60_000),
  });
  assert.equal((await postRequest(activeEmail, { resource })).status, 409);
  const mixedCaseActiveEmail = activeEmail
    .replace('jit-test-', 'Jit-Test-')
    .replace('@example.com', '@Example.com');
  assert.equal(
    (await postRequest(mixedCaseActiveEmail, { resource })).status,
    409
  );
});

test('developers can log actions on their own active requests only', async () => {
  const ownerEmail = testEmail('action-owner');
  const created = await postRequest(ownerEmail, { durationMinutes: 20 });
  const approverEmail = testEmail('action-approver');
  const approved = await request(app)
    .patch(`/api/requests/${created.body.request._id}/approve`)
    .set(actorHeaders(approverEmail, 'approver'));
  assert.equal(approved.status, 200);

  const logged = await request(app)
    .post(`/api/requests/${created.body.request._id}/actions`)
    .set(actorHeaders(ownerEmail))
    .send({ actionNote: '  Read the deployment logs.  ' });
  assert.equal(logged.status, 200);
  assert.equal(logged.body.request.resourceId.name, 'dev-app-logs');
  assert.equal(logged.body.request.auditTrail.at(-1).action, 'ACCESS_USED');
  assert.equal(logged.body.request.auditTrail.at(-1).actor, ownerEmail);
  assert.equal(
    logged.body.request.auditTrail.at(-1).note,
    'Read the deployment logs.'
  );

  const approverAction = await request(app)
    .post(`/api/requests/${created.body.request._id}/actions`)
    .set(actorHeaders(approverEmail, 'approver'))
    .send({ actionNote: 'Reviewed the deployment logs.' });
  assert.equal(approverAction.status, 403);

  const differentDeveloperAction = await request(app)
    .post(`/api/requests/${created.body.request._id}/actions`)
    .set(actorHeaders(testEmail('other-action-developer')))
    .send({ actionNote: 'Read the deployment logs.' });
  assert.equal(differentDeveloperAction.status, 403);

  const pending = await postRequest(testEmail('pending-action'));
  const inactiveAction = await request(app)
    .post(`/api/requests/${pending.body.request._id}/actions`)
    .set(actorHeaders(testEmail('pending-action')))
    .send({ actionNote: 'Read the deployment logs.' });
  assert.equal(inactiveAction.status, 409);

  const invalidNote = await request(app)
    .post(`/api/requests/${created.body.request._id}/actions`)
    .set(actorHeaders(ownerEmail))
    .send({ actionNote: '  abc  ' });
  assert.equal(invalidNote.status, 400);
});

test('expired grants cannot receive ACCESS_USED actions', async () => {
  const resource = await Resource.findOne({ name: 'dev-app-logs' });
  const ownerEmail = testEmail('expired-action-owner');
  const expired = await createStoredRequest(ownerEmail, resource, {
    status: 'active',
    expiresAt: new Date(Date.now() - 1_000),
  });

  const response = await request(app)
    .post(`/api/requests/${expired._id}/actions`)
    .set(actorHeaders(ownerEmail.toUpperCase()))
    .send({ actionNote: 'This action should not be accepted.' });

  assert.equal(response.status, 409);
  const unchanged = await AccessRequest.findById(expired._id);
  assert.equal(unchanged.status, 'expired');
  assert.equal(
    unchanged.auditTrail.some(({ action }) => action === 'ACCESS_USED'),
    false
  );
});

test('PATCH /api/requests/:id/approve enforces approver role and prevents self-approval', async () => {
  const created = await postRequest(testEmail('non-approver'));
  const nonApprover = await request(app)
    .patch(`/api/requests/${created.body.request._id}/approve`)
    .set(actorHeaders(testEmail('reviewer-developer')));
  assert.equal(nonApprover.status, 403);

  const requester = testEmail('self-approval');
  const selfRequest = await postRequest(requester);
  const mixedCaseRequester = requester
    .replace('jit-test-', 'Jit-Test-')
    .replace('@example.com', '@Example.com');

  for (const approverEmail of [requester.toUpperCase(), mixedCaseRequester]) {
    const selfApproval = await request(app)
      .patch(`/api/requests/${selfRequest.body.request._id}/approve`)
      .set(actorHeaders(approverEmail, 'approver'));
    assert.equal(selfApproval.status, 403);
  }
});

test('PATCH /api/requests/:id/approve activates pending requests and records approval', async () => {
  const requester = testEmail('approval');
  const response = await postRequest(requester, { durationMinutes: 10 });
  const approverEmail = testEmail('approver');
  const approval = await request(app)
    .patch(`/api/requests/${response.body.request._id}/approve`)
    .set(actorHeaders(approverEmail, 'approver'))
    .send({ note: '  Reviewed and approved.  ' });

  assert.equal(approval.status, 200);
  const approved = approval.body.request;
  assert.equal(approved.status, 'active');
  assert.equal(approved.reviewedBy, approverEmail);
  const approvedAt = Date.parse(approved.approvedAt);
  const expiresAt = Date.parse(approved.expiresAt);
  assert.ok(Number.isFinite(approvedAt));
  assert.equal(expiresAt - approvedAt, 10 * 60_000);
  assert.deepEqual(approved.auditTrail.at(-1), {
    action: 'APPROVED',
    actor: approverEmail,
    timestamp: approved.auditTrail.at(-1).timestamp,
    note: 'Reviewed and approved.',
  });
});

test('approval rejects non-pending requests with 409', async () => {
  const created = await postRequest(testEmail('already-denied'));
  const approverEmail = testEmail('deny-before-approve');
  const denied = await request(app)
    .patch(`/api/requests/${created.body.request._id}/deny`)
    .set(actorHeaders(approverEmail, 'approver'));
  assert.equal(denied.status, 200);

  const approval = await request(app)
    .patch(`/api/requests/${created.body.request._id}/approve`)
    .set(actorHeaders(approverEmail, 'approver'));
  assert.equal(approval.status, 409);
});

test('deny and revoke transitions record audit entries and reject invalid transitions', async () => {
  const approverEmail = testEmail('transition-approver');
  const pending = await postRequest(testEmail('deny'));
  const denied = await request(app)
    .patch(`/api/requests/${pending.body.request._id}/deny`)
    .set(actorHeaders(approverEmail, 'approver'))
    .send({ note: '  Not required.  ' });
  assert.equal(denied.status, 200);
  assert.equal(denied.body.request.status, 'denied');
  assert.equal(denied.body.request.auditTrail.at(-1).action, 'DENIED');
  assert.equal(denied.body.request.auditTrail.at(-1).note, 'Not required.');
  assert.equal(
    (
      await request(app)
        .patch(`/api/requests/${pending.body.request._id}/deny`)
        .set(actorHeaders(approverEmail, 'approver'))
    ).status,
    409
  );

  const active = await postRequest(testEmail('revoke'));
  const approved = await request(app)
    .patch(`/api/requests/${active.body.request._id}/approve`)
    .set(actorHeaders(approverEmail, 'approver'));
  assert.equal(approved.status, 200);

  const revoked = await request(app)
    .patch(`/api/requests/${active.body.request._id}/revoke`)
    .set(actorHeaders(approverEmail, 'approver'))
    .send({ note: '  Access no longer needed.  ' });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.request.status, 'revoked');
  assert.equal(revoked.body.request.auditTrail.at(-1).action, 'REVOKED');
  assert.equal(
    revoked.body.request.auditTrail.at(-1).note,
    'Access no longer needed.'
  );
  assert.ok(Date.parse(revoked.body.request.expiresAt) <= Date.now());
  assert.equal(
    (
      await request(app)
        .patch(`/api/requests/${active.body.request._id}/revoke`)
        .set(actorHeaders(approverEmail, 'approver'))
    ).status,
    409
  );

  const stillPending = await postRequest(testEmail('cannot-revoke-pending'));
  const invalidRevoke = await request(app)
    .patch(`/api/requests/${stillPending.body.request._id}/revoke`)
    .set(actorHeaders(approverEmail, 'approver'));
  assert.equal(invalidRevoke.status, 409);
});

test('revoke rejects a grant that expires after the stale-grant sweep', async () => {
  const resource = await Resource.findOne({ name: 'dev-app-logs' });
  const approverEmail = testEmail('expiry-race-approver');
  const active = await createStoredRequest(testEmail('expiry-race-owner'), resource, {
    status: 'active',
    expiresAt: new Date(Date.now() + 60_000),
  });
  const findOneAndUpdateDescriptor = Object.getOwnPropertyDescriptor(
    AccessRequest,
    'findOneAndUpdate'
  );
  const originalFindOneAndUpdate = AccessRequest.findOneAndUpdate;

  AccessRequest.findOneAndUpdate = async function (...args) {
    await AccessRequest.updateOne(
      { _id: active._id, status: 'active' },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } }
    );
    return originalFindOneAndUpdate.call(this, ...args);
  };

  try {
    const response = await request(app)
      .patch(`/api/requests/${active._id}/revoke`)
      .set(actorHeaders(approverEmail, 'approver'));

    assert.equal(response.status, 409);
    const unchanged = await AccessRequest.findById(active._id);
    assert.equal(unchanged.status, 'active');
    assert.equal(
      unchanged.auditTrail.some(({ action }) => action === 'REVOKED'),
      false
    );
  } finally {
    if (findOneAndUpdateDescriptor) {
      Object.defineProperty(
        AccessRequest,
        'findOneAndUpdate',
        findOneAndUpdateDescriptor
      );
    } else {
      delete AccessRequest.findOneAndUpdate;
    }
  }
});

test('GET /api/requests filters statuses, summarizes counts, and expires stale grants', async () => {
  await request(app).get('/api/requests').expect(200);
  const baseline = await readSummaryCounts();
  const resource = await Resource.findOne({ name: 'dev-app-logs' });

  const pending = await createStoredRequest(testEmail('list-pending'), resource);
  const active = await createStoredRequest(testEmail('list-active'), resource, {
    status: 'active',
    expiresAt: new Date(Date.now() + 60_000),
  });
  const denied = await createStoredRequest(testEmail('list-denied'), resource, {
    status: 'denied',
  });
  const expired = await createStoredRequest(testEmail('list-expired'), resource, {
    status: 'expired',
  });
  const revoked = await createStoredRequest(testEmail('list-revoked'), resource, {
    status: 'revoked',
  });
  const stale = await createStoredRequest(testEmail('list-stale'), resource, {
    status: 'active',
    expiresAt: new Date(Date.now() - 1_000),
  });

  const pendingResponse = await request(app)
    .get('/api/requests?status=pending')
    .expect(200);
  assert.ok(
    pendingResponse.body.requests.some(
      ({ _id }) => _id === pending._id.toString()
    )
  );

  const activeResponse = await request(app)
    .get('/api/requests?status=active')
    .expect(200);
  assert.ok(
    activeResponse.body.requests.some(({ _id }) => _id === active._id.toString())
  );
  assert.ok(
    !activeResponse.body.requests.some(({ _id }) => _id === stale._id.toString())
  );

  const closedResponse = await request(app)
    .get('/api/requests?status=closed')
    .expect(200);
  const closedIds = new Set(closedResponse.body.requests.map(({ _id }) => _id));
  for (const closedRequest of [denied, expired, revoked, stale]) {
    assert.ok(closedIds.has(closedRequest._id.toString()));
  }

  const invalidFilter = await request(app)
    .get('/api/requests?status=unknown')
    .expect(400);
  assert.equal(invalidFilter.body.error, 'Invalid status filter');

  const allResponse = await request(app).get('/api/requests').expect(200);
  assert.deepEqual(allResponse.body.summary, {
    pending: baseline.pending + 1,
    active: baseline.active + 1,
    closed: baseline.closed + 4,
  });

  const expiredStale = await AccessRequest.findById(stale._id);
  assert.equal(expiredStale.status, 'expired');
  assert.equal(expiredStale.auditTrail.at(-1).action, 'EXPIRED');
  assert.equal(expiredStale.auditTrail.at(-1).actor, 'system');
  assert.equal(
    expiredStale.auditTrail.at(-1).note,
    'Access grant automatically expired after duration elapsed.'
  );
});

test('GET /api/requests/alerts returns high-risk pending requests and latest audit events', async () => {
  const prodResource = await Resource.findOne({ environment: 'prod' });
  const stagingResource = await Resource.findOne({ environment: 'staging' });
  const devResource = await Resource.findOne({ environment: 'dev' });
  const baseTime = Date.UTC(2090, 0, 1);
  const prodPending = await createStoredRequest(
    testEmail('alert-prod-pending'),
    prodResource,
    { createdAt: new Date(baseTime + 2 * 24 * 60 * 60 * 1000) }
  );
  const stagingPending = await createStoredRequest(
    testEmail('alert-staging-pending'),
    stagingResource,
    { createdAt: new Date(baseTime + 24 * 60 * 60 * 1000) }
  );
  const devPending = await createStoredRequest(
    testEmail('alert-dev-pending'),
    devResource
  );

  const actionTypes = [
    'REQUESTED',
    'APPROVED',
    'DENIED',
    'REVOKED',
    'EXPIRED',
    'ACCESS_USED',
    'REQUESTED',
    'APPROVED',
    'DENIED',
    'REVOKED',
    'EXPIRED',
    'ACCESS_USED',
  ];
  const eventResources = [devResource, prodResource, stagingResource];
  const eventDocuments = await AccessRequest.insertMany(
    eventResources.map((resource, groupIndex) => ({
      requesterEmail: testEmail(`alert-events-${groupIndex}`),
      resourceId: resource._id,
      reason: TEST_REASON,
      durationMinutes: 5,
      status: 'expired',
      auditTrail: actionTypes
        .slice(groupIndex * 4, (groupIndex + 1) * 4)
        .map((action, eventIndex) => {
          const index = groupIndex * 4 + eventIndex;
          return {
            action,
            actor: testEmail(`event-actor-${index}`),
            timestamp: new Date(baseTime + index * 1000),
            note: `event-${index}`,
          };
        }),
    }))
  );
  const eventRequestByIndex = new Map(
    eventDocuments.flatMap((document, groupIndex) =>
      Array.from({ length: 4 }, (_, eventIndex) => [
        groupIndex * 4 + eventIndex,
        document,
      ])
    )
  );

  const deniedForDeveloper = await request(app)
    .get('/api/requests/alerts')
    .set(actorHeaders(testEmail('alert-developer')));
  assert.equal(deniedForDeveloper.status, 403);

  const response = await request(app)
    .get('/api/requests/alerts')
    .set(actorHeaders(testEmail('alert-lead'), 'approver'));
  assert.equal(response.status, 200);

  const pendingIds = response.body.pendingCritical.map(({ _id }) => _id);
  assert.ok(pendingIds.includes(prodPending._id.toString()));
  assert.ok(pendingIds.includes(stagingPending._id.toString()));
  assert.ok(!pendingIds.includes(devPending._id.toString()));
  assert.ok(
    pendingIds.indexOf(prodPending._id.toString()) <
      pendingIds.indexOf(stagingPending._id.toString())
  );

  const recentEvents = response.body.recentEvents;
  assert.equal(recentEvents.length, 10);
  assert.deepEqual(
    recentEvents.map(({ note }) => note),
    Array.from({ length: 10 }, (_, index) => `event-${11 - index}`)
  );
  for (const event of recentEvents) {
    const index = Number(event.note.slice('event-'.length));
    const sourceRequest = eventRequestByIndex.get(index);
    const sourceResource = eventResources[Math.floor(index / 4)];
    assert.equal(event.requestId, sourceRequest._id.toString());
    assert.equal(event.resourceName, sourceResource.name);
    assert.equal(event.environment, sourceResource.environment);
    assert.equal(event.action, actionTypes[index]);
    assert.equal(event.actor, testEmail(`event-actor-${index}`));
    assert.equal(Date.parse(event.timestamp), baseTime + index * 1000);
  }
});
