const Database = require('better-sqlite3');
const { DB_PATH } = require('../config');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    initSchema();
  }
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL,
      name TEXT NOT NULL,
      last_scanned INTEGER,
      source_type TEXT DEFAULT 'local',
      status TEXT,
      goal TEXT,
      tech_stack TEXT
    );

    CREATE TABLE IF NOT EXISTS nodes (
      id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (id, project_id)
    );

    CREATE TABLE IF NOT EXISTS edges (
      id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      source TEXT NOT NULL,
      target TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (id, project_id)
    );

    CREATE TABLE IF NOT EXISTS graph_metadata (
      project_id TEXT PRIMARY KEY,
      data TEXT NOT NULL
    );

    -- Session Memory: tracks what you were working on when you switched tools
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      task_description TEXT,
      files_in_progress TEXT,
      current_approach TEXT,
      blockers TEXT,
      ai_tool_used TEXT,
      started_at INTEGER NOT NULL,
      ended_at INTEGER,
      is_active INTEGER DEFAULT 1
    );

    -- Architecture Decisions: patterns that ALL future AIs must respect
    CREATE TABLE IF NOT EXISTS decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT,
      created_at INTEGER NOT NULL,
      is_active INTEGER DEFAULT 1
    );
  `);

  // Safe migration: add columns if they don't exist
  try { db.exec('ALTER TABLE projects ADD COLUMN tech_stack TEXT'); } catch (e) { /* already exists */ }
}

function saveGraph(projectPath, projectName, nodes, edges, sourceType = 'local', metadata = null) {
  const db = getDb();
  const projectId = Buffer.from(projectPath).toString('base64');
  const now = Date.now();

  // Detect tech stack
  const languageCounts = {};
  for (const node of nodes) {
    languageCounts[node.language] = (languageCounts[node.language] || 0) + 1;
  }
  const techStack = JSON.stringify(languageCounts);

  db.prepare(`
    INSERT OR REPLACE INTO projects (id, path, name, last_scanned, source_type, tech_stack)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(projectId, projectPath, projectName, now, sourceType, techStack);

  db.prepare('DELETE FROM nodes WHERE project_id = ?').run(projectId);
  db.prepare('DELETE FROM edges WHERE project_id = ?').run(projectId);

  const insertNode = db.prepare(
    'INSERT INTO nodes (id, project_id, data) VALUES (?, ?, ?)'
  );
  const insertNodes = db.transaction((nodes) => {
    for (const node of nodes) {
      insertNode.run(node.id, projectId, JSON.stringify(node));
    }
  });
  insertNodes(nodes);

  const insertEdge = db.prepare(
    'INSERT INTO edges (id, project_id, source, target, data) VALUES (?, ?, ?, ?, ?)'
  );
  const insertEdges = db.transaction((edges) => {
    for (const edge of edges) {
      insertEdge.run(edge.id, projectId, edge.source, edge.target, JSON.stringify(edge));
    }
  });
  insertEdges(edges);

  // Save graph metadata
  if (metadata) {
    db.prepare(`
      INSERT OR REPLACE INTO graph_metadata (project_id, data) VALUES (?, ?)
    `).run(projectId, JSON.stringify(metadata));
  }

  return projectId;
}

function loadGraph(projectId) {
  const db = getDb();

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) return null;

  const nodes = db.prepare('SELECT data FROM nodes WHERE project_id = ?')
    .all(projectId).map(r => JSON.parse(r.data));

  const edges = db.prepare('SELECT data FROM edges WHERE project_id = ?')
    .all(projectId).map(r => JSON.parse(r.data));

  const metaRow = db.prepare('SELECT data FROM graph_metadata WHERE project_id = ?').get(projectId);
  const metadata = metaRow ? JSON.parse(metaRow.data) : null;

  return { project, nodes, edges, metadata };
}

function getEdgesForProject(projectId) {
  const db = getDb();
  return db.prepare('SELECT data FROM edges WHERE project_id = ?')
    .all(projectId).map(r => JSON.parse(r.data));
}

