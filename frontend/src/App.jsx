import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'

const API_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
).replace(/\/+$/, '')

const FILTERS = [
  'all',
  'pending',
  'active',
  'closed',
  'denied',
  'expired',
  'revoked',
]

const EMPTY_SUMMARY = { pending: 0, active: 0, closed: 0 }

async function apiRequest(path, { role, email, method = 'GET', body } = {}) {
  const headers = {
    'x-actor-role': role,
    'x-actor-email': email,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    const message = data.error || 'The request could not be completed.'
    throw new Error(`HTTP ${response.status}: ${message}`)
  }

  return data
}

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

function titleCase(value) {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function RiskBadge({ environment }) {
  const risk =
    environment === 'prod'
      ? { label: 'Critical', className: 'critical' }
      : environment === 'staging'
        ? { label: 'High', className: 'high' }
        : { label: 'Standard', className: 'standard' }

  return <span className={`risk-badge risk-${risk.className}`}>{risk.label}</span>
}

function App() {
  const [role, setRole] = useState('developer')
  const [email, setEmail] = useState('dev@company.com')
  const [filter, setFilter] = useState('all')
  const [resources, setResources] = useState([])
  const [requests, setRequests] = useState([])
  const [summary, setSummary] = useState(EMPTY_SUMMARY)
  const [alerts, setAlerts] = useState({ pendingCritical: [], recentEvents: [] })
  const [alertsError, setAlertsError] = useState('')
  const [loadingAlerts, setLoadingAlerts] = useState(false)
  const [selectedResource, setSelectedResource] = useState('')
  const [durationMinutes, setDurationMinutes] = useState('')
  const [reason, setReason] = useState('')
  const [decisionNotes, setDecisionNotes] = useState({})
  const [actionNotes, setActionNotes] = useState({})
  const [actionFeedback, setActionFeedback] = useState({})
  const [resourceError, setResourceError] = useState('')
  const [requestError, setRequestError] = useState('')
  const [formError, setFormError] = useState('')
  const [actionError, setActionError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [loadingResources, setLoadingResources] = useState(true)
  const [loadingRequests, setLoadingRequests] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [busyRequestId, setBusyRequestId] = useState('')
  const [busyActionId, setBusyActionId] = useState('')

  const activeResource = useMemo(
    () => resources.find((resource) => resource._id === selectedResource),
    [resources, selectedResource],
  )

  const loadResources = useCallback(async () => {
    setLoadingResources(true)
    setResourceError('')
    try {
      const data = await apiRequest('/resources', { role, email })
      setResources(data.resources || [])
      setSelectedResource((current) =>
        data.resources?.some((resource) => resource._id === current)
          ? current
          : data.resources?.[0]?._id || '',
      )
    } catch (error) {
      setResourceError(error.message)
    } finally {
      setLoadingResources(false)
    }
  }, [email, role])

  const loadRequests = useCallback(async () => {
    setLoadingRequests(true)
    setRequestError('')
    try {
      const query = new URLSearchParams({ status: filter })
      const data = await apiRequest(`/requests?${query}`, { role, email })
      setRequests(data.requests || [])
      setSummary(data.summary || EMPTY_SUMMARY)
    } catch (error) {
      setRequestError(error.message)
    } finally {
      setLoadingRequests(false)
    }
  }, [email, filter, role])

  const loadAlerts = useCallback(async () => {
    if (role !== 'approver') {
      setAlerts({ pendingCritical: [], recentEvents: [] })
      setAlertsError('')
      setLoadingAlerts(false)
      return
    }

    setLoadingAlerts(true)
    setAlertsError('')
    try {
      const data = await apiRequest('/requests/alerts', { role, email })
      setAlerts({
        pendingCritical: data.pendingCritical || [],
        recentEvents: data.recentEvents || [],
      })
    } catch (error) {
      setAlertsError(error.message)
    } finally {
      setLoadingAlerts(false)
    }
  }, [email, role])

  useEffect(() => {
    loadResources()
  }, [loadResources])

  useEffect(() => {
    loadRequests()
  }, [loadRequests])

  useEffect(() => {
    loadAlerts()
  }, [loadAlerts])

  function changeRole(event) {
    const nextRole = event.target.value
    setRole(nextRole)
    setEmail(nextRole === 'approver' ? 'lead@company.com' : 'dev@company.com')
  }

  async function submitRequest(event) {
    event.preventDefault()
    setFormError('')
    setSuccessMessage('')

    const parsedDuration = Number(durationMinutes)
    if (!selectedResource) {
      setFormError('Choose a resource before submitting your request.')
      return
    }
    if (
      durationMinutes.trim() === '' ||
      !Number.isSafeInteger(parsedDuration) ||
      parsedDuration < 5
    ) {
      setFormError('Duration must be a whole number of at least 5 minutes.')
      return
    }
    if (
      activeResource &&
      parsedDuration > activeResource.maxDurationMinutes
    ) {
      setFormError(
        `This resource allows a maximum of ${activeResource.maxDurationMinutes} minutes.`,
      )
      return
    }
    if (reason.trim().length < 10) {
      setFormError('Please provide a reason of at least 10 characters.')
      return
    }

    setSubmitting(true)
    try {
      await apiRequest('/requests', {
        role,
        email,
        method: 'POST',
        body: {
          resourceId: selectedResource,
          durationMinutes: parsedDuration,
          reason: reason.trim(),
        },
      })
      setReason('')
      setSuccessMessage('Your access request was submitted.')
      await loadRequests()
    } catch (error) {
      setFormError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function performAction(accessRequest, action) {
    setActionError('')
    setSuccessMessage('')
    setBusyRequestId(accessRequest._id)
    try {
      await apiRequest(`/requests/${accessRequest._id}/${action}`, {
        role,
        email,
        method: 'PATCH',
        body: { note: decisionNotes[accessRequest._id] || '' },
      })
      setDecisionNotes((current) => ({ ...current, [accessRequest._id]: '' }))
      const actionLabel = {
        approve: 'approved',
        deny: 'denied',
        revoke: 'revoked',
      }[action]
      setSuccessMessage(`Request ${actionLabel} successfully.`)
      await loadRequests()
      await loadAlerts()
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusyRequestId('')
    }
  }

  async function logActiveAction(accessRequest) {
    const actionNote = (actionNotes[accessRequest._id] || '').trim()
    if (actionNote.length < 5 || actionNote.length > 300) {
      setActionFeedback((current) => ({
        ...current,
        [accessRequest._id]: {
          type: 'error',
          message: 'Action notes must be between 5 and 300 characters.',
        },
      }))
      return
    }

    setBusyActionId(accessRequest._id)
    setActionFeedback((current) => ({
      ...current,
      [accessRequest._id]: null,
    }))
    try {
      await apiRequest(`/requests/${accessRequest._id}/actions`, {
        role,
        email,
        method: 'POST',
        body: { actionNote },
      })
      setActionNotes((current) => ({ ...current, [accessRequest._id]: '' }))
      setActionFeedback((current) => ({
        ...current,
        [accessRequest._id]: {
          type: 'success',
          message: 'Action added to the audit trail.',
        },
      }))
      await loadRequests()
    } catch (error) {
      setActionFeedback((current) => ({
        ...current,
        [accessRequest._id]: { type: 'error', message: error.message },
      }))
    } finally {
      setBusyActionId('')
    }
  }

  async function refreshDashboard() {
    await loadRequests()
    if (role === 'approver') await loadAlerts()
  }

  return (
    <div className="portal-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="JIT Access Portal home">
          <span className="brand-mark" aria-hidden="true">J</span>
          <span>
            <strong>Access Desk</strong>
            <small>JUST-IN-TIME PORTAL</small>
          </span>
        </a>
        <div className="topbar-meta">
          <span className="connection-dot" />
          <span>Temporary access, fully audited</span>
        </div>
      </header>

      <main className="page-content">
        <section className="page-heading">
          <div>
            <p className="eyebrow">SECURE ACCESS WORKSPACE</p>
            <h1>Access, on your terms.</h1>
            <p className="page-subtitle">
              Request just enough access for just enough time. Every decision is
              recorded.
            </p>
          </div>
          <section className="actor-card" aria-label="Request identity">
            <div className="actor-card-heading">
              <span className="actor-avatar" aria-hidden="true">
                {email.trim().charAt(0).toUpperCase() || 'U'}
              </span>
              <div>
                <strong>Working as</strong>
                <small>Identity is sent with each API request</small>
              </div>
            </div>
            <label>
              Role
              <select value={role} onChange={changeRole}>
                <option value="developer">Developer</option>
                <option value="approver">Approver</option>
              </select>
            </label>
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
              />
            </label>
          </section>
        </section>

        <section className="summary-grid" aria-label="Request summary">
          {[
            { key: 'pending', label: 'Pending review', icon: '◷' },
            { key: 'active', label: 'Active grants', icon: '↗' },
            { key: 'closed', label: 'Closed requests', icon: '✓' },
          ].map((item) => (
            <article className={`summary-card summary-${item.key}`} key={item.key}>
              <span className="summary-icon" aria-hidden="true">{item.icon}</span>
              <div>
                <span>{item.label}</span>
                <strong>{summary[item.key] ?? 0}</strong>
              </div>
            </article>
          ))}
        </section>

        {role === 'approver' && (
          <section className="lead-feed-panel" aria-label="Lead alerts and activity feed">
            <div className="lead-feed-header">
              <div>
                <p className="eyebrow">OVERSIGHT</p>
                <h2>Lead Alerts &amp; Activity Feed</h2>
                <p>High-risk requests and the latest audit events across the system.</p>
              </div>
              <span className="lead-alert-count">
                {alerts.pendingCritical.length} high-risk pending
              </span>
            </div>

            {alertsError && <div className="feedback error" role="alert">{alertsError}</div>}

            {loadingAlerts ? (
              <div className="lead-feed-loading">
                <span className="loader" />
                Loading lead alerts…
              </div>
            ) : (
              <div className="lead-feed-grid">
                <section className="critical-alerts" aria-label="Critical and high-risk pending requests">
                  <div className="critical-alert-banner">
                    <span className="critical-alert-mark" aria-hidden="true">!</span>
                    <div>
                      <strong>
                        {alerts.pendingCritical.length
                          ? `${alerts.pendingCritical.length} high-risk request${alerts.pendingCritical.length === 1 ? '' : 's'} need attention`
                          : 'No high-risk requests waiting'}
                      </strong>
                      <span>Production and staging access requests</span>
                    </div>
                  </div>
                  {alerts.pendingCritical.length ? (
                    <ul className="critical-alert-list">
                      {alerts.pendingCritical.map((alert) => {
                        const resource =
                          alert.resourceId && typeof alert.resourceId === 'object'
                            ? alert.resourceId
                            : null
                        return (
                          <li key={alert._id}>
                            <div>
                              <strong>{resource?.name || 'Resource unavailable'}</strong>
                              <span>{alert.requesterEmail} · {alert.durationMinutes} min</span>
                            </div>
                            <div className="critical-alert-meta">
                              {resource && <RiskBadge environment={resource.environment} />}
                              <time>{formatDate(alert.createdAt)}</time>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <p className="feed-empty">New high-risk requests will appear here.</p>
                  )}
                </section>

                <section className="recent-activity" aria-label="Recent audit events">
                  <div className="feed-section-heading">
                    <h3>Recent activity</h3>
                    <span>{alerts.recentEvents.length} latest events</span>
                  </div>
                  {alerts.recentEvents.length ? (
                    <ol className="recent-event-list">
                      {alerts.recentEvents.map((event, index) => (
                        <li key={`${event.requestId}-${event.timestamp}-${index}`}>
                          <span className={`event-marker event-${event.action.toLowerCase()}`} />
                          <div className="event-content">
                            <div className="event-title">
                              <strong>{event.action.replaceAll('_', ' ')}</strong>
                              <time>{formatDate(event.timestamp)}</time>
                            </div>
                            <span>
                              {event.resourceName || 'Unknown resource'}
                              {event.environment ? ` · ${event.environment}` : ''}
                              {' · by '}{event.actor}
                            </span>
                            {event.note && <p>{event.note}</p>}
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="feed-empty">Audit events will appear here as requests change.</p>
                  )}
                </section>
              </div>
            )}
          </section>
        )}

        <div className="workspace-grid">
          <aside className="request-panel">
            <div className="section-heading">
              <div>
                <p className="eyebrow">NEW REQUEST</p>
                <h2>Request access</h2>
              </div>
              <span className="heading-icon" aria-hidden="true">＋</span>
            </div>
            <p className="panel-intro">
              Select a resource and tell the approver what you need.
            </p>

            {resourceError && (
              <div className="feedback error" role="alert">{resourceError}</div>
            )}

            {role === 'approver' ? (
              <div className="role-notice" role="status">
                <span className="role-notice-icon" aria-hidden="true">i</span>
                <h3>Approvers can’t submit access requests</h3>
                <p>
                  Switch to a developer role to request temporary access. Your
                  approver permissions will still be available in the queue.
                </p>
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => {
                    setRole('developer')
                    setEmail('dev@company.com')
                  }}
                >
                  Switch to developer
                </button>
              </div>
            ) : (
              <form className="request-form" onSubmit={submitRequest}>
              <label>
                Resource
                <select
                  value={selectedResource}
                  onChange={(event) => setSelectedResource(event.target.value)}
                  disabled={loadingResources || resources.length === 0}
                  required
                >
                  {resources.length === 0 && (
                    <option value="">
                      {loadingResources ? 'Loading resources…' : 'No resources available'}
                    </option>
                  )}
                  {resources.map((resource) => (
                    <option key={resource._id} value={resource._id}>
                      {resource.name} · {resource.environment}
                    </option>
                  ))}
                </select>
                {activeResource && (
                  <span className="field-hint">
                    <span className="resource-risk-line">
                      <span>{titleCase(activeResource.environment)} environment</span>
                      <RiskBadge environment={activeResource.environment} />
                      <span>Up to {activeResource.maxDurationMinutes} minutes</span>
                    </span>
                  </span>
                )}
              </label>

              <label>
                Duration
                <div className="input-suffix">
                  <input
                    type="number"
                    min="5"
                    max={activeResource?.maxDurationMinutes}
                    step="1"
                    value={durationMinutes}
                    onChange={(event) => setDurationMinutes(event.target.value)}
                    placeholder="60"
                    required
                  />
                  <span>minutes</span>
                </div>
                {activeResource && (
                  <span className="field-hint">
                    Maximum {activeResource.maxDurationMinutes} minutes
                  </span>
                )}
              </label>

              <label>
                Business reason
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  minLength="10"
                  maxLength="500"
                  rows="4"
                  placeholder="What task requires this access?"
                  required
                />
                <span className="field-hint">
                  {reason.trim().length}/500 characters · at least 10 required
                </span>
              </label>

              {formError && <div className="feedback error" role="alert">{formError}</div>}
              <button
                className="button button-primary submit-button"
                type="submit"
                disabled={submitting || loadingResources || !email.trim()}
              >
                {submitting ? 'Submitting…' : 'Submit access request'}
                {!submitting && <span aria-hidden="true">→</span>}
              </button>
              </form>
            )}
          </aside>

          <section className="queue-panel" aria-label="Access requests">
            <div className="queue-heading">
              <div>
                <p className="eyebrow">ACCESS ACTIVITY</p>
                <h2>Requests queue</h2>
              </div>
              <button
                className="button button-secondary refresh-button"
                type="button"
                onClick={refreshDashboard}
                disabled={loadingRequests || loadingAlerts}
              >
                <span className={loadingRequests || loadingAlerts ? 'refresh-icon spinning' : 'refresh-icon'} aria-hidden="true">↻</span>
                {loadingRequests || loadingAlerts ? 'Refreshing' : 'Refresh'}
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
                  onClick={() => setFilter(status)}
                >
                  {titleCase(status)}
                </button>
              ))}
            </div>

            {requestError && <div className="feedback error" role="alert">{requestError}</div>}
            {actionError && <div className="feedback error" role="alert">{actionError}</div>}
            {successMessage && <div className="feedback success" role="status">{successMessage}</div>}

            {loadingRequests ? (
              <div className="queue-message">
                <span className="loader" />
                Loading access activity…
              </div>
            ) : requests.length === 0 ? (
              <div className="empty-state">
                <span className="empty-icon" aria-hidden="true">⌁</span>
                <h3>No {filter === 'all' ? '' : `${filter} `}requests yet</h3>
                <p>When access is requested, it will appear here with its audit trail.</p>
              </div>
            ) : (
              <div className="request-list">
                {requests.map((accessRequest) => {
                  const resource =
                    accessRequest.resourceId && typeof accessRequest.resourceId === 'object'
                      ? accessRequest.resourceId
                      : null
                  const canApprove = role === 'approver' && accessRequest.status === 'pending'
                  const canRevoke = role === 'approver' && accessRequest.status === 'active'
                  const isOwner =
                    accessRequest.requesterEmail?.toLowerCase() === email.trim().toLowerCase()
                  const canLogAction =
                    role === 'developer' &&
                    isOwner &&
                    accessRequest.status === 'active'

                  return (
                    <article className="request-card" key={accessRequest._id}>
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
                              {resource && <RiskBadge environment={resource.environment} />}
                            </span>
                          </div>
                        </div>
                        <span className={`status-badge status-${accessRequest.status}`}>
                          <span />
                          {accessRequest.status}
                        </span>
                      </div>

                      <div className="request-details">
                        <div>
                          <span>Requested by</span>
                          <strong>{accessRequest.requesterEmail}</strong>
                        </div>
                        <div>
                          <span>Duration</span>
                          <strong>{accessRequest.durationMinutes} min</strong>
                        </div>
                        <div>
                          <span>Reviewed by</span>
                          <strong>{accessRequest.reviewedBy || 'Awaiting review'}</strong>
                        </div>
                        <div>
                          <span>Approved</span>
                          <strong>{formatDate(accessRequest.approvedAt)}</strong>
                        </div>
                        <div>
                          <span>Expires</span>
                          <strong>{formatDate(accessRequest.expiresAt)}</strong>
                        </div>
                      </div>

                      <div className="request-reason">
                        <span>Reason</span>
                        <p>{accessRequest.reason}</p>
                      </div>

                      {canLogAction && (
                        <div className="session-action">
                          <div className="session-action-heading">
                            <strong>Log Action</strong>
                            <span>Record work performed during this active session.</span>
                          </div>
                          <div className="session-action-controls">
                            <input
                              value={actionNotes[accessRequest._id] || ''}
                              maxLength="300"
                              onChange={(event) =>
                                setActionNotes((current) => ({
                                  ...current,
                                  [accessRequest._id]: event.target.value,
                                }))
                              }
                              placeholder="Describe what you did (5–300 characters)"
                              aria-label="Describe action performed"
                            />
                            <button
                              className="button button-approve"
                              type="button"
                              disabled={busyActionId === accessRequest._id}
                              onClick={() => logActiveAction(accessRequest)}
                            >
                              {busyActionId === accessRequest._id ? 'Logging…' : 'Log Action'}
                            </button>
                          </div>
                          {actionFeedback[accessRequest._id] && (
                            <div
                              className={`feedback ${actionFeedback[accessRequest._id].type}`}
                              role={actionFeedback[accessRequest._id].type === 'error' ? 'alert' : 'status'}
                            >
                              {actionFeedback[accessRequest._id].message}
                            </div>
                          )}
                        </div>
                      )}

                      {role === 'approver' && (canApprove || canRevoke) && (
                        <div className="decision-controls">
                          <label>
                            Decision note <span>(optional)</span>
                            <input
                              value={decisionNotes[accessRequest._id] || ''}
                              maxLength="300"
                              onChange={(event) =>
                                setDecisionNotes((current) => ({
                                  ...current,
                                  [accessRequest._id]: event.target.value,
                                }))
                              }
                              placeholder="Add context for the audit trail"
                            />
                          </label>
                          <div className="decision-buttons">
                            {canApprove && (
                              <>
                                <button
                                  className="button button-approve"
                                  type="button"
                                  disabled={busyRequestId === accessRequest._id}
                                  onClick={() => performAction(accessRequest, 'approve')}
                                >
                                  Approve
                                </button>
                                <button
                                  className="button button-deny"
                                  type="button"
                                  disabled={busyRequestId === accessRequest._id}
                                  onClick={() => performAction(accessRequest, 'deny')}
                                >
                                  Deny
                                </button>
                              </>
                            )}
                            {canRevoke && (
                              <button
                                className="button button-deny"
                                type="button"
                                disabled={busyRequestId === accessRequest._id}
                                onClick={() => performAction(accessRequest, 'revoke')}
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <details className="audit-details">
                        <summary>
                          <span>Audit trail</span>
                          <span className="audit-count">
                            {accessRequest.auditTrail?.length || 0} events
                          </span>
                        </summary>
                        {accessRequest.auditTrail?.length ? (
                          <ol className="audit-list">
                            {accessRequest.auditTrail.map((entry, index) => (
                              <li key={`${entry.action}-${entry.timestamp}-${index}`}>
                                <span className={`audit-marker audit-${entry.action.toLowerCase()}`} />
                                <div className="audit-content">
                                  <div className="audit-title">
                                    <strong>{entry.action}</strong>
                                    <time dateTime={entry.timestamp}>
                                      {formatDate(entry.timestamp)}
                                    </time>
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
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </main>
      <footer className="page-footer">
        <span>JIT Access Desk</span>
        <span>Access is temporary. Accountability is permanent.</span>
      </footer>
    </div>
  )
}

export default App
