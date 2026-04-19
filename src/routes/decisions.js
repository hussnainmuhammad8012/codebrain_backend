const express = require('express');
const router = express.Router();
const { addDecision, getDecisions, removeDecision } = require('../graph/store');

let getCurrentProjectId = null;
function setGetProjectId(fn) { getCurrentProjectId = fn; }

// POST /api/decisions — Add a new architecture decision
router.post('/', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const { title, description, category } = req.body;
  if (!title || !description) {
    return res.status(400).json({ error: 'title and description are required' });
  }

  try {
    const id = addDecision(projectId, { title, description, category });
    res.json({ success: true, decisionId: id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/decisions — List all active decisions
router.get('/', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const decisions = getDecisions(projectId);
  res.json({ decisions });
});

// DELETE /api/decisions/:id — Deactivate a decision
router.delete('/:id', (req, res) => {
  try {
    removeDecision(parseInt(req.params.id));
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = { router, setGetProjectId };