function updateNode(projectId, nodeData) {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO nodes (id, project_id, data) VALUES (?, ?, ?)'
  ).run(nodeData.id, projectId, JSON.stringify(nodeData));
}

function removeNode(projectId, nodeId) {
  const db = getDb();
  db.prepare('DELETE FROM nodes WHERE id = ? AND project_id = ?').run(nodeId, projectId);
  db.prepare('DELETE FROM edges WHERE (source = ? OR target = ?) AND project_id = ?')
    .run(nodeId, nodeId, projectId);
}

function updateProjectInfo(projectId, { status, goal }) {
  const db = getDb();
  db.prepare(`
    UPDATE projects SET status = ?, goal = ? WHERE id = ?
  `).run(status, goal, projectId);
}

// --- Session Memory ---

function createSession(projectId, data) {
  const db = getDb();
  // End any active sessions first
  db.prepare('UPDATE sessions SET is_active = 0, ended_at = ? WHERE project_id = ? AND is_active = 1')
    .run(Date.now(), projectId);

  const result = db.prepare(`
    INSERT INTO sessions (project_id, task_description, files_in_progress, current_approach, blockers, ai_tool_used, started_at, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    projectId,
    data.taskDescription || '',
    JSON.stringify(data.filesInProgress || []),
    data.currentApproach || '',
    data.blockers || '',
    data.aiToolUsed || '',
    Date.now()
  );

  return result.lastInsertRowid;
}

function updateSession(sessionId, data) {
  const db = getDb();
  const sets = [];
  const values = [];

  if (data.taskDescription !== undefined) { sets.push('task_description = ?'); values.push(data.taskDescription); }
  if (data.filesInProgress !== undefined) { sets.push('files_in_progress = ?'); values.push(JSON.stringify(data.filesInProgress)); }
  if (data.currentApproach !== undefined) { sets.push('current_approach = ?'); values.push(data.currentApproach); }
  if (data.blockers !== undefined) { sets.push('blockers = ?'); values.push(data.blockers); }
  if (data.aiToolUsed !== undefined) { sets.push('ai_tool_used = ?'); values.push(data.aiToolUsed); }

  if (sets.length === 0) return;
  values.push(sessionId);
  db.prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE id = ?`).run(...values);
}

function endSession(sessionId) {
  const db = getDb();
  db.prepare('UPDATE sessions SET is_active = 0, ended_at = ? WHERE id = ?').run(Date.now(), sessionId);
}

function getActiveSessions(projectId) {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM sessions WHERE project_id = ? AND is_active = 1 ORDER BY started_at DESC').all(projectId);
  return rows.map(r => ({
    ...r,
    filesInProgress: JSON.parse(r.files_in_progress || '[]'),
  }));
}

function getSessionHistory(projectId, limit = 20) {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM sessions WHERE project_id = ? ORDER BY started_at DESC LIMIT ?').all(projectId, limit);
  return rows.map(r => ({
    ...r,
    filesInProgress: JSON.parse(r.files_in_progress || '[]'),
  }));
}

// --- Architecture Decisions ---

function addDecision(projectId, data) {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO decisions (project_id, title, description, category, created_at, is_active)
    VALUES (?, ?, ?, ?, ?, 1)
  `).run(projectId, data.title, data.description, data.category || 'general', Date.now());
  return result.lastInsertRowid;
}

function getDecisions(projectId) {
  const db = getDb();
  return db.prepare('SELECT * FROM decisions WHERE project_id = ? AND is_active = 1 ORDER BY created_at DESC').all(projectId);
}

function removeDecision(decisionId) {
  const db = getDb();
  db.prepare('UPDATE decisions SET is_active = 0 WHERE id = ?').run(decisionId);
}

module.exports = {
  getDb,
  saveGraph, loadGraph, getEdgesForProject, updateNode, removeNode, updateProjectInfo,
  createSession, updateSession, endSession, getActiveSessions, getSessionHistory,
  addDecision, getDecisions, removeDecision,
};
