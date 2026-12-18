const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_ACTOR = {
  role: 'developer',
  email: 'dev@company.com',
};

function attachActor(req, res, next) {
  const roleHeader = req.get('x-actor-role');
  const emailHeader = req.get('x-actor-email');
  const role = roleHeader === undefined ? DEFAULT_ACTOR.role : roleHeader.trim();
  const email =
    emailHeader === undefined
      ? DEFAULT_ACTOR.email
      : emailHeader.trim().toLowerCase();

  if (!['developer', 'approver'].includes(role)) {
    return res.status(400).json({ error: 'Invalid actor role' });
  }

  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ error: 'Invalid actor email' });
  }

  req.actor = { email, role };
  return next();
}

module.exports = { attachActor };
