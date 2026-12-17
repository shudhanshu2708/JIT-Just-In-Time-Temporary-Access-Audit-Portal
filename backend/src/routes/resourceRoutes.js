const express = require('express');
const { listResources } = require('../controllers/resourceController');

const router = express.Router();

router.get('/', listResources);

module.exports = router;
