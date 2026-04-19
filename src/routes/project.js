const express = require('express');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const router = express.Router();
const { scanProject } = require('../scanner');
const { buildGraph } = require('../graph/builder');
const { saveGraph, loadGraph, updateProjectInfo, getActiveSessions, getSessionHistory, getDecisions } = require('../graph/store');
const { startWatcher, stopWatcher } = require('../watcher');
const { UPLOAD_DIR, CLONE_DIR } = require('../config');

/**
 * Generate a comprehensive AI-ready brain export.
 * This is the "context persistence" document that you paste into
 * ANY AI tool to restore full project understanding instantly.
 */
function generateBrainSummary(project, nodes, edges, metadata, sessions, decisions) {
  const languageCounts = {};
  for (const n of nodes) {
    languageCounts[n.language] = (languageCounts[n.language] || 0) + 1;
  }

  // Find nucleus and bridges from metadata or calculate from nodes
  const nucleus = metadata?.nucleus || [...nodes]
    .sort((a, b) => (b.centrality || 0) - (a.centrality || 0))
    .slice(0, 5)
    .map(n => ({ id: n.id, centrality: n.centrality, domain: n.domain }));

  const bridges = metadata?.bridges || [...nodes]
    .filter(n => (n.bridgeScore || 0) > 20)
    .sort((a, b) => (b.bridgeScore || 0) - (a.bridgeScore || 0))
    .slice(0, 5)
    .map(n => ({ id: n.id, bridgeScore: n.bridgeScore, domain: n.domain }));

  const domainCounts = {};
  for (const n of nodes) {
    domainCounts[n.domain || 'core'] = (domainCounts[n.domain || 'core'] || 0) + 1;
  }

  const json = {
    projectName: project.name,
    projectPath: project.path,
    lastScanned: new Date(project.last_scanned).toLocaleString(),
    currentStatus: project.status || 'No status set.',
    endGoal: project.goal || 'No goal set.',
    techStack: languageCounts,
    stats: {
      totalFiles: nodes.length,
      totalEdges: edges.length,
      deadCodeFiles: nodes.filter(n => n.isOrphan).length,
      components: metadata?.componentCount || 1,
    },
    nucleus,
    bridges,
    domains: domainCounts,
    activeSessions: sessions || [],
    architectureDecisions: decisions || [],
    architecture: {
      nodes: nodes.map(n => ({
        id: n.id,
        language: n.language,
        domain: n.domain,
        centrality: n.centrality,
        bridgeScore: n.bridgeScore,
        isOrphan: n.isOrphan,
        exports: n.exports || [],
        functions: (n.functions || []).map(f => ({
          name: f.name,
          params: f.params || [],
          summary: f.summary || '',
        })),
      })),
      relationships: edges.map(e => ({
        source: e.source,
        target: e.target,
        type: e.type,
      })),
    },
  };

  // The markdown is the "handoff prompt" — designed to be pasted into ANY AI
  const markdown = `# CodeBrain: ${project.name}
> **This is an AI-generated project brain. Paste this into any AI coding assistant to restore full context.**

## Project Overview
- **Path**: ${project.path}
- **Last Scanned**: ${new Date(project.last_scanned).toLocaleString()}
- **Current Status**: ${project.status || 'N/A'}
- **End Goal**: ${project.goal || 'N/A'}

## Tech Stack
${Object.entries(languageCounts).map(([lang, count]) => `- **${lang}**: ${count} files`).join('\n')}

## Stats
- Total Files: ${nodes.length}
- Total Connections: ${edges.length}
- Dead Code: ${nodes.filter(n => n.isOrphan).length} files
- Subsystems: ${metadata?.componentCount || 1}

## 🧠 Project Nucleus (Most Important Files)
These are the files the entire project depends on. Change them carefully.
${nucleus.map((n, i) => `${i + 1}. **${n.id}** (importance: ${n.centrality}, domain: ${n.domain})`).join('\n')}

## 🌉 Bridge Modules (Connection Points)
These files connect different parts of the codebase. If they break, subsystems lose communication.
${bridges.length > 0 ? bridges.map(n => `- **${n.id}** (bridge score: ${n.bridgeScore}, domain: ${n.domain})`).join('\n') : 'None detected.'}

## 📁 Domain Clustering
${Object.entries(domainCounts).sort((a, b) => b[1] - a[1]).map(([domain, count]) => `- **${domain}**: ${count} files`).join('\n')}

${decisions && decisions.length > 0 ? `## ⚖️ ARCHITECTURE DECISIONS (DO NOT VIOLATE)
These patterns are established and MUST be followed:
${decisions.map(d => `### ${d.title}
${d.description}
*Category: ${d.category || 'general'}*
`).join('\n')}` : ''}

${sessions && sessions.length > 0 ? `## 🔄 ACTIVE WORK (Current Session)
${sessions.map(s => `### Task: ${s.task_description || 'Untitled'}
- **Files in progress**: ${JSON.parse(s.files_in_progress || '[]').join(', ') || 'None specified'}
- **Current approach**: ${s.current_approach || 'Not specified'}
- **Blockers**: ${s.blockers || 'None'}
- **Last AI tool used**: ${s.ai_tool_used || 'Unknown'}
- **Started**: ${new Date(s.started_at).toLocaleString()}
`).join('\n')}` : ''}

## Architecture Summary
${nodes.map(n => `### ${n.label || n.id} (${n.language}, ${n.domain || 'core'})
- **Path**: ${n.relativePath || n.id}
- **Centrality**: ${n.centrality || 0} | Bridge: ${n.bridgeScore || 0}
- **Imports**: ${n.importSources?.length ? n.importSources.slice(0, 10).join(', ') : 'None'}
- **Exports**: ${(n.exports || []).map(e => e.name).join(', ') || 'None'}
- **Functions**: ${(n.functions || []).map(f => f.name + '(' + (f.params || []).join(', ') + ')').join(', ') || 'None'}`).join('\n\n')}

## Connections
${edges.slice(0, 200).map(e => `- ${e.source} → ${e.target} (${e.type})`).join('\n')}
${edges.length > 200 ? `\n... and ${edges.length - 200} more connections.` : ''}
`;

  return { json, markdown };
}

