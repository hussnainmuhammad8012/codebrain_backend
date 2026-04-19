const express = require('express');
const router = express.Router();
const { analyzeImpact } = require('../graph/analyzer');
const { getEdgesForProject } = require('../graph/store');

let getCurrentProjectId = null;
function setGetProjectId(fn) { getCurrentProjectId = fn; }

router.get('/impact/:nodeId(*)', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const nodeId = req.params.nodeId;
  const edges = getEdgesForProject(projectId);
  const result = analyzeImpact(nodeId, edges);

  res.json(result);
});

module.exports = { router, setGetProjectId };
