const express = require('express');
const {
  listRequests,
  createRequest,
  approveRequest,
  denyRequest,
  revokeRequest,
} = require('../controllers/requestController');

const router = express.Router();

router.get('/', listRequests);
router.post('/', createRequest);
router.patch('/:id/approve', approveRequest);
router.patch('/:id/deny', denyRequest);
router.patch('/:id/revoke', revokeRequest);

module.exports = router;
