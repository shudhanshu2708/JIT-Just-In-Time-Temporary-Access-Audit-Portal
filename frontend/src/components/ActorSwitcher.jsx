export default function ActorSwitcher({
  role,
  email,
  onRoleChange,
  onEmailChange,
}) {
  return (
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
        <select value={role} onChange={onRoleChange}>
          <option value="developer">Developer</option>
          <option value="approver">Approver</option>
        </select>
      </label>
      <label>
        Email
        <input
          type="email"
          value={email}
          onChange={onEmailChange}
          placeholder="you@company.com"
          autoComplete="email"
        />
      </label>
    </section>
  )
}
