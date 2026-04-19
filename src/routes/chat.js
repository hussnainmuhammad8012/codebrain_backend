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
  // Limit to Top 5 most important/central nodes for visual context to stay under free-tier TPM limits
  const topNodes = [...nodes].sort((a, b) => (b.centrality || 0) - (a.centrality || 0)).slice(0, 5);

  if (nodes.length <= 15) {
    codeContext = `\nFILE CONTENTS:\n` + nodes.map(n => `--- ${n.relativePath} ---\n${n.codeContent ? n.codeContent.substring(0, 1200) : 'No content available'}`).join('\n\n');
  } else {
    codeContext = `\nTOP 5 SOURCE SNIPPETS:\n` + topNodes.map(n => `--- ${n.relativePath} ---\n${n.codeContent ? n.codeContent.substring(0, 1200) : 'No content available'}`).join('\n\n');
    
    codeContext += `\n\nOTHER FILE EXPORTS:\n` + nodes.filter(n => !topNodes.some(t => t.id === n.id)).map(n => {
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

  const { message, history = [], preferredProvider, activeFileId, mode, canvasSubMode = 'full', perspectiveId, focusedProject } = req.body;
  if (!message) return res.status(400).json({ error: 'message is required' });

  let graphData = loadGraph(projectId);
  if (!graphData) return res.status(404).json({ error: 'Graph not found' });

  // Filter by focusedProject if provided
  if (focusedProject) {
    const prefix = focusedProject + '/';
    graphData.nodes = graphData.nodes.filter(n => n.relativePath.startsWith(prefix));
    graphData.edges = graphData.edges.filter(e => e.source.startsWith(prefix) && e.target.startsWith(prefix));
  }

  let systemPrompt = '';

  // If a perspective is active, use its specialized context
  if (perspectiveId && perspectiveId !== 'dependency') {
    try {
      const { getPerspective } = require('../perspectives/registry');
      const perspective = getPerspective(perspectiveId);
      if (perspective && perspective.analyze) {
        const result = perspective.analyze(graphData.nodes, graphData.edges, graphData.metadata || {}, graphData.project.path);
        if (result.chatContext) {
          systemPrompt = `You are CodeBrain, an expert AI code analyst. You are currently viewing the "${perspective.name}" perspective of a codebase.\n\n${result.chatContext}`;
        }
      }
    } catch (e) {
      console.warn('Perspective chat context failed:', e.message);
    }
  }

  if (!systemPrompt && mode === 'canvas') {
    // Generate specialized Canvas/Architecture metadata context
    const nodeIds = graphData.nodes.map(n => n.id);
    const m = graphData.metadata || {};
    
    // Formatting clusters / components
    const componentCount = m.componentCount || 1;
    const orphans = graphData.nodes.filter(n => n.isOrphan).map(n => n.relativePath);
    
    const domainSummary = Object.entries(m.domainCounts || {})
      .map(([dom, count]) => `- ${dom}: ${count} files`)
      .join('\n');
      
    const bridgeNodes = (m.bridges || []).map(b => `- ${b.id} (Score: ${b.bridgeScore})`).join('\n');
    const nucleusNodes = (m.nucleus || []).map(n => `- ${n.id} (Score: ${n.centrality})`).join('\n');

    let canvasContext = `
CANVAS ARCHITECTURE CONTEXT:
- Total Nodes (Files): ${graphData.nodes.length}
- Total Edges (Connections): ${graphData.edges.length}
- Sub-graphs (Connected Components): There are ${componentCount} separate groups of connected files on the canvas.
- Domains (Visual Clusters):
${domainSummary.substring(0, 1000)}

- Outliers / Disconnected Nodes (Orphans):
${orphans.length > 30 ? orphans.slice(0, 30).join(', ') + '...and more' : (orphans.join(', ') || 'None')}

- Nucleus Nodes (Core backbone of the canvas):
${nucleusNodes || 'None'}

- Bridge Nodes (Critical nodes connecting different domains/components):
${bridgeNodes || 'None'}
    `.trim();

    // Context shift: If focus is on Active Node in Canvas mode
    if (canvasSubMode === 'active' && activeFileId) {
      const activeNode = graphData.nodes.find(n => n.id === activeFileId);
      if (activeNode) {
        const outgoing = graphData.edges.filter(e => e.source === activeFileId).map(e => e.target.split('/').pop());
        const incoming = graphData.edges.filter(e => e.target === activeFileId).map(e => e.source.split('/').pop());
        
        canvasContext += `\n\nCURRENTLY ACTIVE NODE (USER FOCUS):
- Name: ${activeNode.label}
- Path: ${activeNode.relativePath}
- Domain: ${activeNode.domain}
- Topology Importance: Centrality:${activeNode.centrality}, BridgeScore:${activeNode.bridgeScore}
- Immediate Neighbors (On Canvas):
  * Imports (Outgoing): ${outgoing.join(', ') || 'None'}
  * Imported by (Incoming): ${incoming.join(', ') || 'None'}
`;
      }
    }

    systemPrompt = `You are CodeBrain, an AI assistant analyzing a visual Node-Edge graph representation of a project workspace on a canvas.
The user is looking at this canvas visualizing their code files as nodes and dependency links as edges.
${canvasSubMode === 'active' ? 'The user is currently focused on an active node on the canvas.' : 'The user is looking at the global map of the canvas.'}
Answer questions specifically about the structure, clusters, outliers, sub-graphs, and critical points of the canvas.
Talk entirely about the visual representation or structural architecture given the following context:

${canvasContext}`;
  } else {
    // Standard File Context Mode
    let codebaseContext = buildCodebaseContext(graphData.nodes, graphData.edges);

    const buildNodeRelationships = (nodeId) => {
      const node = graphData.nodes.find(n => n.id === nodeId);
      if (!node) return '';
      
      const outgoing = graphData.edges.filter(e => e.source === nodeId).map(e => e.target.split('/').pop());
      const incoming = graphData.edges.filter(e => e.target === nodeId).map(e => e.source.split('/').pop());
      
      return `\nRELATIONSHIPS & DEPENDENCIES FOR ${node.relativePath}:\n- Imports (Depends on): ${outgoing.length > 0 ? outgoing.join(', ') : 'None'}\n- Imported by (Used by): ${incoming.length > 0 ? incoming.join(', ') : 'None'}\n`;
    };

    if (activeFileId) {
      const activeNode = graphData.nodes.find(n => n.id === activeFileId);
      if (activeNode) {
        try {
          const fs = require('fs');
          const path = require('path');
          const fullPath = path.join(graphData.project.path, activeNode.relativePath);
          if (fs.existsSync(fullPath)) {
            // Truncate to 4000 chars for focus file
            const fileContent = fs.readFileSync(fullPath, 'utf8').substring(0, 4000);
            codebaseContext += `\n\nACTIVE FILE CONTENT (${activeNode.relativePath}):\n${fileContent}\n`;
            codebaseContext += buildNodeRelationships(activeNode.id);
          }
        } catch (err) {
          console.error('Failed to read active file for chat context:', err);
        }
      }
    } else {
      // If no file is actively selected, scan the user's message for mentions of file names
      const fs = require('fs');
      const path = require('path');
      let injectedCount = 0;
      
      for (const edgeNode of graphData.nodes) {
        const fileName = edgeNode.relativePath.split('/').pop();
        if (message.includes(fileName) || message.includes(edgeNode.relativePath)) {
          if (injectedCount >= 2) break; // Limit to 2 mentions to save tokens
          try {
            const fullPath = path.join(graphData.project.path, edgeNode.relativePath);
            if (fs.existsSync(fullPath)) {
              // Truncate to 2000 chars for mention files
              const fileContent = fs.readFileSync(fullPath, 'utf8').substring(0, 2000);
              codebaseContext += `\n\nMENTIONED FILE CONTENT (${edgeNode.relativePath}):\n${fileContent}\n`;
              codebaseContext += buildNodeRelationships(edgeNode.id);
              injectedCount++;
            }
          } catch (err) {
            console.error('Failed to read mentioned file for chat context:', err);
          }
        }
      }
    }

    systemPrompt = `You are CodeBrain, an AI assistant that helps developers understand their codebase.
You have access to the full structure of the project including all files, their relationships, imports, exports, and functions.
Answer questions about the codebase based on the structure provided.
Be specific, refer to actual file names and relationships.

IMPORTANT EXPLICIT INSTRUCTION:
If a user is asking about a specific file or active node, you MUST explicitly dedicate a section in your response detailing the "Relationships and Dependencies" of that file (which files it imports, and which files import it). Do not omit this!

If asked about impact of changes, reason through the import graph.
If asked about a file that doesn't exist in the codebase, say so.

${codebaseContext}`;
  }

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
