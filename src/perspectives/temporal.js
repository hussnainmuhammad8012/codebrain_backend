/**
 * Temporal Evolution Perspective
 * Uses git history (if available) to detect change frequency, hotspots, and staleness.
 */

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

function getGitHistory(projectPath) {
  try {
    let gitDir = null;
    let currentPath = projectPath;
    for (let i = 0; i < 4; i++) {
      const checkPath = path.join(currentPath, '.git');
      if (fs.existsSync(checkPath)) {
        gitDir = checkPath;
        break;
      }
      currentPath = path.dirname(currentPath);
    }
    
    if (!gitDir) return null;
    
    // We run git commands in the directory where .git was found
    const gitCwd = path.dirname(gitDir);

    // Get commit count per file
    const log = execSync(
      'git log --name-only --format="" --since="365 days ago" -- "*.js" "*.ts" "*.jsx" "*.tsx" "*.py" "*.java" "*.go" "*.rs"',
      { cwd: gitCwd, encoding: 'utf8', timeout: 30000, stdio: ['pipe', 'pipe', 'pipe'] }
    );

    const fileCounts = {};
    log.split('\n').filter(l => l.trim()).forEach(file => {
      fileCounts[file.trim()] = (fileCounts[file.trim()] || 0) + 1;
    });

    // Get recently added files (last 30 days)
    let recentFiles = [];
    try {
      const recent = execSync(
        'git log --diff-filter=A --name-only --format="" --since="30 days ago"',
        { cwd: gitCwd, encoding: 'utf8', timeout: 15000, stdio: ['pipe', 'pipe', 'pipe'] }
      );
      recentFiles = recent.split('\n').filter(l => l.trim()).map(f => f.trim());
    } catch (e) { /* ignore */ }

    return { fileCounts, recentFiles };
  } catch (e) {
    console.warn('Git history unavailable:', e.message);
    return null;
  }
}

function analyze(nodes, edges, metadata, projectPath) {
  const gitData = getGitHistory(projectPath);
  const hasGit = gitData !== null;

  const enrichedNodes = nodes.map(n => {
    let changeFrequency = 0;
    let isRecent = false;
    let isStale = false;
    let commitCount = 0;

    if (hasGit) {
      // Try matching relative path
      commitCount = gitData.fileCounts[n.relativePath] || gitData.fileCounts[n.relativePath.replace(/\\/g, '/')] || 0;
      changeFrequency = Math.min(commitCount * 5, 100);
      isRecent = gitData.recentFiles.includes(n.relativePath) || gitData.recentFiles.includes(n.relativePath.replace(/\\/g, '/'));
      isStale = commitCount === 0 && !isRecent;
    }

    // Combined temporal risk: high centrality + high change freq = dangerous
    const temporalRisk = hasGit ? Math.round(((n.centrality || 0) * 0.5) + (changeFrequency * 0.5)) : 0;

    return {
      ...n,
      changeFrequency,
      commitCount,
      isRecent,
      isStale,
      temporalRisk,
      hasGitData: hasGit,
      perspectiveType: 'temporal',
    };
  });

  const hotspots = hasGit ? [...enrichedNodes]
    .filter(n => n.commitCount > 0)
    .sort((a, b) => b.changeFrequency - a.changeFrequency)
    .slice(0, 15) : [];

  const staleFiles = enrichedNodes.filter(n => n.isStale);
  const recentFiles = enrichedNodes.filter(n => n.isRecent);
  const dangerousHotspots = hotspots.filter(n => (n.centrality || 0) > 30);

  return {
    perspectiveId: 'temporal',
    nodes: enrichedNodes,
    edges: edges.map(e => ({ ...e, perspectiveType: 'temporal' })),
    metadata: {
      hasGitData: hasGit,
      hotspots: hotspots.map(n => ({ id: n.id, path: n.relativePath, commits: n.commitCount, centrality: n.centrality })),
      staleCount: staleFiles.length,
      recentCount: recentFiles.length,
      dangerousHotspotCount: dangerousHotspots.length,
    },
    chatContext: buildChatContext({ hasGit, hotspots, staleFiles, recentFiles, dangerousHotspots, enrichedNodes }),
  };
}

function buildChatContext(data) {
  const { hasGit, hotspots, staleFiles, recentFiles, dangerousHotspots, enrichedNodes } = data;

  if (!hasGit) {
    return `TEMPORAL EVOLUTION PERSPECTIVE CONTEXT:
No git history available for this project. The temporal perspective requires a .git directory.
Recommend the user initialize git or clone from a repository to enable change frequency analysis.`;
  }

  return `TEMPORAL EVOLUTION PERSPECTIVE CONTEXT:
You are analyzing the change history and evolution of this codebase (last 365 days).

CHANGE HOTSPOTS (most frequently modified files):
${hotspots.slice(0, 10).map((n, i) => `${i + 1}. ${n.relativePath} — ${n.commitCount} commits, centrality: ${n.centrality || 0}`).join('\n')}

🔴 DANGEROUS HOTSPOTS (frequently changed + high centrality = highest bug risk):
${dangerousHotspots.slice(0, 5).map(n => `- ${n.relativePath} — ${n.commitCount} commits, centrality: ${n.centrality}`).join('\n') || 'None — good sign!'}

RECENTLY ADDED (last 30 days): ${recentFiles.length} files
STALE FILES (no changes in 365 days): ${staleFiles.length} files

The user wants to understand change patterns, find risky hotspots, and identify stale/abandoned code.`;
}

module.exports = { analyze, buildChatContext };
