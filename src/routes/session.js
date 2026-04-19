const express = require('express');
const router = express.Router();
const { createSession, updateSession, endSession, getActiveSessions, getSessionHistory } = require('../graph/store');

let getCurrentProjectId = null;
function setGetProjectId(fn) { getCurrentProjectId = fn; }

// POST /api/session — Create new session
router.post('/', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const { taskDescription, filesInProgress, currentApproach, blockers, aiToolUsed } = req.body;
  try {
    const id = createSession(projectId, { taskDescription, filesInProgress, currentApproach, blockers, aiToolUsed });
    res.json({ success: true, sessionId: id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/session/:id — Update session
router.put('/:id', (req, res) => {
  try {
    updateSession(parseInt(req.params.id), req.body);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/session/:id/end — End session
router.post('/:id/end', (req, res) => {
  try {
    endSession(parseInt(req.params.id));
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/session/active — Get active sessions
router.get('/active', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const sessions = getActiveSessions(projectId);
  res.json({ sessions });
});

// GET /api/session/history — Get session history
router.get('/history', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const sessions = getSessionHistory(projectId, parseInt(req.query.limit) || 20);
  res.json({ sessions });
});

module.exports = { router, setGetProjectId };
