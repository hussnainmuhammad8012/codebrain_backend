/**
 * Risk & Quality Heatmap Perspective
 * Calculates risk score from centrality, complexity, and test coverage.
 */

function hasTestFile(nodeId, nodes) {
  const base = nodeId.replace(/\.[^.]+$/, '');
  const testPatterns = [base + '.test.', base + '.spec.', base + '_test.', '__tests__/' + nodeId.split('/').pop()];
  return nodes.some(n => testPatterns.some(p => n.id.toLowerCase().includes(p.toLowerCase())));
}

function calculateComplexity(node) {
  const fnCount = node.functionCount || 0;
  const loc = node.linesOfCode || 0;
  const importCount = node.importCount || 0;
  const classCount = node.classCount || 0;

  // Normalize to 0-100
  const locScore = Math.min(loc / 5, 100);
  const fnScore = Math.min(fnCount * 5, 100);
  const importScore = Math.min(importCount * 10, 100);
  const classScore = Math.min(classCount * 15, 100);

  return Math.round((locScore * 0.3) + (fnScore * 0.3) + (importScore * 0.2) + (classScore * 0.2));
}

function analyze(nodes, edges, metadata, projectPath) {
  const enrichedNodes = nodes.map(n => {
    const centrality = n.centrality || 0;
    const complexity = calculateComplexity(n);
    const hasCoverage = hasTestFile(n.id, nodes);
    const coverageScore = hasCoverage ? 0 : 100; // 0 = covered (low risk), 100 = uncovered (high risk)

    const riskScore = Math.round(
      (centrality * 0.3) +
      (complexity * 0.3) +
      (coverageScore * 0.4)
    );

    const riskFactors = [];
    if (centrality > 60) riskFactors.push(`High centrality (${centrality}/100)`);
    if (complexity > 60) riskFactors.push(`High complexity (${complexity}/100)`);
    if (!hasCoverage) riskFactors.push('No test coverage detected');
    if (n.bridgeScore > 50) riskFactors.push(`Bridge module (${n.bridgeScore}/100)`);

    // Color: blue (safe) → yellow → red (danger)
    const hue = Math.round((1 - riskScore / 100) * 120); // 120=green, 0=red
    const riskColor = `hsl(${hue}, 80%, 50%)`;

    return {
      ...n,
      riskScore: Math.min(riskScore, 100),
      complexityScore: complexity,
      hasTestCoverage: hasCoverage,
      riskFactors,
      riskColor,
      perspectiveType: 'risk',
    };
  });

  const topRisky = [...enrichedNodes].sort((a, b) => b.riskScore - a.riskScore).slice(0, 15);
  const avgRisk = Math.round(enrichedNodes.reduce((sum, n) => sum + n.riskScore, 0) / (enrichedNodes.length || 1));
  const coveredCount = enrichedNodes.filter(n => n.hasTestCoverage).length;

  return {
    perspectiveId: 'risk',
    nodes: enrichedNodes,
    edges: edges.map(e => ({ ...e, perspectiveType: 'risk' })),
    metadata: {
      averageRiskScore: avgRisk,
      topRiskyFiles: topRisky.map(n => ({ id: n.id, path: n.relativePath, riskScore: n.riskScore, factors: n.riskFactors })),
      testCoverage: { covered: coveredCount, total: enrichedNodes.length, percent: Math.round((coveredCount / (enrichedNodes.length || 1)) * 100) },
    },
    chatContext: buildChatContext({ enrichedNodes, topRisky, avgRisk, coveredCount }),
  };
}

function buildChatContext(data) {
  const { enrichedNodes, topRisky, avgRisk, coveredCount } = data;
  return `RISK & QUALITY HEATMAP PERSPECTIVE CONTEXT:
You are analyzing risk levels across the codebase.

OVERALL: Average risk score: ${avgRisk}/100 across ${enrichedNodes.length} files.
TEST COVERAGE: ${coveredCount}/${enrichedNodes.length} files have associated tests (${Math.round((coveredCount / (enrichedNodes.length || 1)) * 100)}%).

TOP 10 RISKIEST FILES:
${topRisky.slice(0, 10).map((n, i) => `${i + 1}. ${n.relativePath} — risk: ${n.riskScore}/100\n   ${n.riskFactors.join(', ')}`).join('\n')}

RISK FORMULA: (centrality × 0.3) + (complexity × 0.3) + (no-test-coverage × 0.4)
Files with high centrality AND no tests are the most dangerous.

The user wants to find risky files, understand quality hotspots, and prioritize testing/refactoring.`;
}

module.exports = { analyze, buildChatContext };
