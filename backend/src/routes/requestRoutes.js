const express = require('express');
const {
  listRequests,
  createRequest,
  logRequestAction,
  listAlerts,
  approveRequest,
  denyRequest,
  revokeRequest,
} = require('../controllers/requestController');

const router = express.Router();

// Keep the fixed alerts path ahead of parameterized request routes.
router.get('/alerts', listAlerts);
router.get('/', listRequests);
router.post('/', createRequest);
router.post('/:id/actions', logRequestAction);
router.patch('/:id/approve', approveRequest);
router.patch('/:id/deny', denyRequest);
router.patch('/:id/revoke', revokeRequest);

module.exports = router;
