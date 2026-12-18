import { useEffect, useState } from 'react'
import { jitRequest } from './api/jitApi'
import ActorSwitcher from './components/ActorSwitcher'
import LeadAlertsFeed from './components/LeadAlertsFeed'
import RequestForm from './components/RequestForm'
import RequestQueue, { RequestSummary } from './components/RequestQueue'

const EMPTY_SUMMARY = { pending: 0, active: 0, closed: 0 }

export default function App() {
  const [role, setRole] = useState('developer')
  const [email, setEmail] = useState('dev@company.com')
  const [filter, setFilter] = useState('all')
  const [refreshSignal, setRefreshSignal] = useState(0)
  const [requests, setRequests] = useState([])
  const [summary, setSummary] = useState(EMPTY_SUMMARY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setStale(true)
    const query = new URLSearchParams({ status: filter })

    jitRequest(`/requests?${query}`, { role, email })
      .then((data) => {
        if (!active) return
        setRequests(data.requests || [])
        setSummary(data.summary || EMPTY_SUMMARY)
        setStale(false)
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
  }, [email, filter, refreshSignal, role])

  function changeRole(event) {
    const nextRole = event.target.value
    setRole(nextRole)
    setEmail(nextRole === 'approver' ? 'lead@company.com' : 'dev@company.com')
  }

  function refresh() {
    setRefreshSignal((current) => current + 1)
  }

  return (
    <div className="portal-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="JIT Access Portal home">
          <span className="brand-mark" aria-hidden="true">J</span>
          <span><strong>Access Desk</strong><small>JUST-IN-TIME PORTAL</small></span>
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
              Request just enough access for just enough time. Every decision is recorded.
            </p>
          </div>
          <ActorSwitcher
            role={role}
            email={email}
            onRoleChange={changeRole}
            onEmailChange={(event) => setEmail(event.target.value)}
          />
        </section>

        <RequestSummary summary={summary} />
        <LeadAlertsFeed role={role} email={email} refreshSignal={refreshSignal} />

        <div className="workspace-grid">
          <RequestForm
            role={role}
            email={email}
            onCreated={refresh}
            onSwitchRole={() => {
              setRole('developer')
              setEmail('dev@company.com')
            }}
          />
          <RequestQueue
            role={role}
            email={email}
            requests={requests}
            loading={loading}
            error={error}
            stale={stale}
            filter={filter}
            onFilterChange={setFilter}
            onRefresh={refresh}
          />
        </div>
      </main>

      <footer className="page-footer">
        <span>JIT Access Desk</span>
        <span>Access is temporary. Accountability is permanent.</span>
      </footer>
    </div>
  )
}
