# Just-In-Time (JIT) Temporary Access & Audit Portal

A full-stack MERN portal for managing **time-bound, auditable temporary access** to `dev`, `staging`, and `prod` resources. Instead of granting standing privileges to sensitive environments, the portal enforces a strict **request -> approve -> use (logged) -> revoke / auto-expire** lifecycle backed by an append-only audit trail and real-time lead visibility.

---

## 1. Problem & Lifecycle Overview

Standing access to production databases or sensitive infrastructure expands blast radius and complicates compliance. This portal replaces permanent permissions with controlled, temporary grants:

1. **Request (`developer`):** A developer requests access to a resource for a bounded duration (capped by the resource's `maxDurationMinutes`) along with a clear justification.
2. **Review (`approver`):** Approvers review incoming requests—with **Critical (`prod`)** and **High (`staging`)** requests surfaced in the **Lead Alerts & Activity Feed**—and either **Approve** or **Deny** with an optional note. Self-approval is strictly blocked.
3. **Active Session & Action Logging (`developer`):** Approved grants remain `active` until `expiresAt`. While active, the owning developer can record `ACCESS_USED` audit entries documenting actions performed during the window.
4. **Revocation & Auto-Expiry:** Approvers can immediately **Revoke** an active grant at any time. Once `expiresAt` passes, the backend's lazy-expiry sweep automatically marks stale grants `expired` and appends an `EXPIRED` audit entry.

---

## 2. Security Guardrails & Core Invariants

| Guardrail | Enforcement | Status Code |
| --- | --- | --- |
| **Developer-Only Requests** | Only actors with `x-actor-role: developer` can submit access requests | `403 Forbidden` |
| **No Self-Approval** | Requesters cannot approve their own requests (`requesterEmail === actor.email`) | `403 Forbidden` |
| **Duplicate Blocking** | Blocks concurrent `pending` or `active` requests for the same requester + resource | `409 Conflict` |
| **Input & Duration Bounds** | Validates MongoDB `ObjectId`, reason length (`>= 10` chars), and `5 <= durationMinutes <= maxDurationMinutes` | `400 Bad Request` |
| **Atomic State Machine** | Permits only `pending -> active/denied` and `active -> revoked/expired` | `409 Conflict` |
| **Lazy Auto-Expiration** | Automatically expires stale `active` grants (`expiresAt <= now`) on read/action checks | Automatic |
| **Risk-Based Tagging** | Resources ordered `dev -> staging -> prod` and badged **Standard**, **High**, and **Critical** | UI + API |
| **Audit Trail Integrity** | Appends `REQUESTED`, `APPROVED`, `DENIED`, `REVOKED`, `EXPIRED`, and `ACCESS_USED` with `actor`, `timestamp`, and `note` | Persistent |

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
│   │   ├── config/
│   │   │   ├── db.js                 # MongoDB connection helper
│   │   │   └── seed.js               # Starter dev/staging/prod resources
│   │   ├── controllers/
│   │   │   ├── resourceController.js # Resource listing
│   │   │   └── requestController.js  # Lifecycle, alerts, lazy-expiry, action logs
│   │   ├── middleware/
│   │   │   ├── actor.js              # x-actor-role & x-actor-email parsing
│   │   │   └── errorHandler.js       # Centralized error responses
│   │   ├── models/
│   │   │   ├── Resource.js
│   │   │   └── AccessRequest.js
│   │   ├── routes/
│   │   │   ├── resourceRoutes.js
│   │   │   └── requestRoutes.js
│   │   └── app.js                    # Express app wiring
│   ├── tests/
│   │   └── requests.test.js          # Integration test suite (17+ cases)
│   ├── .env.example
│   ├── package.json
│   └── server.js
├── frontend/
│   ├── src/
│   │   ├── api/                      # API client with actor headers
│   │   ├── components/               # Forms, Queue, Audit Trail, Lead Alerts
│   │   ├── App.jsx
│   │   └── main.jsx
│   └── package.json
├── .gitignore
└── README.md
```

---

## 5. Local Setup & Running the App

### Prerequisites

- **Node.js** v18+ (required for `node:test` and native `fetch`)
- **MongoDB** (local instance or MongoDB Atlas connection URI)

### Step 1: Clone & Start the Backend

```bash
git clone https://github.com/shudhanshu2708/JIT-Just-In-Time-Temporary-Access-Audit-Portal.git
cd JIT-Just-In-Time-Temporary-Access-Audit-Portal/backend
npm install
```

Create `backend/.env` using `backend/.env.example`:

```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/jit_access_portal
```

Start the API server (connects to MongoDB and automatically seeds starter resources):

```bash
npm run dev
# Or for production:
npm start
```

Verify health check: `http://localhost:5000/api/health`

### Step 2: Run Backend Integration Tests

```bash
cd backend
npm test
```

Validates health checks, resource ordering, input validation, duplicate blocking, RBAC/self-approval guards, approve/deny/revoke transitions, status filtering, summary counts, lazy expiration, `ACCESS_USED` action logging, and Lead Alerts.

### Step 3: Start the Frontend

Open a second terminal:

```bash
cd JIT-Just-In-Time-Temporary-Access-Audit-Portal/frontend
npm install
npm run dev
```

Open the local URL printed by Vite (default: `http://localhost:5173`).

> **Optional:** Set `VITE_API_URL` in `frontend/.env` if your backend runs on an address other than `http://localhost:5000/api`.

Run lint and production build verification:

```bash
npm run lint
npm run build
```

---

## 6. API Reference

| Method | Endpoint | Allowed Role | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health check endpoint |
| `GET` | `/api/resources` | Public | List seeded resources ordered `dev -> staging -> prod`, then name |
| `GET` | `/api/requests` | Public | List requests (`?status=pending\|active\|closed\|denied\|expired\|revoked`), triggers lazy expiry, returns `{ pending, active, closed }` summary |
| `GET` | `/api/requests/alerts` | Approver | Returns `pendingCritical` (`prod`/`staging` pending requests) and latest 10 `recentEvents` |
| `POST` | `/api/requests` | Developer | Create a new `pending` temporary access request |
| `PATCH` | `/api/requests/:id/approve` | Approver | Approve a `pending` request (sets `approvedAt` & `expiresAt`; blocks self-approval) |
| `PATCH` | `/api/requests/:id/deny` | Approver | Deny a `pending` request with an optional decision note |
| `PATCH` | `/api/requests/:id/revoke` | Approver | Revoke an `active` request immediately and update `expiresAt` |
| `POST` | `/api/requests/:id/actions` | Developer (owner) | Append an `ACCESS_USED` audit entry on the requester's own `active` grant |

### Actor Headers (Simulated RBAC)

The API identifies the caller via custom request headers:

- **Developer:** `x-actor-role: developer`, `x-actor-email: dev@company.com`
- **Approver:** `x-actor-role: approver`, `x-actor-email: lead@company.com`

---

## 7. Quick Demo Walkthrough

1. **Submit Request:** Select `developer` (`dev@company.com`), choose a resource (e.g., `prod-readonly-db` or `dev-app-logs`), enter a valid duration and reason (`>= 10` characters), and submit. The request appears as `pending` with a `REQUESTED` audit entry.
2. **Verify RBAC Guardrails:** Attempt to approve as `developer`—blocked (`403`). Switch to `approver` (`lead@company.com`)—the Request Access form is restricted for approvers, and the **Lead Alerts & Activity Feed** highlights pending Critical/High-Risk requests.
3. **Approve & Log Session Activity:** Approve the request as `lead@company.com`. Switch back to `dev@company.com` and use **Log Action** to record an `ACCESS_USED` event while the grant is `active`.
4. **Revoke / Expire & Audit:** Switch to `lead@company.com` to **Revoke** the active grant (or let `expiresAt` elapse and click **Refresh** to trigger lazy expiry), then inspect the complete `auditTrail` history.

---

## 8. Code0 Development Notes

- Built iteratively using **Code0 Chat** inside VS Code across backend architecture, `node:test` integration tests, React/Vite UI, RBAC & self-approval guardrails, and the **Lead Alerts & Activity Feed + `ACCESS_USED`** audit upgrade.
- Resolved an initial Tasks-runner repository checkout issue by cleaning up the workspace setup, linking the GitHub `origin` remote, and executing edits directly in Chat mode.
- Kept `.code0/`, `node_modules/`, and `backend/.env` out of version control via `.gitignore`.
