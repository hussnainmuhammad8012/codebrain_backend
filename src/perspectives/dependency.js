/**
 * Dependency Perspective — Enhanced version of current graph view.
 * Adds edge weights, danger scores, and subsystem analysis.
 */

function analyze(nodes, edges, metadata, projectPath) {
  // Calculate in-degree (how many files import this one)
  const inDegree = {};
  const outDegree = {};
  nodes.forEach(n => { inDegree[n.id] = 0; outDegree[n.id] = 0; });
  edges.forEach(e => {
    inDegree[e.target] = (inDegree[e.target] || 0) + 1;
    outDegree[e.source] = (outDegree[e.source] || 0) + 1;
  });

  // Enrich edges with weight
  const edgeWeightMap = {};
  edges.forEach(e => {
    edgeWeightMap[e.target] = (edgeWeightMap[e.target] || 0) + 1;
  });

  const enrichedEdges = edges.map(e => ({
    ...e,
    weight: edgeWeightMap[e.target] || 1,
  }));

  // Enrich nodes with danger score + degree info
  const enrichedNodes = nodes.map(n => {
    const centrality = n.centrality || 0;
    const inDeg = inDegree[n.id] || 0;
    const bridge = n.bridgeScore || 0;
    const dangerScore = Math.round((centrality * 0.4) + (inDeg * 10 * 0.3) + (bridge * 0.3));

    return {
      ...n,
      inDegree: inDeg,
      outDegree: outDegree[n.id] || 0,
      dangerScore: Math.min(dangerScore, 100),
      perspectiveType: 'dependency',
    };
  });

  // Sort by danger to find top dangerous files
  const dangerFiles = [...enrichedNodes]
    .sort((a, b) => b.dangerScore - a.dangerScore)
    .slice(0, 10);

  const orphans = enrichedNodes.filter(n => n.isOrphan);

  return {
    perspectiveId: 'dependency',
    nodes: enrichedNodes,
    edges: enrichedEdges,
    metadata: {
      ...metadata,
      dangerFiles: dangerFiles.map(n => ({ id: n.id, dangerScore: n.dangerScore, centrality: n.centrality })),
      orphanCount: orphans.length,
      totalInDegree: Object.values(inDegree).reduce((a, b) => a + b, 0),
    },
    chatContext: buildChatContext({ nodes: enrichedNodes, edges: enrichedEdges, metadata, dangerFiles, orphans }),
  };
}

function buildChatContext(data) {
  const { nodes, edges, dangerFiles, orphans } = data;
  const nucleus = [...nodes].sort((a, b) => (b.centrality || 0) - (a.centrality || 0)).slice(0, 5);
  const bridges = [...nodes].filter(n => (n.bridgeScore || 0) > 20).sort((a, b) => b.bridgeScore - a.bridgeScore).slice(0, 5);

  return `DEPENDENCY PERSPECTIVE CONTEXT:
You are analyzing the dependency structure of this codebase.

STATS: ${nodes.length} files, ${edges.length} dependency links, ${orphans.length} orphaned files.

TOP DANGER ZONES (high centrality + many dependents):
${dangerFiles.map((n, i) => `${i + 1}. ${n.relativePath} — danger: ${n.dangerScore}/100, centrality: ${n.centrality}, ${n.inDegree} files depend on it`).join('\n')}

NUCLEUS FILES (most important by PageRank):
${nucleus.map(n => `- ${n.relativePath} (centrality: ${n.centrality})`).join('\n')}

BRIDGE FILES (connect subsystems):
${bridges.map(n => `- ${n.relativePath} (bridge score: ${n.bridgeScore})`).join('\n')}

ORPHANED FILES (no imports, potentially dead code):
${orphans.slice(0, 15).map(n => `- ${n.relativePath}`).join('\n')}${orphans.length > 15 ? `\n... and ${orphans.length - 15} more` : ''}

The user wants to understand file relationships, refactoring risks, module coupling, and dead code.
If asked about impact, reason through the import graph.`;
}

module.exports = { analyze, buildChatContext };
