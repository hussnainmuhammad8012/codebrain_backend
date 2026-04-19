const express = require('express');
const router = express.Router();
const registry = require('../perspectives/registry');
const { loadGraph } = require('../graph/store');
const dbStore = require('../graph/store');
let getProjectId = () => null;
function setGetProjectId(fn) { getProjectId = fn; }

router.get('/generate', (req, res) => {
  try {
    let projectId = getProjectId();
    const focusedProject = req.query.focusedProject;
    let projects;

    if (projectId) {
      projects = dbStore.getDb().prepare('SELECT id, name, path FROM projects WHERE id = ?').get(projectId);
    }

    if (!projects) {
      projects = dbStore.getDb().prepare('SELECT id, name, path FROM projects ORDER BY last_scanned DESC LIMIT 1').get();
    }

    if (!projects) {
      return res.status(404).send('No project loaded to generate a report for.');
    }
    
    projectId = projects.id;
    let { nodes, edges } = loadGraph(projectId);

    // Filter by focusedProject if requested
    if (focusedProject) {
      const prefix = focusedProject + '/';
      nodes = nodes.filter(n => n.relativePath.startsWith(prefix));
      edges = edges.filter(e => e.source.startsWith(prefix) && e.target.startsWith(prefix));
    }
    
    // Run perspectives
    const perps = registry.getAllPerspectives();
    const results = {};
    
    perps.forEach(p => {
      if (p.analyze) {
        try {
          const perspectiveResult = p.analyze(nodes, edges, {}, projects.path);
          results[p.id] = perspectiveResult.stats || perspectiveResult.metadata || {};
        } catch (e) {
          console.error(`Failed to run perspective ${p.id} for report:`, e);
        }
      }
    });

    // Grounded Diagnostics
    const circularDeps = findCircularDependencies(edges);
    const godFiles = findGodFiles(nodes);

    const html = generateHTMLReport(
      focusedProject ? `${projects.name} (Portal: ${focusedProject})` : projects.name, 
      nodes.length, 
      results,
      circularDeps,
      godFiles
    );
    
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Content-Disposition', `attachment; filename="CodeBrain_Audit_${projects.name.replace(/[^a-zA-Z0-9]/g, '_')}.html"`);
    res.send(html);

  } catch (error) {
    console.error('Failed to generate report:', error);
    res.status(500).send('Internal server error while generating report.');
  }
});

function findCircularDependencies(edges) {
  const adj = {};
  edges.forEach(e => {
    if (!adj[e.source]) adj[e.source] = [];
    adj[e.source].push(e.target);
  });

  const visited = new Set();
  const recStack = new Set();
  const loops = [];

  function dfs(v, path) {
    visited.add(v);
    recStack.add(v);
    path.push(v);

    if (adj[v]) {
      for (const neighbour of adj[v]) {
        if (!visited.has(neighbour)) {
          dfs(neighbour, [...path]);
        } else if (recStack.has(neighbour)) {
          const loopIndex = path.indexOf(neighbour);
          if (loopIndex !== -1) {
            loops.push(path.slice(loopIndex));
          }
        }
      }
    }
    recStack.delete(v);
  }

  Object.keys(adj).forEach(node => {
    if (!visited.has(node)) dfs(node, []);
  });

  return loops.slice(0, 5); // Return top 5 loops
}

function findGodFiles(nodes) {
  return [...nodes]
    .sort((a, b) => ((b.centrality || 0) * (b.linesOfCode || 1)) - ((a.centrality || 0) * (a.linesOfCode || 1)))
    .slice(0, 5)
    .map(n => ({ path: n.relativePath, centrality: n.centrality, loc: n.linesOfCode }));
}

