import { useEffect, useState } from 'react'
import { jitRequest } from '../api/jitApi'
import ResourceRisk from './ResourceRisk'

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

function CriticalRequests({ requests }) {
  return (
    <section className="critical-alerts" aria-label="Critical and high-risk pending requests">
      <div className="critical-alert-banner">
        <span className="critical-alert-mark" aria-hidden="true">!</span>
        <div>
          <strong>
            {requests.length
              ? `${requests.length} high-risk request${requests.length === 1 ? '' : 's'} need attention`
              : 'No high-risk requests waiting'}
          </strong>
          <span>Production and staging access requests</span>
        </div>
      </div>
      {requests.length ? (
        <ul className="critical-alert-list">
          {requests.map((request) => {
            const resource = request.resourceId
            return (
              <li key={request._id}>
                <div>
                  <strong>{resource?.name || 'Resource unavailable'}</strong>
                  <span>{request.requesterEmail} · {request.durationMinutes} min</span>
                </div>
                <div className="critical-alert-meta">
                  {resource && <ResourceRisk environment={resource.environment} />}
                  <time>{formatDate(request.createdAt)}</time>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="feed-empty">New high-risk requests will appear here.</p>
      )}
    </section>
  )
}

function ActivityFeed({ events }) {
  return (
    <section className="recent-activity" aria-label="Recent audit events">
      <div className="feed-section-heading">
        <h3>Recent activity</h3>
        <span>{events.length} latest events</span>
      </div>
      {events.length ? (
        <ol className="recent-event-list">
          {events.map((event, index) => (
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
  )
}

export default function LeadAlertsFeed({ role, email, refreshSignal }) {
  const [alerts, setAlerts] = useState({ pendingCritical: [], recentEvents: [] })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (role !== 'approver') return undefined

    let active = true
    setLoading(true)
    setError('')
    jitRequest('/requests/alerts', { role, email })
      .then((data) => {
        if (active) {
          setAlerts({
            pendingCritical: data.pendingCritical || [],
            recentEvents: data.recentEvents || [],
          })
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [email, refreshSignal, role])

  if (role !== 'approver') return null

  return (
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

      {error && <div className="feedback error" role="alert">{error}</div>}
      {loading ? (
        <div className="lead-feed-loading">
          <span className="loader" />
          Loading lead alerts…
        </div>
      ) : (
        <div className="lead-feed-grid">
          <CriticalRequests requests={alerts.pendingCritical} />
          <ActivityFeed events={alerts.recentEvents} />
        </div>
      )}
    </section>
  )
}
