/**
 * Data Flow Perspective
 * Traces how data moves from entry points through transformations to storage/output.
 */

const ENTRY_PATTERNS = [/router\.(get|post|put|patch|delete)/i, /app\.(get|post|put|patch|delete)/i, /createServer/i, /addEventListener/i, /\.on\(/i, /schedule|cron/i];
const STORAGE_PATTERNS = [/\.save\(/i, /\.create\(/i, /\.insert/i, /\.update\(/i, /\.delete\(/i, /\.write/i, /\.exec\(/i, /prepare\(/i, /query\(/i];
const VALIDATION_PATTERNS = [/validate/i, /sanitize/i, /check/i, /verify/i, /assert/i, /schema/i, /joi|zod|yup/i];
const OUTPUT_PATTERNS = [/res\.json/i, /res\.send/i, /res\.render/i, /response\./i, /return.*json/i, /emit\(/i, /broadcast/i];

function classifyDataRole(node) {
  const code = (node.codeContent || '').substring(0, 3000);
  const fns = (node.functions || []).map(f => f.name.toLowerCase()).join(' ');
  const path = (node.relativePath || '').toLowerCase();

  let scores = { entry: 0, validation: 0, transform: 0, storage: 0, output: 0 };

  ENTRY_PATTERNS.forEach(p => { if (p.test(code) || p.test(fns)) scores.entry += 3; });
  STORAGE_PATTERNS.forEach(p => { if (p.test(code) || p.test(fns)) scores.storage += 3; });
  VALIDATION_PATTERNS.forEach(p => { if (p.test(code) || p.test(fns)) scores.validation += 3; });
  OUTPUT_PATTERNS.forEach(p => { if (p.test(code) || p.test(fns)) scores.output += 2; });

  if (path.includes('route') || path.includes('handler') || path.includes('controller')) scores.entry += 2;
  if (path.includes('model') || path.includes('store') || path.includes('db') || path.includes('repository')) scores.storage += 2;
  if (path.includes('validator') || path.includes('schema') || path.includes('middleware')) scores.validation += 2;

  const max = Math.max(...Object.values(scores));
  if (max === 0) return 'transform';

  for (const [role, score] of Object.entries(scores)) {
    if (score === max) return role;
  }
  return 'transform';
}

const DATA_ROLE_COLORS = { entry: '#22c55e', validation: '#eab308', transform: '#3b82f6', storage: '#a855f7', output: '#f97316' };
const DATA_ROLE_ORDER = { entry: 0, validation: 1, transform: 2, storage: 3, output: 4 };

function analyze(nodes, edges, metadata, projectPath) {
  const enrichedNodes = nodes.map(n => {
    const dataRole = classifyDataRole(n);
    return {
      ...n,
      dataRole,
      dataRoleColor: DATA_ROLE_COLORS[dataRole],
      dataRoleOrder: DATA_ROLE_ORDER[dataRole],
      perspectiveType: 'dataflow',
    };
  });

  const nodeRoleMap = {};
  enrichedNodes.forEach(n => { nodeRoleMap[n.id] = n.dataRole; });

  const enrichedEdges = edges.map(e => ({
    ...e,
    sourceRole: nodeRoleMap[e.source] || 'transform',
    targetRole: nodeRoleMap[e.target] || 'transform',
    perspectiveType: 'dataflow',
  }));

  const roleCounts = {};
  enrichedNodes.forEach(n => { roleCounts[n.dataRole] = (roleCounts[n.dataRole] || 0) + 1; });

  const entryPoints = enrichedNodes.filter(n => n.dataRole === 'entry');
  const storagePoints = enrichedNodes.filter(n => n.dataRole === 'storage');

  return {
    perspectiveId: 'dataflow',
    nodes: enrichedNodes,
    edges: enrichedEdges,
    metadata: {
      roleCounts,
      entryPoints: entryPoints.map(n => n.relativePath),
      storagePoints: storagePoints.map(n => n.relativePath),
      dataRoleColors: DATA_ROLE_COLORS,
    },
    chatContext: buildChatContext({ nodes: enrichedNodes, roleCounts, entryPoints, storagePoints }),
  };
}

function buildChatContext(data) {
  const { roleCounts, entryPoints, storagePoints } = data;
  return `DATA FLOW PERSPECTIVE CONTEXT:
You are analyzing how data flows through this codebase.

DATA ROLE DISTRIBUTION:
- Entry Points (API routes, event listeners): ${roleCounts.entry || 0} files
- Validation (input checking, schema validation): ${roleCounts.validation || 0} files
- Transform (business logic, processing): ${roleCounts.transform || 0} files
- Storage (database, file writes): ${roleCounts.storage || 0} files
- Output (responses, emissions): ${roleCounts.output || 0} files

ENTRY POINTS:
${entryPoints.slice(0, 10).map(n => `→ ${n.relativePath || n}`).join('\n')}

STORAGE ENDPOINTS:
${storagePoints.slice(0, 10).map(n => `← ${n.relativePath || n}`).join('\n')}

The user wants to trace data from creation to deletion, understand transformation steps, and identify where specific pieces of data travel.`;
}

module.exports = { analyze, buildChatContext };
