const OpenAI = require('openai');
const { DEEPSEEK_API_KEY, DEEPSEEK_MODEL } = require('../config');

let client = null;

function getClient() {
  if (!client) {
    if (!DEEPSEEK_API_KEY) throw new Error('DEEPSEEK_API_KEY not set in .env');
    client = new OpenAI({
      apiKey: DEEPSEEK_API_KEY,
      baseURL: 'https://api.deepseek.com/v1',
    });
  }
  return client;
}

function buildCodebaseContext(nodes, edges) {
  const nodeLines = nodes.map(n =>
    `- ${n.relativePath} [${n.language}] - ${n.functionCount} functions, ${n.exportCount} exports`
  );

  const edgeLines = edges.slice(0, 200).map(e =>
    `- ${e.source} imports from ${e.target}`
  );

  const orphans = nodes.filter(n => n.isOrphan).map(n => n.relativePath);

  // If there are fewer than 20 files, we can include the actual file contents (up to 3000 chars per file).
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

async function chatWithCodebase(userMessage, nodes, edges, history = []) {
  const deepseek = getClient();
  const codebaseContext = buildCodebaseContext(nodes, edges);

  const systemPrompt = `You are CodeBrain, an AI assistant that helps developers understand their codebase.
You have access to the full structure of the project including all files, their relationships, imports, exports, and functions.
Answer questions about the codebase based on the structure provided.
Be specific, refer to actual file names and relationships.
If asked about impact of changes, reason through the import graph.
If asked about a file that doesn't exist in the codebase, say so.

${codebaseContext}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map(msg => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    })),
    { role: 'user', content: userMessage },
  ];

  const response = await deepseek.chat.completions.create({
    model: DEEPSEEK_MODEL,
    messages,
  });

  return response.choices[0].message.content;
}

module.exports = { chatWithCodebase };
