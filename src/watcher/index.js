const chokidar = require('chokidar');
const path = require('path');
const { parseFile } = require('../parser');
const { buildGraph } = require('../graph/builder');
const { updateNode, removeNode, loadGraph } = require('../graph/store');
const { SUPPORTED_EXTENSIONS, IGNORED_DIRS } = require('../config');

let watcher = null;
let currentProjectId = null;
let currentProjectRoot = null;
let broadcastFn = null;

function startWatcher(projectRoot, projectId, onBroadcast) {
  if (watcher) {
    watcher.close();
    watcher = null;
  }

  currentProjectId = projectId;
  currentProjectRoot = projectRoot;
  broadcastFn = onBroadcast;

  const ignoredPattern = new RegExp(IGNORED_DIRS.map(d => `(${d}/)`).join('|'));

  watcher = chokidar.watch(projectRoot, {
    ignored: [ignoredPattern, /(^|[\/\\])\../],
    persistent: true,
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 300,
      pollInterval: 100,
    },
  });

  watcher
    .on('change', filePath => handleFileChange(filePath, 'changed'))
    .on('add', filePath => handleFileChange(filePath, 'added'))
    .on('unlink', filePath => handleFileRemoved(filePath));

  console.log(`Watching ${projectRoot} for changes...`);
}

function handleFileChange(absolutePath, eventType) {
  const ext = path.extname(absolutePath).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(ext)) return;

  try {
    const parsed = parseFile(absolutePath, currentProjectRoot);
    if (!parsed) return;

    const graphData = loadGraph(currentProjectId);
    if (!graphData) return;

    removeNode(currentProjectId, parsed.id);

    const allNodes = graphData.nodes.filter(n => n.id !== parsed.id);
    const { nodes: newNodes } = buildGraph([parsed, ...allNodes.map(n => ({
      id: n.id,
      relativePath: n.relativePath,
      language: n.language,
      linesOfCode: n.linesOfCode,
      imports: [], exports: [], functions: [], classes: [],
      lastModified: n.lastModified,
    }))]);

    const updatedNode = newNodes.find(n => n.id === parsed.id);
    if (updatedNode) {
      updateNode(currentProjectId, updatedNode);
    }

    if (broadcastFn) {
      broadcastFn({
        type: 'FILE_UPDATED',
        nodeId: parsed.id,
        node: updatedNode,
        eventType,
      });
    }

    console.log(`File ${eventType}: ${parsed.relativePath}`);
  } catch (e) {
    console.error(`Watcher error for ${absolutePath}:`, e.message);
  }
}

function handleFileRemoved(absolutePath) {
  if (!currentProjectId) return;
  const relativePath = path.relative(currentProjectRoot, absolutePath);
  removeNode(currentProjectId, relativePath);

  if (broadcastFn) {
    broadcastFn({ type: 'FILE_REMOVED', nodeId: relativePath });
  }

  console.log(`File removed: ${relativePath}`);
}

function stopWatcher() {
  if (watcher) {
    watcher.close();
    watcher = null;
  }
}

module.exports = { startWatcher, stopWatcher };
