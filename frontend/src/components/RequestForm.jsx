import { useEffect, useMemo, useState } from 'react'
import { jitRequest } from '../api/jitApi'
import ResourceRisk from './ResourceRisk'

export default function RequestForm({ role, email, onCreated, onSwitchRole }) {
  const [resources, setResources] = useState([])
  const [selectedResource, setSelectedResource] = useState('')
  const [durationMinutes, setDurationMinutes] = useState('')
  const [reason, setReason] = useState('')
  const [resourceError, setResourceError] = useState('')
  const [formError, setFormError] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const activeResource = useMemo(
    () => resources.find((resource) => resource._id === selectedResource),
    [resources, selectedResource],
  )

  useEffect(() => {
    let active = true
    jitRequest('/resources', { role, email })
      .then(({ resources: results = [] }) => {
        if (!active) return
        setResources(results)
        setSelectedResource(results[0]?._id || '')
      })
      .catch((error) => {
        if (active) setResourceError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [email, role])

  async function submitRequest(event) {
    event.preventDefault()
    setFormError('')

    const duration = Number(durationMinutes)
    if (!selectedResource) {
      setFormError('Choose a resource before submitting your request.')
      return
    }
    if (
      durationMinutes.trim() === '' ||
      !Number.isSafeInteger(duration) ||
      duration < 5
    ) {
      setFormError('Duration must be a whole number of at least 5 minutes.')
      return
    }
    if (activeResource && duration > activeResource.maxDurationMinutes) {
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
      await jitRequest('/requests', {
        role,
        email,
        method: 'POST',
        body: {
          resourceId: selectedResource,
          durationMinutes: duration,
          reason: reason.trim(),
        },
      })
      setReason('')
      onCreated()
    } catch (error) {
      setFormError(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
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

      {resourceError && <div className="feedback error" role="alert">{resourceError}</div>}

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
            onClick={onSwitchRole}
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
              disabled={loading || resources.length === 0}
              required
            >
              {resources.length === 0 && (
                <option value="">
                  {loading ? 'Loading resources…' : 'No resources available'}
                </option>
              )}
              {resources.map((resource) => (
                <option key={resource._id} value={resource._id}>
                  {resource.name} · {resource.environment}
                </option>
              ))}
            </select>
            {activeResource && (
              <span className="field-hint resource-risk-line">
                <span>{activeResource.environment} environment</span>
                <ResourceRisk environment={activeResource.environment} />
                <span>Up to {activeResource.maxDurationMinutes} minutes</span>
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
            disabled={submitting || loading || !email.trim()}
          >
            {submitting ? 'Submitting…' : 'Submit access request'}
            {!submitting && <span aria-hidden="true">→</span>}
          </button>
        </form>
      )}
    </aside>
  )
}
