const Resource = require('../models/Resource');

const ENVIRONMENT_ORDER = {
  dev: 0,
  staging: 1,
  prod: 2,
};

async function listResources(req, res, next) {
  try {
    const resources = await Resource.find({}).lean();
    resources.sort(
      (a, b) =>
        ENVIRONMENT_ORDER[a.environment] - ENVIRONMENT_ORDER[b.environment] ||
        a.name.localeCompare(b.name)
    );

    return res.json({ resources });
  } catch (err) {
    return next(err);
  }
}

module.exports = { listResources };
