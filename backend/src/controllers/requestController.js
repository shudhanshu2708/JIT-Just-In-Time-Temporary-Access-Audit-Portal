const requestService = require('../services/requestService');

function controller(operation, statusCode = 200) {
  return async (req, res, next) => {
    try {
      const body = await operation(req);
      return res.status(statusCode).json(body);
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      return next(error);
    }
  };
}

const listRequests = controller((req) =>
  requestService.listRequests(req.query.status)
);

const createRequest = controller(
  (req) => requestService.createRequest(req.actor, req.body),
  201
);

const logRequestAction = controller((req) =>
  requestService.logRequestAction(
    req.params.id,
    req.actor,
    req.body?.actionNote
  )
);

const listAlerts = controller((req) => requestService.getAlerts(req.actor));

const approveRequest = controller((req) =>
  requestService.transitionRequest(
    'approve',
    req.params.id,
    req.actor,
    req.body?.note
  )
);

const denyRequest = controller((req) =>
  requestService.transitionRequest(
    'deny',
    req.params.id,
    req.actor,
    req.body?.note
  )
);

const revokeRequest = controller((req) =>
  requestService.transitionRequest(
    'revoke',
    req.params.id,
    req.actor,
    req.body?.note
  )
);

module.exports = {
  approveRequest,
  createRequest,
  denyRequest,
  expireStaleGrants: requestService.expireStaleGrants,
  listAlerts,
  listRequests,
  logRequestAction,
  revokeRequest,
};
