const express = require('express');
const router = express.Router();
const { gatewayChat } = require('../llm/gateway');
const { loadGraph } = require('../graph/store');

let getCurrentProjectId = null;
function setGetProjectId(fn) { getCurrentProjectId = fn; }

function buildCodebaseContext(nodes, edges) {
  const nodeLines = nodes.map(n =>
    `- ${n.relativePath} [${n.language}] - ${n.functionCount} functions, ${n.exportCount} exports`
  );

  const edgeLines = edges.slice(0, 200).map(e =>
    `- ${e.source} imports from ${e.target}`
  );

  const orphans = nodes.filter(n => n.isOrphan).map(n => n.relativePath);

  let codeContext = '';
  if (nodes.length <= 20) {
    codeContext = `\nFILE CONTENTS:\n` + nodes.map(n => `--- ${n.relativePath} ---\n${n.codeContent ? n.codeContent.substring(0, 3000) : 'No content available'}`).join('\n\n');
  } else {
     codeContext = `\nFILE EXPORTS/FUNCTIONS:\n` + nodes.map(n => {
       const fns = (n.functions || []).map(f => f.name).join(', ');
       const exps = (n.exports || []).map(e => e.name).join(', ');
       return `--- ${n.relativePath} ---\nFunctions: ${fns || 'none'}\nExports: ${exps || 'none'}`;
     }).join('\n');
  }

  return `
CODEBASE STRUCTURE:
Files (${nodes.length} total):
${nodeLines.join('\n')}

Import relationships (${edges.length} total, showing first 200):
${edgeLines.join('\n')}

Orphan/disconnected files (${orphans.length}):
${orphans.join(', ') || 'none'}
${codeContext}
`.trim();
}

router.post('/', async (req, res) => {
  const projectId = getCurrentProjectId ? getCurrentProjectId() : null;
  if (!projectId) return res.status(400).json({ error: 'No project loaded' });

  const { message, history = [], preferredProvider } = req.body;
  if (!message) return res.status(400).json({ error: 'message is required' });

  const graphData = loadGraph(projectId);
  if (!graphData) return res.status(404).json({ error: 'Graph not found' });

  const codebaseContext = buildCodebaseContext(graphData.nodes, graphData.edges);

  const systemPrompt = `You are CodeBrain, an AI assistant that helps developers understand their codebase.
You have access to the full structure of the project including all files, their relationships, imports, exports, and functions.
Answer questions about the codebase based on the structure provided.
Be specific, refer to actual file names and relationships.
If asked about impact of changes, reason through the import graph.
If asked about a file that doesn't exist in the codebase, say so.

${codebaseContext}`;

  const messages = [
    ...history.slice(-10).map(msg => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    })),
    { role: 'user', content: message },
  ];

  try {
    const result = await gatewayChat(systemPrompt, messages, preferredProvider);
    res.json({
      response: result.response,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      responseTimeMs: result.responseTimeMs,
    });
  } catch (e) {
    console.error('Chat error:', e);
    res.status(500).json({ error: e.message });
  }
});

module.exports = { router, setGetProjectId };
