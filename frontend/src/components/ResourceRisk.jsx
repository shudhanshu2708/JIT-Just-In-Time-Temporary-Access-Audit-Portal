const RISK_BY_ENVIRONMENT = {
  dev: { label: 'Standard', className: 'standard' },
  staging: { label: 'High', className: 'high' },
  prod: { label: 'Critical', className: 'critical' },
}

export default function ResourceRisk({ environment }) {
  const risk = RISK_BY_ENVIRONMENT[environment] || RISK_BY_ENVIRONMENT.dev
  return <span className={`risk-badge risk-${risk.className}`}>{risk.label}</span>
}
