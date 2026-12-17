# Just-In-Time (JIT) Temporary Access & Audit Portal

A full-stack MERN portal built to manage **time-bound, auditable temporary access** to `dev`, `staging`, and `prod` resources. Instead of giving developers standing permissions to sensitive environments, this portal enforces strict **request -> approve -> use (logged) -> revoke/auto-expire** workflows with an immutable-style audit trail and real-time lead visibility.

---

## 1. What It Solves (And How It Works)

In real engineering teams, permanent access to production databases or Kubernetes namespaces is a major security risk. This portal replaces standing privileges with a **Just-In-Time (JIT)** lifecycle:

1. **Request (`developer`):** A developer requests temporary access to a specific resource for a bounded duration (respecting the resource's `maxDurationMinutes`) with a clear business reason.
2. **Review (`approver`):** A lead/approver sees pending requests—with **Critical (`prod`)** and **High (`staging`)** risk resources highlighted inside the **Lead Alerts & Activity Feed**—and can **Approve** or **Deny** with a note. Self-approval is strictly blocked.
3. **Active Session & Action Logging (`developer`):** Once approved, the grant stays `active` until `expiresAt`. While active, the owning developer can log `ACCESS_USED` entries describing the exact actions taken during the window.
4. **Revocation or Auto-Expiry:** Approvers can **Revoke** an active grant immediately at any time. If the time window lapses, the backend's lazy-expiry mechanism automatically transitions stale `active` grants to `expired` and appends an `EXPIRED` audit entry.

---

## 2. Security Guardrails & Core Invariants

- **Developer-Only Creation:** Only actors with `x-actor-role: developer` can create access requests (`approver` gets `403 Forbidden`).
- **No Self-Approval:** An actor cannot approve their own request (`requesterEmail === actor.email` returns `403 Forbidden`).
- **Duplicate Request Blocking:** Prevents a developer from holding duplicate `pending` or `active` requests for the same resource (`409 Conflict`).
- **Duration & Input Validation:** Enforces valid MongoDB `ObjectId`, minimum reason length, integer `durationMinutes >= 5`, and resource-level `maxDurationMinutes` (`400 Bad Request`).
- **Atomic State Transitions:** Only allows valid transitions (`pending` -> `active` / `denied`, `active` -> `revoked` / `expired`). Invalid transitions return `409 Conflict`.
- **Automatic Lazy Expiration:** Stale `active` grants (`expiresAt <= now`) are automatically expired on read/action checks, recording an `EXPIRED` audit event.
- **Environment Risk Tagging:** Resources are ordered `dev` -> `staging` -> `prod` and tagged as **Standard** (`dev`), **High** (`staging`), or **Critical** (`prod`).
- **Immutable-Style Audit Trail:** Every event (`REQUESTED`, `APPROVED`, `DENIED`, `REVOKED`, `EXPIRED`, `ACCESS_USED`) is appended with `actor`, `timestamp`, and `note`.

---

## 3. Tech Stack

- **Backend:** Node.js, Express, MongoDB, Mongoose
- **Frontend:** React 19, Vite 8
- **Testing:** Node.js built-in test runner (`node:test`, `node:assert/strict`)
- **DevOps / Tooling:** Git, GitHub, ESLint, Code0

---

## 4. Project Structure

```text
jit-access-portal/
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   ├── server.js
│   ├── src/
│   │   ├── app.js
│   │   ├── config/
│   │   │   ├── db.js
│   │   │   └── seed.js
│   │   ├── controllers/
│   │   │   ├── resourceController.js
│   │   │   └── requestController.js
│   │   ├── middleware/
│   │   │   ├── actor.js
│   │   │   └── errorHandler.js
│   │   ├── models/
│   │   │   ├── Resource.js
│   │   │   └── AccessRequest.js
│   │   ├── routes/
│   │   │   ├── resourceRoutes.js
│   │   │   └── requestRoutes.js
│   │   ├── services/
│   │   │   └── requestService.js
│   │   └── utils/
│   │       ├── environmentRisk.js
│   │       └── requestUtils.js
│   ├── tests/
│   │   └── requests.test.js
├── frontend/
│   ├── .gitignore
│   ├── README.md
│   ├── eslint.config.js
│   ├── index.html
│   ├── package.json
│   ├── public/
│   │   ├── favicon.svg
│   │   └── icons.svg
│   ├── src/
│   │   ├── api/
│   │   │   └── jitApi.js
│   │   ├── components/
│   │   │   ├── ActorSwitcher.jsx
│   │   │   ├── LeadAlertsFeed.jsx
│   │   │   ├── RequestForm.jsx
│   │   │   ├── RequestQueue.jsx
│   │   │   └── ResourceRisk.jsx
│   │   ├── styles/
│   │   │   ├── base.css
│   │   │   ├── components.css
│   │   │   └── layout.css
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   └── vite.config.js
├── .gitignore
└── README.md
5. How to Run Locally
Prerequisites
Node.js (v18+ recommended for node:test and built-in fetch)

MongoDB (local instance or MongoDB Atlas URI)

Step 1: Clone & Start BackendBashgit clone [https://github.com/shudhanshu2708/JIT-Just-In-Time-Temporary-Access-Audit-Portal.git](https://github.com/shudhanshu2708/JIT-Just-In-Time-Temporary-Access-Audit-Portal.git)
cd jit-access-portal/backend
npm install
Create backend/.env from backend/.env.example:Code snippetPORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/jit_access_portal
Start the API server (automatically connects to MongoDB and seeds starter resources):Bashnpm run dev
# or for production: npm start
Verify health: http://localhost:5000/api/healthStep 2: Run Backend Automated TestsBashcd backend
npm test
Covers health checks, resource ordering, input validation, duplicate blocking, RBAC/self-approval guards, approve/deny/revoke state transitions, status filtering, summary counts, automatic stale-grant expiry, ACCESS_USED action logging, and Lead Alerts.Step 3: Start FrontendIn a second terminal:Bashcd jit-access-portal/frontend
npm install
npm run dev
Open the URL printed by Vite (typically http://localhost:5173).Optional: Set VITE_API_URL in frontend/.env if your backend is hosted somewhere other than http://localhost:5000/api.To run lint and production build checks:Bashnpm run lint
npm run build
6. API EndpointsMethodEndpointAllowed RoleDescriptionGET/api/healthPublicAPI health checkGET/api/resourcesPublicList seeded resources ordered dev -> staging -> prod, then nameGET/api/requestsPublicList requests (supports ?status=pending|active|closed|denied|expired|revoked), triggers lazy expiry, and returns { pending, active, closed } summaryGET/api/requests/alertsApproverReturns pendingCritical (prod/staging pending requests) and latest 10 recentEvents across the systemPOST/api/requestsDeveloperCreate a new pending temporary access requestPATCH/api/requests/:id/approveApproverApprove a pending request (sets approvedAt & expiresAt; blocks self-approval)PATCH/api/requests/:id/denyApproverDeny a pending request with optional notePATCH/api/requests/:id/revokeApproverRevoke an active request immediately and update expiresAtPOST/api/requests/:id/actionsDeveloper (owner)Log an ACCESS_USED audit entry on the requester's own active grantActor Headers (Simulated RBAC)The API reads actor identity from custom request headers:Developer:x-actor-role: developerx-actor-email: dev@company.comApprover:x-actor-role: approverx-actor-email: lead@company.com7. Quick Demo WalkthroughDeveloper Request: Select role developer (dev@company.com), choose a resource (e.g., prod-readonly-db or dev-app-logs), enter duration and reason (>= 10 characters), and submit. Status becomes pending with a REQUESTED audit entry.Guardrail Check: While still on developer, try approving—blocked (403). Switch to approver (lead@company.com)—the Request Access form is restricted so approvers cannot submit requests, and the Lead Alerts & Activity Feed highlights pending Critical/High-Risk requests.Approve & Log Action: Approve the request as lead@company.com. Switch back to dev@company.com and use Log Action to record an ACCESS_USED entry while the grant is active.Revoke / Expire & Audit: Switch to lead@company.com to Revoke the active grant (or let it pass expiresAt and hit Refresh to trigger automatic expiry). Review the full auditTrail timeline.
8. Code0 Development Notes
Built incrementally using Code0 Chat directly inside VS Code for backend scaffolding, integration tests (node:test), React/Vite UI, RBAC guardrails (blocking approver request creation & self-approval), and the Lead Alerts & Activity Feed + ACCESS_USED audit upgrade.

Resolved an initial Code0 Tasks-runner repository checkout issue by cleaning up the workspace folder name, linking the GitHub origin remote, and executing edits cleanly in Chat mode.

Kept .code0/, node_modules/, and backend/.env out of Git via .gitignore.
