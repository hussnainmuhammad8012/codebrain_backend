const {
  calculateEigenvectorCentrality,
  calculateBetweennessCentrality,
  detectDomain,
  findConnectedComponents,
} = require('./analyzer');

function buildGraph(parsedFiles) {
  const knownIds = new Set(parsedFiles.map(f => f.id));
  console.log(`Building graph with ${parsedFiles.length} files. Known IDs: ${knownIds.size}`);

  const nodesWithEdges = new Set();
  const edges = [];
  const edgeSet = new Set();

  for (const file of parsedFiles) {
    for (const imp of file.imports) {
      if (!imp.resolvedPath) continue;

      let targetId = findBestMatch(imp.resolvedPath, knownIds);
      if (!targetId || targetId === file.id) continue;

      const edgeId = `${file.id}->${targetId}`;
      if (edgeSet.has(edgeId)) continue;
      edgeSet.add(edgeId);

      edges.push({
        id: edgeId,
        source: file.id,
        target: targetId,
        type: imp.type || 'import',
        specifiers: imp.specifiers || [],
      });

      nodesWithEdges.add(file.id);
      nodesWithEdges.add(targetId);
    }
  }

  // Build basic nodes
  const nodes = parsedFiles.map(file => {
    const folder = file.relativePath.includes('/')
      ? file.relativePath.split('/').slice(0, -1).join('/')
      : 'root';

    const domain = detectDomain(file.relativePath, file.functions, file.exports);

    return {
      id: file.id,
      label: file.relativePath.split('/').pop(),
      relativePath: file.relativePath,
      language: file.language,
      linesOfCode: file.linesOfCode,
      exportCount: file.exports.length,
      importCount: new Set(file.imports.map(i => i.source)).size,
      functionCount: file.functions.length,
      classCount: file.classes.length,
      functions: file.functions,
      classes: file.classes,
      exports: file.exports,
      summary: file.fileSummary || '',
      importSources: file.imports.map(i => i.source),
      codeContent: file.codeContent || '',
      isOrphan: !nodesWithEdges.has(file.id),
      group: folder,
      domain,
      lastModified: file.lastModified,
    };
  });

  // Calculate graph theory metrics
  const eigenvector = calculateEigenvectorCentrality(nodes, edges);
  const betweenness = calculateBetweennessCentrality(nodes, edges);
  const components = findConnectedComponents(nodes, edges);

  // Enrich nodes with metrics
  for (const node of nodes) {
    node.centrality = eigenvector[node.id] || 0;
    node.bridgeScore = betweenness[node.id] || 0;
    node.componentId = components.findIndex(c => c.includes(node.id));
  }

  // Detect tech stack
  const languageCounts = {};
  for (const node of nodes) {
    languageCounts[node.language] = (languageCounts[node.language] || 0) + 1;
  }

  // Find nucleus (top 5 most central files)
  const nucleus = [...nodes]
    .sort((a, b) => b.centrality - a.centrality)
    .slice(0, 5)
    .map(n => ({ id: n.id, centrality: n.centrality, domain: n.domain }));

  // Find bridge modules (top 5 highest betweenness)
  const bridges = [...nodes]
    .filter(n => n.bridgeScore > 20)
    .sort((a, b) => b.bridgeScore - a.bridgeScore)
    .slice(0, 5)
    .map(n => ({ id: n.id, bridgeScore: n.bridgeScore, domain: n.domain }));

  // Domain summary
  const domainCounts = {};
  for (const node of nodes) {
    domainCounts[node.domain] = (domainCounts[node.domain] || 0) + 1;
  }

  console.log(`Graph built: ${nodes.length} nodes, ${edges.length} edges, ${components.length} components`);
  console.log(`Tech stack: ${JSON.stringify(languageCounts)}`);
  console.log(`Nucleus: ${nucleus.map(n => n.id).join(', ')}`);

  return {
    nodes,
    edges,
    metadata: {
      languageCounts,
      domainCounts,
      nucleus,
      bridges,
      componentCount: components.length,
    },
  };
}

function findBestMatch(resolvedPath, knownIds) {
  // Build a lowercase map for case-insensitive lookup on Windows
  const lowerKnownIds = {};
  for (const id of knownIds) {
    lowerKnownIds[id.toLowerCase()] = id;
  }

  const search = (p) => lowerKnownIds[p.toLowerCase()] || null;

  let match = search(resolvedPath);
  if (match) return match;

  const extensions = ['.js', '.jsx', '.ts', '.tsx', '.py', '.mjs', '.java', '.kt', '.dart',
                      '.go', '.rs', '.php', '.rb', '.cs', '.cpp', '.hpp', '.h', '.c'];
  for (const ext of extensions) {
    match = search(resolvedPath + ext);
    if (match) return match;

    const indexCandidate = resolvedPath.replace(/\/$/, '') + '/index' + ext;
    match = search(indexCandidate);
    if (match) return match;
  }

  return null;
}

module.exports = { buildGraph };
