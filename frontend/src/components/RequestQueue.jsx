import { useState } from 'react'
import { jitRequest } from '../api/jitApi'
import ResourceRisk from './ResourceRisk'

const FILTERS = [
  'all',
  'pending',
  'active',
  'closed',
  'denied',
  'expired',
  'revoked',
]
const FILTER_LABELS = {
  all: 'All',
  pending: 'Pending',
  active: 'Active',
  closed: 'Closed',
  denied: 'Denied',
  expired: 'Expired',
  revoked: 'Revoked',
}
const SUMMARY_CARDS = [
  { key: 'pending', label: 'Pending review', icon: '◷' },
  { key: 'active', label: 'Active grants', icon: '↗' },
  { key: 'closed', label: 'Closed requests', icon: '✓' },
]

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

function AuditTrail({ entries = [] }) {
  return (
    <details className="audit-details">
      <summary>
        <span>Audit trail</span>
        <span className="audit-count">{entries.length} events</span>
      </summary>
      {entries.length ? (
        <ol className="audit-list">
          {entries.map((entry, index) => (
            <li key={`${entry.action}-${entry.timestamp}-${index}`}>
              <span className={`audit-marker audit-${entry.action.toLowerCase()}`} />
              <div className="audit-content">
                <div className="audit-title">
                  <strong>{entry.action}</strong>
                  <time dateTime={entry.timestamp}>{formatDate(entry.timestamp)}</time>
                </div>
                <span className="audit-actor">by {entry.actor}</span>
                {entry.note && <p>{entry.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="no-audit">No audit events recorded.</p>
      )}
    </details>
  )
}

function RequestCard({ request, role, email, onRefresh, stale }) {
  const [decisionNote, setDecisionNote] = useState('')
  const [actionNote, setActionNote] = useState('')
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)

  const resource =
    request.resourceId && typeof request.resourceId === 'object'
      ? request.resourceId
      : null
  const canApprove = role === 'approver' && request.status === 'pending'
  const canRevoke = role === 'approver' && request.status === 'active'
  const canLogAction =
    role === 'developer' &&
    request.requesterEmail?.toLowerCase() === email.trim().toLowerCase() &&
    request.status === 'active'

  async function submitDecision(action) {
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      await jitRequest(`/requests/${request._id}/${action}`, {
        role,
        email,
        method: 'PATCH',
        body: { note: decisionNote },
      })
      setDecisionNote('')
      const labels = { approve: 'approved', deny: 'denied', revoke: 'revoked' }
      setFeedback(`Request ${labels[action]} successfully.`)
      onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function logAction() {
    const note = actionNote.trim()
    if (note.length < 5 || note.length > 300) {
      setError('Action notes must be between 5 and 300 characters.')
      return
    }
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      await jitRequest(`/requests/${request._id}/actions`, {
        role,
        email,
        method: 'POST',
        body: { actionNote: note },
      })
      setActionNote('')
      setFeedback('Action added to the audit trail.')
      onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="request-card">
      <div className="request-card-header">
        <div className="resource-title">
          <span className="resource-symbol" aria-hidden="true">▦</span>
          <div>
            <h3>{resource?.name || 'Resource unavailable'}</h3>
            <span className="resource-environment">
              <span className="resource-environment-details">
                {resource?.environment || 'Unknown environment'}
                {resource?.maxDurationMinutes
                  ? ` · max ${resource.maxDurationMinutes} min`
                  : ''}
              </span>
              {resource && <ResourceRisk environment={resource.environment} />}
            </span>
          </div>
        </div>
        <span className={`status-badge status-${request.status}`}>
          <span />
          {request.status}
        </span>
      </div>

      <div className="request-details">
        <div><span>Requested by</span><strong>{request.requesterEmail}</strong></div>
        <div><span>Duration</span><strong>{request.durationMinutes} min</strong></div>
        <div><span>Reviewed by</span><strong>{request.reviewedBy || 'Awaiting review'}</strong></div>
        <div><span>Approved</span><strong>{formatDate(request.approvedAt)}</strong></div>
        <div><span>Expires</span><strong>{formatDate(request.expiresAt)}</strong></div>
      </div>

      <div className="request-reason">
        <span>Reason</span>
        <p>{request.reason}</p>
      </div>

      {canLogAction && (
        <div className="session-action">
          <div className="session-action-heading">
            <strong>Log Action</strong>
            <span>Record work performed during this active session.</span>
          </div>
          <div className="session-action-controls">
            <input
              value={actionNote}
              maxLength="300"
              onChange={(event) => setActionNote(event.target.value)}
              placeholder="Describe what you did (5–300 characters)"
              aria-label="Describe action performed"
            />
            <button className="button button-approve" type="button" disabled={busy || stale} onClick={logAction}>
              {busy ? 'Logging…' : 'Log Action'}
            </button>
          </div>
        </div>
      )}

      {role === 'approver' && (canApprove || canRevoke) && (
        <div className="decision-controls">
          <label>
            Decision note <span>(optional)</span>
            <input
              value={decisionNote}
              maxLength="300"
              onChange={(event) => setDecisionNote(event.target.value)}
              placeholder="Add context for the audit trail"
            />
          </label>
          <div className="decision-buttons">
            {canApprove && (
              <>
                <button className="button button-approve" type="button" disabled={busy || stale} onClick={() => submitDecision('approve')}>
                  Approve
                </button>
                <button className="button button-deny" type="button" disabled={busy || stale} onClick={() => submitDecision('deny')}>
                  Deny
                </button>
              </>
            )}
            {canRevoke && (
              <button className="button button-deny" type="button" disabled={busy || stale} onClick={() => submitDecision('revoke')}>
                Revoke
              </button>
            )}
          </div>
        </div>
      )}

      {error && <div className="feedback error" role="alert">{error}</div>}
      {feedback && <div className="feedback success" role="status">{feedback}</div>}
      <AuditTrail entries={request.auditTrail} />
    </article>
  )
}

export function RequestSummary({ summary }) {
  return (
    <section className="summary-grid" aria-label="Request summary">
      {SUMMARY_CARDS.map(({ key, label, icon }) => (
        <article className={`summary-card summary-${key}`} key={key}>
          <span className="summary-icon" aria-hidden="true">{icon}</span>
          <div><span>{label}</span><strong>{summary[key] ?? 0}</strong></div>
        </article>
      ))}
    </section>
  )
}

export default function RequestQueue({
  role,
  email,
  requests,
  loading,
  error,
  stale,
  filter,
  onFilterChange,
  onRefresh,
}) {
  return (
    <>
      <section className="queue-panel" aria-label="Access requests">
        <div className="queue-heading">
          <div>
            <p className="eyebrow">ACCESS ACTIVITY</p>
            <h2>Requests queue</h2>
          </div>
          <button
            className="button button-secondary refresh-button"
            type="button"
            onClick={onRefresh}
            disabled={loading}
          >
            <span className={loading ? 'refresh-icon spinning' : 'refresh-icon'} aria-hidden="true">↻</span>
            {loading ? 'Refreshing' : 'Refresh'}
          </button>
        </div>

        <div className="filter-tabs" role="tablist" aria-label="Filter requests">
          {FILTERS.map((status) => (
            <button
              className={filter === status ? 'filter-tab selected' : 'filter-tab'}
              key={status}
              type="button"
              role="tab"
              aria-selected={filter === status}
              onClick={() => onFilterChange(status)}
            >
              {FILTER_LABELS[status]}
            </button>
          ))}
        </div>

        {error && <div className="feedback error" role="alert">{error}</div>}
        {stale && (
          <div className="feedback error" role="status">
            Request data may be stale. Actions are disabled until a refresh succeeds.
          </div>
        )}
        {loading ? (
          <div className="queue-message"><span className="loader" />Loading access activity…</div>
        ) : requests.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">⌁</span>
            <h3>No {filter === 'all' ? '' : `${filter} `}requests yet</h3>
            <p>When access is requested, it will appear here with its audit trail.</p>
          </div>
        ) : (
          <div className="request-list">
            {requests.map((request) => (
              <RequestCard
                key={request._id}
                request={request}
                role={role}
                email={email}
                onRefresh={onRefresh}
                stale={stale}
              />
            ))}
          </div>
        )}
      </section>
    </>
  )
}
