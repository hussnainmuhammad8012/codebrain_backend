const express = require('express');
const router = express.Router();
const { loadGraph } = require('../graph/store');

let getCurrentProjectId = null;
function setGetProjectId(fn) { getCurrentProjectId = fn; }

router.get('/', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const graphData = loadGraph(projectId);
  if (!graphData) return res.status(404).json({ error: 'Graph not found' });

  const languages = {};
  const domains = {};
  for (const node of graphData.nodes) {
    languages[node.language] = (languages[node.language] || 0) + 1;
    domains[node.domain || 'core'] = (domains[node.domain || 'core'] || 0) + 1;
  }

  res.json({
    nodes: graphData.nodes,
    edges: graphData.edges,
    metadata: graphData.metadata || {},
    stats: {
      totalFiles: graphData.nodes.length,
      totalEdges: graphData.edges.length,
      orphanCount: graphData.nodes.filter(n => n.isOrphan).length,
      languages,
      domains,
    },
    projectPath: graphData.project.path,
    projectName: graphData.project.name,
    lastScanned: graphData.project.last_scanned,
  });
});

const fs = require('fs');
const path = require('path');

router.get('/node/:nodeId(*)', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const graphData = loadGraph(projectId);
  if (!graphData) return res.status(404).json({ error: 'Graph not found' });

  const nodeId = req.params.nodeId;
  const node = graphData.nodes.find(n => n.id === nodeId);
  if (!node) return res.status(404).json({ error: 'Node not found' });

  const connectedEdges = graphData.edges.filter(
    e => e.source === nodeId || e.target === nodeId
  );

  // Attempt to read the physical file to provide real-time source code
  try {
    const fullPath = path.join(graphData.project.path, node.relativePath);
    if (fs.existsSync(fullPath)) {
      node.codeContent = fs.readFileSync(fullPath, 'utf8');
    }
  } catch (err) {
    console.error('Failed to read file content for node:', nodeId, err);
  }

  res.json({ node, connectedEdges });
});

module.exports = { router, setGetProjectId };
