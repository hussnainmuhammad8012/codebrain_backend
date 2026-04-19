/**
 * Architecture Layers Perspective
 * Infers logical layers: Presentation, Business Logic, Data Access, Infrastructure
 * Detects architectural violations (wrong-direction dependencies).
 */

const LAYER_INDICATORS = {
  presentation: {
    imports: ['express', 'fastify', 'koa', 'hono', 'next', 'react', 'vue', 'angular', 'svelte', 'flask', 'django', 'gin', 'fiber', 'actix', 'rocket'],
    paths: ['route', 'router', 'controller', 'handler', 'endpoint', 'middleware', 'page', 'view', 'screen', 'component', 'widget', 'template', 'layout'],
  },
  dataAccess: {
    imports: ['sqlite', 'better-sqlite3', 'mongoose', 'sequelize', 'prisma', 'typeorm', 'knex', 'pg', 'mysql', 'mongodb', 'redis', 'ioredis', 'firebase', 'supabase'],
    paths: ['model', 'schema', 'migration', 'seed', 'repository', 'entity', 'dao', 'database', 'db', 'store', 'query'],
  },
  infrastructure: {
    imports: ['dotenv', 'winston', 'pino', 'bunyan', 'jest', 'mocha', 'chai', 'webpack', 'vite', 'rollup', 'esbuild', 'docker'],
    paths: ['config', 'configuration', 'setting', 'env', 'constant', 'setup', 'init', 'bootstrap', 'logger', 'log'],
  },
};

const LAYER_ORDER = { presentation: 0, businessLogic: 1, dataAccess: 2, infrastructure: 3 };
const LAYER_COLORS = { presentation: '#3b82f6', businessLogic: '#8b5cf6', dataAccess: '#10b981', infrastructure: '#f59e0b' };

function inferLayer(node) {
  const pathLower = (node.relativePath || '').toLowerCase();
  const importSources = (node.importSources || []).map(s => s.toLowerCase());
  const allImports = importSources.join(' ');

  let scores = { presentation: 0, dataAccess: 0, infrastructure: 0 };

  for (const [layer, indicators] of Object.entries(LAYER_INDICATORS)) {
    for (const imp of indicators.imports) {
      if (allImports.includes(imp)) scores[layer] += 5;
    }
    for (const p of indicators.paths) {
      if (pathLower.includes(p)) scores[layer] += 3;
    }
  }

  // Check functions and exports for additional hints
  const fnNames = (node.functions || []).map(f => f.name.toLowerCase()).join(' ');
  if (fnNames.match(/render|component|jsx|tsx|html|css|style|view|page/)) scores.presentation += 2;
  if (fnNames.match(/query|insert|update|delete|find|save|migrate|seed/)) scores.dataAccess += 2;
  if (fnNames.match(/config|setup|init|log|env/)) scores.infrastructure += 2;

  const maxScore = Math.max(...Object.values(scores));
  if (maxScore === 0) return 'businessLogic';

  for (const [layer, score] of Object.entries(scores)) {
    if (score === maxScore) return layer;
  }
  return 'businessLogic';
}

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

  return loops;
}

function analyze(nodes, edges, metadata, projectPath) {
  // Assign layers
  const enrichedNodes = nodes.map(n => {
    const layer = inferLayer(n);
    return {
      ...n,
      layer,
      layerOrder: LAYER_ORDER[layer],
      layerColor: LAYER_COLORS[layer],
      perspectiveType: 'architecture',
    };
  });

  // Detect violations: data access importing from presentation, or infra from presentation
  const nodeLayerMap = {};
  enrichedNodes.forEach(n => { nodeLayerMap[n.id] = n.layer; });

  const enrichedEdges = edges.map(e => {
    const sourceLayer = nodeLayerMap[e.source];
    const targetLayer = nodeLayerMap[e.target];
    const sourceOrder = LAYER_ORDER[sourceLayer] || 1;
    const targetOrder = LAYER_ORDER[targetLayer] || 1;

    // Violation: lower layer importing from higher layer (data→presentation)
    const isViolation = sourceOrder > targetOrder && sourceLayer !== 'infrastructure';
    return {
      ...e,
      sourceLayer,
      targetLayer,
      isViolation,
      perspectiveType: 'architecture',
    };
  });

  const violations = enrichedEdges.filter(e => e.isViolation);
  const layerCounts = {};
  enrichedNodes.forEach(n => { layerCounts[n.layer] = (layerCounts[n.layer] || 0) + 1; });

  const circularDeps = findCircularDependencies(enrichedEdges);

  return {
    perspectiveId: 'architecture',
    nodes: enrichedNodes,
    edges: enrichedEdges,
    metadata: {
      layerCounts,
      violationCount: violations.length,
      violations: violations.slice(0, 20).map(v => ({ source: v.source, target: v.target, sourceLayer: v.sourceLayer, targetLayer: v.targetLayer })),
      layerColors: LAYER_COLORS,
      circularDependencyCount: circularDeps.length,
      circularDeps: circularDeps.slice(0, 10).map(loop => loop.map(id => id.split('/').pop())),
    },
    chatContext: buildChatContext({ nodes: enrichedNodes, edges: enrichedEdges, layerCounts, violations, circularDeps }),
  };
}

function buildChatContext(data) {
  const { nodes, layerCounts, violations, circularDeps } = data;

  return `ARCHITECTURE LAYERS PERSPECTIVE CONTEXT:
You are analyzing the architectural layer structure of this codebase.

LAYER DISTRIBUTION:
- Presentation Layer: ${layerCounts.presentation || 0} files (routes, controllers, views, components)
- Business Logic: ${layerCounts.businessLogic || 0} files (services, core logic)
- Data Access: ${layerCounts.dataAccess || 0} files (models, repositories, database)
- Infrastructure: ${layerCounts.infrastructure || 0} files (config, logging, build)

ARCHITECTURAL VIOLATIONS (${violations.length} detected):
${violations.length === 0 ? 'None — clean architecture!' : violations.slice(0, 10).map(v => `⚠ ${v.source.split('/').pop()} [${v.sourceLayer}] imports ${v.target.split('/').pop()} [${v.targetLayer}]`).join('\n')}

CIRCULAR DEPENDENCIES (${circularDeps.length} detected):
${circularDeps.length === 0 ? 'No loops found.' : circularDeps.slice(0, 10).map((loop, i) => `${i+1}. ${loop.map(id => id.split('/').pop()).join(' ➜ ')}`).join('\n')}

RULES:
- Presentation → Business Logic → Data Access is the correct dependency direction
- Data Access should NOT import from Presentation (violation)
- Infrastructure can be imported by any layer

The user wants to understand if their codebase follows clean architecture principles, and where violations exist.`;
}

module.exports = { analyze, buildChatContext };
