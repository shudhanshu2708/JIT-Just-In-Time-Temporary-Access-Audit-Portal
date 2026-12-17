const Resource = require('../models/Resource');

const DEFAULT_RESOURCES = [
  { name: 'dev-app-logs', environment: 'dev', maxDurationMinutes: 240 },
  { name: 'staging-redis', environment: 'staging', maxDurationMinutes: 120 },
  { name: 'payments-k8s-ns', environment: 'prod', maxDurationMinutes: 60 },
  { name: 'prod-readonly-db', environment: 'prod', maxDurationMinutes: 30 },
];

async function seedResources() {
  return Promise.all(
    DEFAULT_RESOURCES.map((resource) =>
      Resource.updateOne(
        { name: resource.name },
        { $setOnInsert: resource },
        { upsert: true }
      )
    )
  );
}

module.exports = { seedResources, DEFAULT_RESOURCES };
