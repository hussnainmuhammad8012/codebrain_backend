/**
 * Perspectives API Route
 * Serves perspective metadata and runs perspective analyzers.
 */
const express = require('express');
const router = express.Router();
const { getAllPerspectives, getPerspective } = require('../perspectives/registry');
const { loadGraph } = require('../graph/store');

let getCurrentProjectId = null;
function setGetProjectId(fn) { getCurrentProjectId = fn; }

// GET /api/perspectives — list all perspectives
router.get('/', (req, res) => {
  const perspectives = getAllPerspectives();
  res.json({
    perspectives: perspectives.map(p => ({
      id: p.id,
      name: p.name,
      icon: p.icon,
      description: p.description,
      available: p.analyze !== null,
    })),
  });
});

// GET /api/perspectives/:id — analyze with a specific perspective
router.get('/:id', (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const perspective = getPerspective(req.params.id);
  if (!perspective) return res.status(404).json({ error: `Perspective "${req.params.id}" not found` });
  if (!perspective.analyze) return res.status(501).json({ error: `Perspective "${req.params.id}" analyzer not available` });

  const graphData = loadGraph(projectId);
  if (!graphData) return res.status(404).json({ error: 'Graph not found' });

  try {
    const result = perspective.analyze(
      graphData.nodes,
      graphData.edges,
      graphData.metadata || {},
      graphData.project.path
    );

    // Attach standard graph stats
    const languages = {};
    const domains = {};
    for (const node of result.nodes) {
      languages[node.language] = (languages[node.language] || 0) + 1;
      domains[node.domain || 'core'] = (domains[node.domain || 'core'] || 0) + 1;
    }

    res.json({
      ...result,
      stats: {
        totalFiles: result.nodes.length,
        totalEdges: result.edges.length,
        orphanCount: result.nodes.filter(n => n.isOrphan).length,
        languages,
        domains,
        ...(result.metadata || {}),
      },
      projectPath: graphData.project.path,
      projectName: graphData.project.name,
    });
  } catch (e) {
    console.error(`Perspective "${req.params.id}" analysis error:`, e);
    res.status(500).json({ error: `Analysis failed: ${e.message}` });
  }
});

module.exports = { router, setGetProjectId };
