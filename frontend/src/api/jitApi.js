const API_BASE_URL = (
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api'
).replace(/\/+$/, '')

export async function jitRequest(path, { role, email, method = 'GET', body } = {}) {
  const headers = {
    'x-actor-role': role,
    'x-actor-email': email,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status}: ${data.error || 'The request could not be completed.'}`,
    )
  }
  return data
}