let currentProjectId = null;
let currentProjectPath = null;
let broadcastFn = null;
function setBroadcast(fn) { broadcastFn = fn; }

// Ensure directories exist
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
if (!fs.existsSync(CLONE_DIR)) fs.mkdirSync(CLONE_DIR, { recursive: true });

// POST /api/project/load - Load project from local path(s)
router.post('/load', (req, res) => {
  const { projectPath, projectPaths } = req.body;

  // Support array of paths (multi-repo) or single path
  const pathsToLoad = projectPaths || (projectPath ? [projectPath] : []);

  if (!pathsToLoad || pathsToLoad.length === 0) {
    return res.status(400).json({ error: 'projectPath or projectPaths is required' });
  }

  let allParsedFiles = [];
  let allErrors = [];
  let validPaths = [];
  let mainProjectName = '';

  try {
    for (const p of pathsToLoad) {
      const absolutePath = path.resolve(p);
      if (fs.existsSync(absolutePath)) {
        console.log(`Scanning project: ${absolutePath}`);
        const { parsedFiles, errors } = scanProject(absolutePath);
        
        // Ensure relative paths stay distinct across repos
        const baseName = path.basename(absolutePath);
        if (!mainProjectName) mainProjectName = baseName;

        // Prefix relativePaths with repo name to prevent collisions if it's a multi-repo load
        if (pathsToLoad.length > 1) {
          parsedFiles.forEach(f => {
            f.relativePath = `${baseName}/${f.relativePath}`;
            // id also needs to be reprefixed if it's based on relative path
            f.id = `${baseName}/${f.id}`;
          });
        }
        
        allParsedFiles = allParsedFiles.concat(parsedFiles);
        allErrors = allErrors.concat(errors);
        validPaths.push(absolutePath);
      } else {
        console.warn(`Skipping invalid path: ${absolutePath}`);
      }
    }

    if (validPaths.length === 0) {
      return res.status(404).json({ error: 'No valid paths found' });
    }

    console.log(`Parsed ${allParsedFiles.length} files total. Errors: ${allErrors.length}`);

    const { nodes, edges, metadata } = buildGraph(allParsedFiles);

    // Use the first repo's path + " and others" if multi, or just the main one
    const mergedPathStr = validPaths.join(',');
    const projectName = validPaths.length > 1 ? `${mainProjectName} (Multi-Repo)` : mainProjectName;
    const portals = validPaths.map(p => path.basename(p));
    
    const projectId = saveGraph(mergedPathStr, projectName, nodes, edges, 'local', metadata);

    currentProjectId = projectId;
    currentProjectPath = validPaths[0]; // primary path for backward compat

    // Start a watcher for each repository
    validPaths.forEach(p => startWatcher(p, projectId, broadcastFn));

    res.json({
      success: true,
      projectId,
      projectName,
      projectPaths: validPaths,
      portals,
      sourceType: 'local',
      stats: {
        totalFiles: nodes.length,
        totalEdges: edges.length,
        orphanCount: nodes.filter(n => n.isOrphan).length,
        errors: allErrors.length,
      },
      techStack: metadata?.languageCounts || {},
      domains: metadata?.domainCounts || {},
    });
  } catch (e) {
    console.error('Project load error:', e);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/project/github - Clone and load from GitHub URL
router.post('/github', async (req, res) => {
  const { githubUrl } = req.body;

  if (!githubUrl) {
    return res.status(400).json({ error: 'githubUrl is required' });
  }

  let repoUrl = githubUrl;
  let repoName = '';

  if (githubUrl.includes('github.com')) {
    const match = githubUrl.match(/github\.com[:/]([^/]+)\/([^/.]+)/);
    if (match) {
      repoName = match[2];
      repoUrl = `https://github.com/${match[1]}/${match[2]}.git`;
    } else if (githubUrl.endsWith('.git')) {
      const parts = githubUrl.split('/');
      repoName = parts[parts.length - 1].replace('.git', '');
    } else {
      const parts = githubUrl.replace('.git', '').split('/');
      repoName = parts[parts.length - 1];
    }
  } else {
    return res.status(400).json({ error: 'Invalid GitHub URL format' });
  }

  const clonePath = path.join(CLONE_DIR, `${repoName}_${Date.now()}`);

  try {
    console.log(`Cloning repository: ${repoUrl}`);
    execSync(`git clone --depth 1 "${repoUrl}" "${clonePath}"`, {
      stdio: 'inherit',
      timeout: 120000
    });

    if (!fs.existsSync(clonePath)) {
      throw new Error('Clone failed - directory not created');
    }

    console.log(`Scanning cloned project: ${clonePath}`);
    const { parsedFiles, errors } = scanProject(clonePath);
    const { nodes, edges, metadata } = buildGraph(parsedFiles);
    const projectId = saveGraph(clonePath, repoName, nodes, edges, 'github', metadata);

    currentProjectId = projectId;
    currentProjectPath = clonePath;

    startWatcher(clonePath, projectId, broadcastFn);

    res.json({
      success: true,
      projectId,
      projectName: repoName,
      projectPath: clonePath,
      sourceType: 'github',
      githubUrl,
      stats: {
        totalFiles: nodes.length,
        totalEdges: edges.length,
        orphanCount: nodes.filter(n => n.isOrphan).length,
        errors: errors.length,
      },
      techStack: metadata?.languageCounts || {},
    });
  } catch (e) {
    console.error('GitHub clone error:', e);
    if (fs.existsSync(clonePath)) {
      try { fs.rmSync(clonePath, { recursive: true, force: true }); } catch (cleanupErr) {}
    }
    res.status(500).json({
      error: `Failed to clone repository: ${e.message}`,
      hint: 'Make sure the repository is public or the URL is correct'
    });
  }
});

// POST /api/project/upload - Handle uploaded zip file
router.post('/upload', (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const uploadPath = path.join(UPLOAD_DIR, `upload_${Date.now()}`);
  const zipPath = req.file.path;

  try {
    fs.mkdirSync(uploadPath, { recursive: true });
    execSync(`unzip -q "${zipPath}" -d "${uploadPath}"`, { stdio: 'inherit', timeout: 60000 });
    fs.unlinkSync(zipPath);

    let projectRoot = uploadPath;
    const entries = fs.readdirSync(uploadPath);

    if (entries.length === 1) {
      const potentialRoot = path.join(uploadPath, entries[0]);
      const stat = fs.statSync(potentialRoot);
      if (stat.isDirectory()) {
        const hasProjectFile = [
          'package.json', 'requirements.txt', 'Cargo.toml', 'go.mod',
          'pubspec.yaml', 'pom.xml', 'build.gradle', 'CMakeLists.txt',
          'Gemfile', 'composer.json', '*.csproj', '*.sln',
        ].some(f => {
          if (f.includes('*')) {
            return fs.readdirSync(potentialRoot).some(e => e.endsWith(f.replace('*', '')));
          }
          return fs.existsSync(path.join(potentialRoot, f));
        });
        if (hasProjectFile) projectRoot = potentialRoot;
      }
    }

    console.log(`Scanning uploaded project: ${projectRoot}`);
    const { parsedFiles, errors } = scanProject(projectRoot);
    const { nodes, edges, metadata } = buildGraph(parsedFiles);
    const projectName = path.basename(projectRoot);
    const projectId = saveGraph(projectRoot, projectName, nodes, edges, 'upload', metadata);

    currentProjectId = projectId;
    currentProjectPath = projectRoot;

    startWatcher(projectRoot, projectId, broadcastFn);

    res.json({
      success: true,
      projectId,
      projectName,
      projectPath: projectRoot,
      sourceType: 'upload',
      stats: {
        totalFiles: nodes.length,
        totalEdges: edges.length,
        orphanCount: nodes.filter(n => n.isOrphan).length,
        errors: errors.length,
      },
      techStack: metadata?.languageCounts || {},
    });
  } catch (e) {
    console.error('Upload error:', e);
    if (fs.existsSync(uploadPath)) {
      try { fs.rmSync(uploadPath, { recursive: true, force: true }); } catch (cleanupErr) {}
    }
    res.status(500).json({ error: `Failed to process upload: ${e.message}` });
  }
});

// GET /api/project/status
router.get('/status', (req, res) => {
  if (!currentProjectId) {
    return res.json({ loaded: false });
  }

  const graphData = loadGraph(currentProjectId);
  if (!graphData) {
    return res.json({ loaded: false });
  }

  res.json({
    loaded: true,
    projectId: currentProjectId,
    projectPath: currentProjectPath,
    projectName: graphData.project.name,
    sourceType: graphData.project.source_type || 'local',
    lastScanned: graphData.project.last_scanned,
    status: graphData.project.status,
    goal: graphData.project.goal,
    techStack: graphData.project.tech_stack ? JSON.parse(graphData.project.tech_stack) : {},
    portals: graphData.project.path.split(',').map(p => path.basename(p)),
    stats: {
      totalFiles: graphData.nodes.length,
      totalEdges: graphData.edges.length,
      orphanCount: graphData.nodes.filter(n => n.isOrphan).length,
    },
  });
});

// POST /api/project/:projectId/info - Update project status and goal
router.post('/:projectId/info', (req, res) => {
  const { projectId } = req.params;
  const { status, goal } = req.body;
  try {
    updateProjectInfo(projectId, { status, goal });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/project/:projectId/export - Export the brain (THE CRITICAL HANDOFF DOCUMENT)
router.get('/:projectId/export', (req, res) => {
  const { projectId } = req.params;
  try {
    const graphData = loadGraph(projectId);
    if (!graphData) return res.status(404).json({ error: 'Project not found' });

    const { project, nodes, edges, metadata } = graphData;
    const sessions = getActiveSessions(projectId);
    const decisions = getDecisions(projectId);
    const brain = generateBrainSummary(project, nodes, edges, metadata, sessions, decisions);

    res.json(brain);
  } catch (e) {
    console.error('Export brain error:', e);
    res.status(500).json({ error: e.message });
  }
});

module.exports = { router, setBroadcast };
