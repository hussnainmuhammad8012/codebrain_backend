/**
 * Graph Analyzer — Enhanced with real graph theory.
 * - Eigenvector (PageRank-style) centrality
 * - Domain detection from paths and function names
 * - Betweenness centrality for bridge detection
 * - Connected component detection
 */

/**
 * Calculate eigenvector centrality using power iteration.
 * This is the PageRank-style algorithm that identifies the TRUE
 * "nucleus" of the project — not just the most imported file,
 * but the file that is imported by other important files.
 */
function calculateEigenvectorCentrality(nodes, edges, iterations = 50) {
  const nodeIds = nodes.map(n => n.id);
  const n = nodeIds.length;
  if (n === 0) return {};

  const idxMap = {};
  nodeIds.forEach((id, i) => idxMap[id] = i);

  // Build adjacency: who imports whom (reverse direction for centrality)
  const adj = new Array(n).fill(null).map(() => []);
  for (const edge of edges) {
    const srcIdx = idxMap[edge.source];
    const tgtIdx = idxMap[edge.target];
    if (srcIdx !== undefined && tgtIdx !== undefined) {
      // If A imports B, then B gets centrality from A
      adj[tgtIdx].push(srcIdx);
    }
  }

  // Power iteration
  let scores = new Array(n).fill(1 / n);
  const damping = 0.85;

  for (let iter = 0; iter < iterations; iter++) {
    const newScores = new Array(n).fill((1 - damping) / n);

    for (let i = 0; i < n; i++) {
      const incomers = adj[i];
      for (const j of incomers) {
        const outDegree = edges.filter(e => idxMap[e.source] === j).length || 1;
        newScores[i] += damping * (scores[j] / outDegree);
      }
    }

    // Normalize
    const sum = newScores.reduce((a, b) => a + b, 0) || 1;
    for (let i = 0; i < n; i++) {
      newScores[i] /= sum;
    }

    scores = newScores;
  }

  // Map back to node IDs and scale to 0-100
  const maxScore = Math.max(...scores) || 1;
  const result = {};
  nodeIds.forEach((id, i) => {
    result[id] = Math.round((scores[i] / maxScore) * 100);
  });

  return result;
}

/**
 * Detect the "domain" of a file based on its path and contents.
 * Groups files into logical functional areas.
 */
