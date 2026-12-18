# JIT Access & Audit Portal

## 1. Project Name and Description

**JIT Access & Audit Portal** is a full-stack MERN application (**MongoDB, Express.js, React, Node.js**) built to replace standing cloud and infrastructure privileges with **time-bound Just-In-Time (JIT) access grants**.

Instead of giving developers permanent access to sensitive environments (such as staging Redis or production databases), access is requested for a capped duration, reviewed by an approver, logged while active, and automatically expired once the window ends—keeping an audit trail of lifecycle events.

## 2. Features and Functionality

### Core Access Lifecycle
1. **Request Access (`pending`)**: A **developer** selects a protected resource, specifies a duration (`durationMinutes`, whole integer of at least 5 and within the resource's `maxDurationMinutes`), and provides a reason (at least 10 characters). This creates a `pending` request with an initial `REQUESTED` audit entry.
2. **Review Requests (`active` / `denied`)**: An **approver** reviews pending requests and either approves (recording `approvedAt` and calculating `expiresAt`) or denies them with an optional note.
3. **Log Usage (`ACCESS_USED`)**: While a grant is `active` and before `expiresAt`, the requesting developer logs actions performed (5–300 characters) directly to the request's `auditTrail`.
4. **Revocation & Lazy Auto-Expiration (`revoked` / `expired`)**: Approvers can immediately revoke active grants (`expiresAt = now`). Before every read or state transition, `expireStaleGrants()` marks any overdue `active` grant as `expired` and appends an `EXPIRED` audit entry (`actor: 'system'`), avoiding the need for a separate cron job.
5. **High-Risk Alerts & Activity Feed**: Approvers get a dedicated alerts view listing `pending` requests for `high`/`critical` risk environments alongside the 10 most recent audit events across all requests.
6. **Status Filtering & Summary Counts**: Requests can be filtered by `all`, `pending`, `active`, or `closed`, with aggregate dashboard counts computed in parallel via `Promise.all()`.

### Default Protected Resources (`backend/src/config/seed.js`)
| Resource Name | Environment | Max Duration |
| :--- | :--- | :---: |
| `dev-app-logs` | `dev` | 240 min |
| `staging-redis` | `staging` | 120 min |
| `payments-k8s-ns` | `prod` | 60 min |
| `prod-readonly-db` | `prod` | 30 min |

*(Seeded idempotently via `seedResources()` using `updateOne` with `$setOnInsert` and `upsert: true`.)*

### Enforced Validation & Security Guardrails
- **Role-Based Access Control (`403`)**: Only `developer` actors can create requests or log usage actions; only `approver` actors can view alerts, approve, deny, or revoke.
- **No Self-Approval (`403`)**: Enforced both in service validation and inside the MongoDB update predicate (`requesterEmail: { $ne: actor.email }`).
- **Duplicate Prevention (`409`)**: Blocks creating a new request if the same developer already has a `pending` or `active` request for that resource.
- **Atomic State Transitions (`409`)**: Uses conditional `findOneAndUpdate({ _id, status: expectedFrom })` so concurrent approve/deny/revoke calls cannot overwrite each other's transition.
- **Active-Window Ownership Check (`403` / `409`)**: `POST /api/requests/:id/actions` atomically checks `requesterEmail`, `status: 'active'`, and `expiresAt: { $gt: now }`.
- **Input & ID Validation (`400` / `404`)**: Validates MongoDB ObjectIds, integer duration bounds, reason/note lengths, status filters, and resource existence.

## 3. Technologies Used

### Backend (`backend/package.json`, CommonJS)
- **Node.js** (with built-in `node:test` runner)
- **Express.js `^5.3.0`** — REST API server, routing, and middleware
- **MongoDB** & **Mongoose `^9.13.6`** — schemas, `populate()`, aggregation pipelines (`$group`, `$unwind`, `$lookup`, `$project`), and atomic `findOneAndUpdate`
- **CORS `^2.8.6`** & **dotenv `^18.0.10`** — cross-origin configuration and environment variables
- **Testing & Dev Tooling** — built-in `node:test`, **`supertest ^7.3.2`**, and **`nodemon ^3.1.14`**

### Frontend (`frontend/package.json`, ES Modules)
- **React `^19.3.1`** & **`react-dom ^19.3.1`**
- **Vite `^8.4.3`** (`@vitejs/plugin-react ^6.3.1`)
- **ESLint `^10.17.0`** (`eslint-plugin-react-hooks ^7.1.1`, `eslint-plugin-react-refresh ^0.5.8`)
- Modular custom CSS (`index.css` and `src/styles/`)

### AI Development Tool
- **Code0 VS Code Extension** (`frigga.code0`)

## 4. Application Architecture

The backend follows a layered **Routes → Controllers → Services → Models** architecture, keeping HTTP handling thin and isolating business logic, validation, and MongoDB queries inside `backend/src/services/requestService.js`.

```text
jit-access-portal/
├── .gitignore
├── README.md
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
│   │   │   ├── requestController.js
│   │   │   └── resourceController.js
│   │   ├── middleware/
│   │   │   ├── actor.js
│   │   │   └── errorHandler.js
│   │   ├── models/
│   │   │   ├── AccessRequest.js
│   │   │   └── Resource.js
│   │   ├── routes/
│   │   │   ├── requestRoutes.js
│   │   │   └── resourceRoutes.js
│   │   ├── services/
│   │   │   └── requestService.js
│   │   └── utils/
│   │       ├── environmentRisk.js
│   │       └── requestUtils.js
│   └── tests/
│       └── requests.test.js
└── frontend/
    ├── .gitignore
    ├── README.md
    ├── eslint.config.js
    ├── index.html
    ├── package.json
    ├── vite.config.js
    ├── public/
    │   ├── favicon.svg
    │   └── icons.svg
    └── src/
        ├── App.jsx
        ├── index.css
        ├── main.jsx
        ├── api/
        │   └── jitApi.js
        ├── components/
        │   ├── ActorSwitcher.jsx
        │   ├── LeadAlertsFeed.jsx
        │   ├── RequestForm.jsx
        │   ├── RequestQueue.jsx
        │   └── ResourceRisk.jsx
        └── styles/
            ├── base.css
            ├── components.css
            └── layout.css
```

### API Endpoints
| Method | Endpoint | Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | API health check response |
| `GET` | `/api/resources` | Any | List seeded resources ordered by environment and name |
| `GET` | `/api/requests/alerts` | `approver` | High/critical pending requests and the 10 most recent audit events |
| `GET` | `/api/requests?status=` | Any | List requests (`all`, `pending`, `active`, `closed`) and summary counts |
| `POST` | `/api/requests` | `developer` | Create a `pending` access request with a `REQUESTED` audit entry |
| `POST` | `/api/requests/:id/actions` | `developer` | Log an `ACCESS_USED` entry on your own active, non-expired grant |
| `PATCH` | `/api/requests/:id/approve` | `approver` | Approve a pending request and set `approvedAt` / `expiresAt` |
| `PATCH` | `/api/requests/:id/deny` | `approver` | Deny a pending request and record a `DENIED` audit entry |
| `PATCH` | `/api/requests/:id/revoke` | `approver` | Immediately revoke an active grant (`expiresAt = now`) |

*(Note: The fixed `/alerts` route is registered ahead of `/:id/...` routes in `requestRoutes.js` so static paths are matched cleanly.)*

## 5. Setup and Installation Instructions

### Prerequisites
- **Node.js** (a version supporting the built-in `node:test` runner and the listed Express 5 / Vite 8 dependencies)
- **MongoDB** running locally on port `27017` (native install or Docker)

### 1. Clone the Repository
```bash
git clone [https://github.com/shudhanshu2708/JIT-Just-In-Time-Temporary-Access-Audit-Portal.git](https://github.com/shudhanshu2708/JIT-Just-In-Time-Temporary-Access-Audit-Portal.git)
cd JIT-Just-In-Time-Temporary-Access-Audit-Portal
```

### 2. Start MongoDB (Docker Example)
If using Docker locally:
```bash
docker run -d --name jit-mongo -p 27017:27017 mongo:7
```
*(If the container already exists and is stopped, run `docker start jit-mongo`.)*

### 3. Install Backend Dependencies & Configure Environment
```bash
cd backend
npm install
<<<<<<< Updated upstream
```

Copy `.env.example` to `.env`:
```bash
# macOS / Linux / Git Bash
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

Default variables in `backend/.env.example`:
```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/jit_access_portal
CLIENT_ORIGIN=http://localhost:5173
```

### 4. Install Frontend Dependencies
```bash
cd ../frontend
=======
Create backend/.env from backend/.env.example:Code snippetPORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/jit_access_portal
Start the API server (automatically connects to MongoDB and seeds starter resources):Bashnpm run dev
# or for production: npm start
Verify health: http://localhost:5000/api/healthStep 2: Run Backend Automated TestsBashcd backend
npm test
Covers health checks, resource ordering, input validation, duplicate blocking, RBAC/self-approval guards, approve/deny/revoke state transitions, status filtering, summary counts, automatic stale-grant expiry, ACCESS_USED action logging, and Lead Alerts.Step 3: Start FrontendIn a second terminal:Bashcd jit-access-portal/frontend
>>>>>>> Stashed changes
npm install
```

## 6. Instructions to Run the Application

### Start Backend API
```bash
cd backend
# Standard start
npm start

# Or with auto-reload (nodemon)
npm run dev
```
Runs at `http://localhost:5000` (check `http://localhost:5000/api/health`).

### Start Frontend UI
In a second terminal:
```bash
cd frontend
npm run dev
```
Opens at `http://localhost:5173`. Additional frontend scripts:
- `npm run build` — build production bundle
- `npm run preview` — preview the built bundle locally
- `npm run lint` — run ESLint checks

### Run Automated Tests
With MongoDB running:
```bash
cd backend
npm test
```
Runs `node --test tests/requests.test.js`. **Latest verified result: 20/20 passing** (14 top-level tests + 6 duration validation subtests, ~2.5s), covering:
- API health check and seeded resource ordering
- Request creation, RBAC rejection (`403`), input/duration validation (`400`), missing resource (`404`), excessive duration (`400`), and duplicate blocking (`409`)
- Developer-only ownership checks for `ACCESS_USED` logging
- Approver-only transitions, self-approval blocking (`403`), and invalid transition rejection (`409`)
- Deny/revoke audit trails, status filtering, dashboard summary aggregation, lazy auto-expiration, and high-risk alerts

## 7. Screenshots and Demonstration

- **Demo Video (1–2 min walkthrough)**: [Add your unlisted YouTube / Google Drive link here]

### Developer Request View
![Developer request view](docs/screenshots/developer-view.png)

### Approver Oversight & High-Risk Alerts Feed
![Approver alerts and activity feed](docs/screenshots/approver-alerts.png)

### Approver Review Queue & Role Guardrail
![Approver queue and role guardrail](docs/screenshots/approver-queue.png)

### Active Grant & Expanded Audit Trail
![Active grant and expanded audit trail](docs/screenshots/audit-trail.png)

### Automated Integration Tests (20/20 Passing)
![Backend integration tests passing](docs/screenshots/tests-passing.png)

## 8. AI Development Experience (Code0)

The **Code0 VS Code Extension** was used throughout development as an iterative coding, refactoring, debugging, and understanding assistant. Instead of accepting generated changes blindly, every major change was checked by inspecting diffs, testing workflows manually in the browser, and running `npm test` against a live Dockerized MongoDB instance (`jit-mongo`).

One practical workflow lesson: when an earlier Code0 chat session retained stale context from before the repository was connected, switching to a fresh chat session with explicit file paths resolved the confusion cleanly.

## 9. Specific Tasks Completed Using Code0

### Task 1: Backend Service-Layer Architecture (`requestController.js` → `requestService.js`)
- **How Code0 Helped**: Helped separate core business rules, MongoDB queries, and validation checks out of HTTP controllers into `backend/src/services/requestService.js` and `backend/src/utils/requestUtils.js`.
- **Independent Verification**: Walked through every exported service function (`expireStaleGrants`, `listRequests`, `createRequest`, `logRequestAction`, `getAlerts`, `transitionRequest`) and executed `npm test` in `backend/`.
- **Final Outcome**: Clear separation between thin Express controllers and service-layer invariants, making rules easier to read, test, and maintain.

### Task 2: Lazy Auto-Expiration, Atomic Transitions & `ACCESS_USED` Logging
- **How Code0 Helped**: Assisted in implementing `expireStaleGrants()` before read/write paths, conditional `findOneAndUpdate` predicates for `approve`/`deny`/`revoke`, and strict ownership + `expiresAt > now` checks inside `logRequestAction`.
- **Independent Verification**: Verified edge cases in `backend/tests/requests.test.js` (`403` for non-owners/self-approval, `409` for invalid/expired states, `EXPIRED` audit entry creation) and confirmed all **20/20** test cases pass.
- **Final Outcome**: Race-safe state transitions and chronological audit events (`REQUESTED`, `APPROVED`, `DENIED`, `ACCESS_USED`, `REVOKED`, `EXPIRED`) without an external cron scheduler.

### Task 3: Frontend Component & Styles Modularization
- **How Code0 Helped**: Helped break the React UI into focused components (`ActorSwitcher.jsx`, `LeadAlertsFeed.jsx`, `RequestForm.jsx`, `RequestQueue.jsx`, `ResourceRisk.jsx`), centralize fetch/header handling in `frontend/src/api/jitApi.js`, and split CSS into `frontend/src/index.css` and `frontend/src/styles/{base.css, components.css, layout.css}`.
- **Independent Verification**: Ran `npm run build` / `npm run dev` in `frontend/` and manually tested role switching, request submission, alerts feed updates, and error responses in the browser.
- **Final Outcome**: Maintainable modular React/CSS layout with centralized API calls and consistent error handling.

### Task 4: Test Verification, Root Cleanup & Session Context Recovery
- **How Code0 Helped**: Helped verify integration test edge cases and organize the repository cleanly (keeping backend and frontend packages separated inside their own folders). When an earlier session referenced stale pre-connection workspace context, restarted with a fresh Code0 chat session.
- **Independent Verification**: Ran `git ls-files` to align documentation with actual tracked files and confirmed `cd backend && npm test` passes **20/20** with `jit-mongo` running.
- **Final Outcome**: Clean repository layout, accurate test suite coverage, and verified documentation aligned with actual source files.

## Known Limitations & Production Roadmap

1. **Simulated Header-Based Actor Context**: Role and email identity are simulated through request headers (`actor.js` middleware) so reviewers can switch between Developer and Approver locally without login friction. Production deployments should replace this with signed **JWT / OAuth2 / OIDC** authentication.
2. **Lazy Expiration vs. Scheduled Expiry Worker**: Stale grants expire lazily on the next request API call (and `logRequestAction` still rejects grants where `expiresAt <= now`). High-scale systems that need immediate expiry alerts/webhooks should pair this with a background worker or MongoDB TTL/scheduler job.
3. **Embedded `auditTrail` & Partial Unique Index**: Storing `auditTrail` inside each `AccessRequest` document suits short-lived grants, whereas high-volume compliance logs should move to a dedicated append-only collection. Similarly, adding a MongoDB **partial unique index** on `{ requesterEmail, resourceId }` (for `status` in `['pending', 'active']`) would close any millisecond-level duplicate race between `exists()` and `create()`.
4. **Email Normalization Consistency**: `logRequestAction` explicitly calls `actor.email.toLowerCase()`, while `createRequest` and `transitionRequest` rely on the incoming `actor.email` already being normalized upstream.
