const express = require('express');
const router = express.Router();
const { getGatewayStatus, resetCooldowns } = require('../llm/gateway');

// GET /api/gateway/status — Show all provider statuses
router.get('/status', (req, res) => {
  res.json(getGatewayStatus());
});

// POST /api/gateway/reset — Reset all cooldowns
router.post('/reset', (req, res) => {
  resetCooldowns();
  res.json({ success: true, message: 'All provider cooldowns reset.' });
});

module.exports = { router };