function detectDomain(relativePath, functions = [], exports = []) {
  const pathLower = relativePath.toLowerCase();
  const allNames = [
    ...functions.map(f => f.name.toLowerCase()),
    ...exports.map(e => e.name.toLowerCase()),
  ].join(' ');

  const domainPatterns = [
    { domain: 'auth', patterns: ['auth', 'login', 'signup', 'register', 'password', 'token', 'session', 'jwt', 'oauth', 'credential'] },
    { domain: 'api', patterns: ['api', 'route', 'router', 'controller', 'endpoint', 'handler', 'middleware', 'rest', 'graphql'] },
    { domain: 'database', patterns: ['database', 'db', 'model', 'schema', 'migration', 'seed', 'repository', 'entity', 'dao', 'orm', 'query', 'store', 'sqlite', 'mongo', 'postgres', 'mysql'] },
    { domain: 'ui', patterns: ['component', 'widget', 'view', 'page', 'screen', 'layout', 'template', 'render', 'jsx', 'tsx', 'html', 'css', 'style', 'theme', 'ui'] },
    { domain: 'service', patterns: ['service', 'provider', 'manager', 'helper', 'processor', 'worker', 'job', 'queue', 'cron', 'task', 'scheduler'] },
    { domain: 'config', patterns: ['config', 'configuration', 'setting', 'environment', 'env', 'constant', 'setup', 'init', 'bootstrap'] },
    { domain: 'test', patterns: ['test', 'spec', 'mock', 'fixture', 'e2e', 'integration', 'unit', '__test__', '__spec__'] },
    { domain: 'util', patterns: ['util', 'utils', 'helper', 'common', 'shared', 'lib', 'tool', 'format', 'parse', 'validate'] },
    { domain: 'state', patterns: ['store', 'state', 'reducer', 'action', 'slice', 'context', 'provider', 'hook', 'use'] },
    { domain: 'network', patterns: ['http', 'fetch', 'axios', 'request', 'client', 'socket', 'websocket', 'grpc', 'tcp'] },
    { domain: 'media', patterns: ['image', 'video', 'audio', 'media', 'upload', 'file', 'asset', 'static', 'public'] },
    { domain: 'security', patterns: ['security', 'encrypt', 'decrypt', 'hash', 'cors', 'helmet', 'sanitize', 'validate', 'guard'] },
  ];

  let bestDomain = 'core';
  let bestScore = 0;

  for (const { domain, patterns } of domainPatterns) {
    let score = 0;
    for (const pattern of patterns) {
      if (pathLower.includes(pattern)) score += 3;
      if (allNames.includes(pattern)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestDomain = domain;
    }
  }

  return bestDomain;
}

/**
 * Calculate betweenness centrality to find "bridge" files.
 * Bridge files connect different parts of the codebase —
 * if they break, communication between subsystems breaks.
 * Uses simplified Brandes algorithm.
 */
function calculateBetweennessCentrality(nodes, edges) {
  const nodeIds = nodes.map(n => n.id);
  const n = nodeIds.length;
  if (n === 0) return {};

  // Build adjacency list (both directions for betweenness)
  const adj = {};
  nodeIds.forEach(id => adj[id] = []);
  for (const edge of edges) {
    if (adj[edge.source]) adj[edge.source].push(edge.target);
    if (adj[edge.target]) adj[edge.target].push(edge.source);
  }

  const betweenness = {};
  nodeIds.forEach(id => betweenness[id] = 0);

  // BFS from each source (simplified for performance on large graphs)
  const maxSources = Math.min(n, 100); // Limit for performance
  const sources = nodeIds.slice(0, maxSources);

  for (const s of sources) {
    const stack = [];
    const pred = {};
    const dist = {};
    const sigma = {};

    nodeIds.forEach(id => {
      pred[id] = [];
      dist[id] = -1;
      sigma[id] = 0;
    });

    dist[s] = 0;
    sigma[s] = 1;
    const queue = [s];

    while (queue.length > 0) {
      const v = queue.shift();
      stack.push(v);

      for (const w of (adj[v] || [])) {
        if (dist[w] < 0) {
          queue.push(w);
          dist[w] = dist[v] + 1;
        }
        if (dist[w] === dist[v] + 1) {
          sigma[w] += sigma[v];
          pred[w].push(v);
        }
      }
    }

    const delta = {};
    nodeIds.forEach(id => delta[id] = 0);

    while (stack.length > 0) {
      const w = stack.pop();
      for (const v of pred[w]) {
        delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
      }
      if (w !== s) {
        betweenness[w] += delta[w];
      }
    }
  }

  // Normalize to 0-100
  const maxB = Math.max(...Object.values(betweenness)) || 1;
  for (const id of nodeIds) {
    betweenness[id] = Math.round((betweenness[id] / maxB) * 100);
  }

  return betweenness;
}

/**
 * Find connected components in the graph.
 */
function findConnectedComponents(nodes, edges) {
  const adj = {};
  const nodeIds = nodes.map(n => n.id);
  nodeIds.forEach(id => adj[id] = []);

  for (const edge of edges) {
    if (adj[edge.source]) adj[edge.source].push(edge.target);
    if (adj[edge.target]) adj[edge.target].push(edge.source);
  }

  const visited = new Set();
  const components = [];

  for (const startId of nodeIds) {
    if (visited.has(startId)) continue;

    const component = [];
    const queue = [startId];
    visited.add(startId);

    while (queue.length > 0) {
      const nodeId = queue.shift();
      component.push(nodeId);

      for (const neighbor of (adj[nodeId] || [])) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    components.push(component);
  }

  return components;
}

/**
 * Original impact analysis — unchanged but enhanced with depth tracking.
 */
function analyzeImpact(targetNodeId, edges, maxDepth = 5) {
  const reverseAdj = {};
  for (const edge of edges) {
    if (!reverseAdj[edge.target]) reverseAdj[edge.target] = [];
    reverseAdj[edge.target].push(edge.source);
  }

  const critical = [];
  const warning = [];
  const safe = [];
  const visited = new Set([targetNodeId]);

  let currentLevel = [targetNodeId];
  let depth = 0;

  while (currentLevel.length > 0 && depth < maxDepth) {
    depth++;
    const nextLevel = [];

    for (const nodeId of currentLevel) {
      const importers = reverseAdj[nodeId] || [];
      for (const importer of importers) {
        if (visited.has(importer)) continue;
        visited.add(importer);
        nextLevel.push(importer);

        if (depth === 1) critical.push(importer);
        else if (depth === 2) warning.push(importer);
        else safe.push(importer);
      }
    }

    currentLevel = nextLevel;
  }

  const totalAffected = critical.length + warning.length + safe.length;
  const summary = totalAffected === 0
    ? `No other files import ${targetNodeId.split('/').pop()}. Safe to change.`
    : `Changing ${targetNodeId.split('/').pop()} will directly affect ${critical.length} file(s), ` +
      `indirectly affect ${warning.length} file(s), and has ${safe.length} distant connection(s).`;

  return { targetNode: targetNodeId, critical, warning, safe, summary };
}

module.exports = {
  analyzeImpact,
  calculateEigenvectorCentrality,
  calculateBetweennessCentrality,
  detectDomain,
  findConnectedComponents,
};
