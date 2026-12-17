# Just-In-Time (JIT) Temporary Access & Audit Portal

A full-stack MERN portal built to manage **time-bound, auditable temporary access** to `dev`, `staging`, and `prod` resources. Instead of giving developers standing permissions to sensitive environments, this portal enforces strict **request -> approve -> use (logged) -> revoke/auto-expire** workflows with an immutable-style audit trail and real-time lead visibility.

---

## 1. What It Solves & How It Works

Permanent standing access to production databases or sensitive namespaces is a major security risk. This portal replaces standing privileges with a controlled **Just-In-Time (JIT)** lifecycle:

1. **Request (`developer`):** A developer submits a temporary access request for a specific resource, specifying a bounded duration (within the resource's `maxDurationMinutes`) and a clear business reason.
2. **Review (`approver`):** A lead/approver reviews pending requests—with **Critical (`prod`)** and **High (`staging`)** risk requests highlighted in the **Lead Alerts & Activity Feed**—and can **Approve** or **Deny** with an optional decision note. Self-approval is blocked.
3. **Active Session & Action Logging (`developer`):** Once approved, the grant stays `active` until `expiresAt`. During this active window, the owning developer can log `ACCESS_USED` entries describing actions performed.
4. **Revocation or Auto-Expiry:** Approvers can immediately **Revoke** an active grant at any time. If the window lapses, the backend's lazy-expiry mechanism automatically transitions stale `active` grants to `expired` and records an `EXPIRED` audit entry.

---

## 2. Security Guardrails & Core Invariants

- **Developer-Only Request Creation:** Only actors with `x-actor-role: developer` can create access requests (`approver` receives `403 Forbidden`).
- **No Self-Approval:** An actor cannot approve their own request (`requesterEmail === actor.email` returns `403 Forbidden`).
- **Duplicate Request Blocking:** Prevents a developer from holding duplicate `pending` or `active` requests for the same resource (`409 Conflict`).
- **Strict Input & Duration Validation:** Enforces valid MongoDB `ObjectId`, minimum reason length (`>= 10` chars), integer `durationMinutes >= 5`, and resource-level `maxDurationMinutes` (`400 Bad Request`).
- **Atomic State Transitions:** Only allows valid transitions (`pending` -> `active` / `denied`, `active` -> `revoked` / `expired`). Invalid transitions return `409 Conflict`.
- **Automatic Lazy Expiration:** Stale `active` grants (`expiresAt <= now`) automatically expire on read/action checks, appending an `EXPIRED` audit entry.
- **Environment Risk Tagging:** Resources are ordered `dev` -> `staging` -> `prod` and badged as **Standard** (`dev`), **High** (`staging`), or **Critical** (`prod`).
- **Immutable-Style Audit Trail:** Every lifecycle event (`REQUESTED`, `APPROVED`, `DENIED`, `REVOKED`, `EXPIRED`, `ACCESS_USED`) is recorded with `actor`, `timestamp`, and `note`.

---

## 3. Tech Stack

- **Backend:** Node.js, Express, MongoDB, Mongoose
- **Frontend:** React 19, Vite 8
- **Testing:** Node.js built-in test runner (`node:test`, `node:assert/strict`)
- **Tooling:** Git, GitHub, ESLint, Code0

---

## 4. Project Structure

```text
jit-access-portal/
├── backend/
│   ├── src/
│   │   ├── config/          # DB connection & starter resource seeding
│   │   ├── controllers/     # Resource & request lifecycle controllers
│   │   ├── middleware/      # Actor header parsing & error handling
│   │   ├── models/          # Resource & AccessRequest Mongoose schemas
│   │   ├── routes/          # Express route definitions
│   │   └── app.js           # Express app setup
│   ├── tests/
│   │   └── requests.test.js # Integration tests (node:test)
│   ├── .env.example
│   ├── package.json
│   └── server.js
├── frontend/
│   ├── src/
│   │   ├── api/             # API client with actor headers
│   │   ├── components/      # Request form, queue, audit trail, lead alerts
│   │   ├── App.jsx
│   │   └── main.jsx
│   └── package.json
├── .gitignore
└── README.md
```

---

## 5. How to Run Locally

### Prerequisites
- Node.js (v18+ recommended for `node:test` and built-in `fetch`)
- MongoDB (local instance or MongoDB Atlas URI)

### Step 1: Clone & Start Backend

```bash
git clone [https://github.com/shudhanshu2708/JIT-Just-In-Time-Temporary-Access-Audit-Portal.git](https://github.com/shudhanshu2708/JIT-Just-In-Time-Temporary-Access-Audit-Portal.git)
cd JIT-Just-In-Time-Temporary-Access-Audit-Portal/backend
npm install
```

Create `backend/.env` based on `backend/.env.example`:

```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/jit_access_portal
```

Start the API server (automatically connects to MongoDB and seeds starter resources):

```bash
npm run dev
# or for production:
npm start
```

Verify health endpoint: `http://localhost:5000/api/health`

### Step 2: Run Automated Backend Tests

```bash
cd backend
npm test
```

Runs the full `node:test` integration suite covering health checks, resource ordering, validation, duplicate blocking, RBAC/self-approval enforcement, approve/deny/revoke transitions, filtering, summary counts, stale-grant auto-expiry, `ACCESS_USED` logging, and Lead Alerts.

### Step 3: Start Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:5173`).

> Optional: Set `VITE_API_URL` in `frontend/.env` if your backend runs on a URL other than `http://localhost:5000/api`.

To run lint and production build verification:

```bash
npm run lint
npm run build
```

---

## 6. API Endpoints

| Method | Endpoint | Allowed Role | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API health check |
| `GET` | `/api/resources` | Public | List seeded resources ordered `dev` -> `staging` -> `prod`, then name |
| `GET` | `/api/requests` | Public | List requests (`?status=pending\|active\|closed\|denied\|expired\|revoked`), triggers lazy expiry, and returns `{ pending, active, closed }` summary |
| `GET` | `/api/requests/alerts` | Approver | Returns `pendingCritical` (`prod`/`staging` pending requests) and latest 10 `recentEvents` |
| `POST` | `/api/requests` | Developer | Create a new `pending` temporary access request |
| `PATCH` | `/api/requests/:id/approve` | Approver | Approve a `pending` request (sets `approvedAt` & `expiresAt`; blocks self-approval) |
| `PATCH` | `/api/requests/:id/deny` | Approver | Deny a `pending` request with optional note |
| `PATCH` | `/api/requests/:id/revoke` | Approver | Revoke an `active` request immediately and update `expiresAt` |
| `POST` | `/api/requests/:id/actions` | Developer (owner) | Log an `ACCESS_USED` audit entry on the requester's own `active` grant |

### Actor Headers (Simulated RBAC)

Every API request identifies the current actor using custom headers:

- **Developer:**
  - `x-actor-role: developer`
  - `x-actor-email: dev@company.com`
- **Approver:**
  - `x-actor-role: approver`
  - `x-actor-email: lead@company.com`

---

## 7. Quick Demo Walkthrough

1. **Developer Request:** Select role `developer` (`dev@company.com`), pick a resource (e.g., `prod-readonly-db` or `dev-app-logs`), enter duration and reason (`>= 10` characters), and submit. Status becomes `pending` with a `REQUESTED` audit entry.
2. **Guardrail Verification:** Switch to `approver` (`lead@company.com`)—the Request Access form is restricted for approvers, and the **Lead Alerts & Activity Feed** highlights pending Critical/High-Risk requests.
3. **Approve & Log Action:** Approve the request as `lead@company.com`. Switch back to `dev@company.com` and use **Log Action** to record an `ACCESS_USED` event while the grant is `active`.
4. **Revoke / Auto-Expire & Audit:** Switch to `lead@company.com` to **Revoke** the active grant (or let `expiresAt` pass and click **Refresh** to trigger lazy expiry). Inspect the full `auditTrail` timeline.

---

## 8. Code0 Development Notes

- Built incrementally with **Code0 Chat** in VS Code across backend architecture, integration tests (`node:test`), React/Vite frontend, RBAC & self-approval guardrails, and the **Lead Alerts & Activity Feed + `ACCESS_USED`** audit upgrade.
- Resolved an initial Tasks-runner repository checkout issue by linking the GitHub `origin` remote and executing edits directly in Chat mode.
- Excluded `.code0/`, `node_modules/`, and `backend/.env` from version control via `.gitignore`.
