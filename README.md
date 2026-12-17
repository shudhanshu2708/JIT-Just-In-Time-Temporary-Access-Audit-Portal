# Just-In-Time (JIT) Temporary Access & Audit Portal

A lightweight portal for requesting, approving, and auditing temporary access to infrastructure resources.

## Project Overview

The portal makes access time-bound and reviewable instead of relying on standing privileges. Developers request a resource and duration; approvers review the request; active sessions and every state change are recorded in an audit trail.

Key security and audit invariants:

- Only developers can create requests or log activity for their own active grant.
- Approvers cannot approve their own requests.
- Approval, denial, and revocation use conditional atomic state transitions.
- Duplicate pending or active requests for the same requester and resource are blocked.
- Requested duration must be at least five minutes and cannot exceed the resource's `maxDurationMinutes`.
- Expired active grants are lazily marked expired when request handlers run, with an audit event.
- Production resources are marked **Critical**, staging **High**, and development **Standard** in the UI.
- Developers can log `ACCESS_USED` audit events during their active access window.
- Approvers have a Lead Alerts & Activity Feed for pending high-risk requests and recent audit events.

The actor headers used by this demo are client-supplied identity context, not production authentication. Replace them with a trusted identity provider before deploying the portal for real access control.

## Tech Stack

- Node.js, Express
- MongoDB, Mongoose
- React, Vite
- Node.js built-in `node:test` and `node:assert/strict` (Supertest for HTTP integration tests)

## Project Structure

```text
backend/
  server.js
  .env.example
  src/
    app.js
    config/          # MongoDB connection and idempotent resource seeding
    controllers/    # Resource and access-request handlers
    middleware/     # Actor context and error handling
    models/          # Resource and access-request schemas
    routes/          # Express API routes
  tests/
    requests.test.js
frontend/
  index.html
  vite.config.js
  src/
    App.jsx
    App.css
    index.css
```

## Quick Start

### Backend

Requirements: Node.js, npm, and a running MongoDB instance. By default, the backend connects to `mongodb://127.0.0.1:27017/jit_access_portal`.

```sh
cd backend
cp .env.example .env
npm install
npm run dev
```

The server seeds the starter resources on startup and listens on port `5000` by default. To run it without the development watcher, use `npm start`. Run the integration tests with:

```sh
npm test
```

The backend `.env` supports `PORT`, `MONGODB_URI`, and `CLIENT_ORIGIN`.

### Frontend

In another terminal:

```sh
cd frontend
npm install
npm run dev
```

Vite serves the UI at `http://localhost:5173`. The frontend calls `http://localhost:5000/api` by default. Set `VITE_API_URL` to override the API base URL, for example `VITE_API_URL=https://api.example.test/api`. Create a production bundle with:

```sh
npm run build
```

## API Endpoints

All endpoints are under `/api`. Requests use the `x-actor-role` and `x-actor-email` headers described below.

| Method and path | Access | Description |
| --- | --- | --- |
| `GET /api/health` | Any actor | Health status for the API. |
| `GET /api/resources` | Any actor | List resources, ordered by environment and name. |
| `GET /api/requests?status=all` | Any actor | List requests and summary counts (`pending`, `active`, `closed`). Status filters: `all`, `pending`, `active`, `denied`, `expired`, `revoked`, `closed`. |
| `GET /api/requests/alerts` | Approver | Return `pendingCritical` (pending staging/production requests) and the latest 10 `recentEvents`. |
| `POST /api/requests` | Developer | Create a pending request. Body: `resourceId`, `durationMinutes`, `reason`. |
| `PATCH /api/requests/:id/approve` | Approver | Approve a pending request; the approver cannot be its requester. |
| `PATCH /api/requests/:id/deny` | Approver | Deny a pending request. |
| `PATCH /api/requests/:id/revoke` | Approver | Revoke an active grant. |
| `POST /api/requests/:id/actions` | Owning developer with active grant | Add an `ACCESS_USED` audit event. Body: `actionNote` (5-300 trimmed characters). |

Approval, denial, and revocation accept an optional `note`. Invalid input returns `400`; missing resources or requests return `404`; invalid state transitions and duplicate active/pending requests return `409`; role or ownership violations return `403`.

## Role Headers & Demo Walkthrough

For local development, set the actor identity on each API request:

```sh
# Developer identity
curl -H "x-actor-role: developer" \
     -H "x-actor-email: dev@company.com" \
     http://localhost:5000/api/resources

# Approver identity
curl -H "x-actor-role: approver" \
     -H "x-actor-email: lead@company.com" \
     http://localhost:5000/api/requests/alerts
```

To try the workflow:

1. As a developer, submit a request:

   ```sh
   curl -X POST http://localhost:5000/api/requests \
     -H "Content-Type: application/json" \
     -H "x-actor-role: developer" \
     -H "x-actor-email: dev@company.com" \
     -d '{"resourceId":"<resource-id-from-get-resources>","durationMinutes":30,"reason":"Investigate a production deployment issue"}'
   ```

2. As an approver, refresh the queue or Lead Alerts & Activity Feed, then approve the request using its returned ID:

   ```sh
   curl -X PATCH http://localhost:5000/api/requests/<request-id>/approve \
     -H "Content-Type: application/json" \
     -H "x-actor-role: approver" \
     -H "x-actor-email: lead@company.com" \
     -d '{"note":"Approved for incident investigation"}'
   ```

3. As the requesting developer, log work performed during the active window:

   ```sh
   curl -X POST http://localhost:5000/api/requests/<request-id>/actions \
     -H "Content-Type: application/json" \
     -H "x-actor-role: developer" \
     -H "x-actor-email: dev@company.com" \
     -d '{"actionNote":"Reviewed deployment logs and confirmed the failing job"}'
   ```

The portal records these events in the request's audit trail and exposes recent events to approvers.

## Code0 Development Notes

Code0 Chat was used iteratively to build the backend foundation (Mongoose models, MongoDB setup and seeding, middleware, controllers, and routes), then add integration coverage and the React/Vite interface. Follow-up work added the developer-only request guard and self-approval protection, then expanded the audit model and API for active-session `ACCESS_USED` events and the Lead Alerts & Activity Feed. An initial repository-check blocker was resolved by linking the GitHub remote and continuing directly in Chat mode.