function generateHTMLReport(projectName, totalFiles, results, circularDeps, godFiles) {
  const riskList = results.risk && results.risk.topRiskyFiles 
    ? results.risk.topRiskyFiles.slice(0, 5).map(f => `
      <div class="list-item">
        <span class="item-path">${f.path}</span>
        <span class="item-value" style="color: var(--danger)">${f.riskScore}/100</span>
      </div>`).join('')
    : '<div class="list-item">No risk data available</div>';

  const godFilesHtml = godFiles.map(f => `
    <div class="list-item">
      <span class="item-path">${f.path}</span>
      <span class="item-value">${f.loc} LOC / ${f.centrality.toFixed(1)} Centrality</span>
    </div>`).join('');

  const loopsHtml = circularDeps.length > 0 
    ? circularDeps.map(loop => `
      <div class="list-item" style="border-left: 2px solid var(--danger); padding-left: 10px; margin-bottom: 8px;">
        <span class="item-path" style="white-space: normal;">${loop.map(p => p.split('/').pop()).join(' ➜ ')} ➜ ...</span>
      </div>`).join('')
    : '<div class="list-item">No circular dependencies detected</div>';

  const securityDetail = results.security && results.security.unprotectedList
    ? results.security.unprotectedList.slice(0, 10).map(r => `
      <div class="list-item">
        <span class="item-path">${r.method} ${r.path}</span>
        <span class="badge badge-exposed">No Auth Guard</span>
      </div>`).join('')
    : '<div class="list-item">No exposed surface detected</div>';

  const avgRisk = results.risk ? (results.risk.avgRisk || 0).toFixed(1) : '0';
  const coverage = results.security ? Math.round(results.security.coveragePercent || 0) : 0;
  const contractMatchRate = results.apiContract ? Math.round((results.apiContract.matchedContracts / (results.apiContract.totalCallers || 1)) * 100) : 0;

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>CodeBrain Audit: ${projectName}</title>
  <style>
    :root {
      --bg: #0a0f1e;
      --card-bg: rgba(17, 25, 40, 0.75);
      --border: rgba(255, 255, 255, 0.1);
      --primary: #64ffda;
      --secondary: #8b5cf6;
      --text: #e2e8f0;
      --text-dim: #94a3b8;
      --danger: #ff4d4d;
      --warning: #f59e0b;
      --success: #10b981;
    }
    body { background-color: var(--bg); color: var(--text); font-family: -apple-system, system-ui, sans-serif; line-height: 1.5; margin: 0; padding: 20px; }
    .container { max-width: 1000px; margin: 0 auto; }
    header { text-align: center; padding: 40px; border: 1px solid var(--border); border-radius: 20px; background: radial-gradient(circle at top, rgba(100, 255, 218, 0.05), transparent); margin-bottom: 40px; }
    h1 { font-size: 32px; letter-spacing: -1px; margin: 0; color: #fff; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; margin-bottom: 40px; }
    .card { background: var(--card-bg); border: 1px solid var(--border); border-radius: 12px; padding: 20px; backdrop-filter: blur(10px); }
    .card h3 { margin-top: 0; font-size: 18px; color: var(--primary); display: flex; align-items: center; gap: 8px; }
    .metric-hero { font-size: 40px; font-weight: 800; margin: 10px 0; }
    .metric-label { font-size: 12px; color: var(--text-dim); text-transform: uppercase; }
    .list-item { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 13px; }
    .item-path { color: var(--text-dim); font-family: monospace; overflow: hidden; text-overflow: ellipsis; }
    .badge { padding: 2px 8px; border-radius: 10px; font-size: 10px; font-weight: bold; }
    .badge-exposed { background: rgba(255, 77, 77, 0.1); color: var(--danger); }
    .risk-bar { height: 4px; background: rgba(255,255,255,0.05); border-radius: 2px; margin: 10px 0; overflow: hidden; }
    .risk-fill { height: 100%; background: var(--primary); }
    footer { text-align: center; color: var(--text-dim); font-size: 12px; margin-top: 40px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>🧠 CodeBrain Intelligence Audit</h1>
      <p style="color: var(--text-dim)">Project Scope: <strong>${projectName}</strong> | ${totalFiles} Files</p>
      <p style="font-size: 12px; opacity: 0.6">Generated on ${new Date().toLocaleString()}</p>
    </header>

    <div class="grid">
      <div class="card">
        <h3>🎯 Critical Hotspots</h3>
        <div class="metric-hero">${avgRisk}</div>
        <div class="metric-label">Avg System Risk Score</div>
        <div class="list" style="margin-top: 15px;">${riskList}</div>
      </div>

      <div class="card">
        <h3>🏗️ Structural Integrity</h3>
        <div class="metric-hero" style="color: var(--warning)">${circularDeps.length}</div>
        <div class="metric-label">Circular Dependency Loops</div>
        <div class="list" style="margin-top: 15px;">${loopsHtml}</div>
      </div>

      <div class="card">
        <h3>🛡️ Security Surface</h3>
        <div class="metric-hero" style="color: ${coverage > 80 ? 'var(--success)' : 'var(--danger)'}">${coverage}%</div>
        <div class="metric-label">Auth Guard Coverage</div>
        <div class="risk-bar"><div class="risk-fill" style="width: ${coverage}%; background: var(--success)"></div></div>
        <div class="list">${securityDetail}</div>
      </div>
    </div>

    <div class="card" style="margin-bottom: 20px;">
      <h3>⚡ Configuration & Centrality (God Files)</h3>
      <p style="font-size: 12px; color: var(--text-dim)">High-impact files that govern the system logic. Failures here propagate globally.</p>
      <div class="list">${godFilesHtml}</div>
    </div>

    <div class="card">
      <h3>🔌 Full-Stack Contract Integrity</h3>
      <div class="metric-hero" style="color: var(--secondary)">${contractMatchRate}%</div>
      <div class="metric-label">API-to-Frontend Connection Rate</div>
      <p style="font-size: 12px; color: var(--text-dim); margin-top: 10px;">
        Successfully matched <b>${results.apiContract?.matchedContracts || 0}</b> connections between ${results.apiContract?.totalCallers || 0} frontend calls and ${results.apiContract?.totalEndpoints || 0} backend endpoints.
      </p>
    </div>

    <footer>Generated by CodeBrain Desktop — Grounded Intelligence Engine</footer>
  </div>
</body>
</html>
  `;
}

module.exports = {
  router,
  setGetProjectId
};
