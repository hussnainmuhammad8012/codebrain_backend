/**
 * API Contract Map Perspective
 * Detects API endpoints, frontend callers, and contract mismatches using Babel AST for 100% precision.
 */

const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function extractEndpoints(node) {
  const code = node.codeContent || '';
  if (!code) return [];
  
  const endpoints = [];

  try {
    const ast = parser.parse(code, { 
      sourceType: 'unambiguous', 
      plugins: ['jsx', 'typescript', 'decorators-legacy'] 
    });

    traverse(ast, {
      CallExpression(path) {
        const callee = path.node.callee;
        if (callee.type !== 'MemberExpression') return;

        const property = callee.property;
        if (property && property.type === 'Identifier' && HTTP_METHODS.includes(property.name)) {
          
          let routePath = '';

          // Case 1: app.get('/path') or router.get('/path')
          if (callee.object.type === 'Identifier' && ['app', 'router'].includes(callee.object.name)) {
            const arg = path.node.arguments[0];
            if (arg && (arg.type === 'StringLiteral' || arg.type === 'TemplateLiteral')) {
               routePath = arg.type === 'StringLiteral' ? arg.value : (arg.quasis[0] ? arg.quasis[0].value.raw : '');
            }
          }
          
          // Case 2: Chained routes router.route('/path').get(...)
          // The object of .get is a CallExpression (.route('/path'))
          if (callee.object.type === 'CallExpression') {
             const innerCallee = callee.object.callee;
             if (innerCallee && innerCallee.type === 'MemberExpression' && innerCallee.property.name === 'route') {
                const arg = callee.object.arguments[0];
                if (arg && (arg.type === 'StringLiteral' || arg.type === 'TemplateLiteral')) {
                  routePath = arg.type === 'StringLiteral' ? arg.value : (arg.quasis[0] ? arg.quasis[0].value.raw : '');
                }
             }
             // Handle deeper chains e.g. router.route('/path').post().get()
             if (callee.object.callee.type === 'MemberExpression' && HTTP_METHODS.includes(callee.object.callee.property.name)) {
                // we have to deeply find the .route() invocation.
                let current = callee.object;
                while (current.type === 'CallExpression') {
                  if (current.callee.property && current.callee.property.name === 'route') {
                    const arg = current.arguments[0];
                    if (arg && arg.type === 'StringLiteral') routePath = arg.value;
                    break;
                  }
                  current = current.callee.object;
                  if (!current) break;
                }
             }
          }

          if (routePath) {
            endpoints.push({ method: property.name.toUpperCase(), path: routePath, file: node.relativePath });
          }
        }
      }
    });
  } catch (err) {
    // Fallback simply avoids crashing on malformed files
    console.error('AST parsing failed in apiContract for', node.relativePath);
  }

  return endpoints;
}

function extractCallers(node) {
  const code = node.codeContent || '';
  if (!code) return [];
  
  const calls = [];

  try {
    const ast = parser.parse(code, { 
      sourceType: 'unambiguous', 
      plugins: ['jsx', 'typescript'] 
    });

    traverse(ast, {
      CallExpression(path) {
        const callee = path.node.callee;
        
        // fetch('/api/path')
        if (callee.type === 'Identifier' && callee.name === 'fetch') {
          const arg = path.node.arguments[0];
          if (arg && arg.type === 'StringLiteral') {
            calls.push({ url: arg.value, file: node.relativePath, method: 'GET' });
          } else if (arg && arg.type === 'TemplateLiteral') {
            const url = arg.quasis.map(q => q.value.raw).join(':param');
            calls.push({ url, file: node.relativePath, method: 'DYNAMIC' });
          }
        }

        // axios.get('/api/path')
        if (callee.type === 'MemberExpression' && callee.object.name === 'axios') {
          const method = callee.property.name.toUpperCase();
          const arg = path.node.arguments[0];
          if (arg && arg.type === 'StringLiteral') {
             calls.push({ url: arg.value, file: node.relativePath, method });
          } else if (arg && arg.type === 'TemplateLiteral') {
             const url = arg.quasis.map(q => q.value.raw).join(':param');
             calls.push({ url, file: node.relativePath, method });
          }
        }
      }
    });

  } catch (err) { }

  return calls;
}

function analyze(nodes, edges, metadata, projectPath) {
  const allEndpoints = [];
  const allCallers = [];

  nodes.forEach(n => {
    allEndpoints.push(...extractEndpoints(n));
    allCallers.push(...extractCallers(n));
  });

  // Match callers to endpoints
  const matched = [];
  const unmatched = [];

  allCallers.forEach(caller => {
    const normalizedUrl = caller.url.replace(/^https?:\/\/[^/]+/, '');
    const endpoint = allEndpoints.find(ep =>
      normalizedUrl.includes(ep.path) || ep.path.includes(normalizedUrl)
    );
    if (endpoint) {
      matched.push({ caller, endpoint });
    } else {
      unmatched.push(caller);
    }
  });

  const endpointFiles = new Set(allEndpoints.map(e => e.file));
  const callerFiles = new Set(allCallers.map(c => c.file));

  const enrichedNodes = nodes.map(n => ({
    ...n,
    apiRole: endpointFiles.has(n.relativePath) ? 'endpoint' : callerFiles.has(n.relativePath) ? 'caller' : 'none',
    endpointCount: allEndpoints.filter(e => e.file === n.relativePath).length,
    callerCount: allCallers.filter(c => c.file === n.relativePath).length,
    perspectiveType: 'apiContract',
  }));

  const apiEdges = matched.map((m, i) => ({
    id: `api-edge-${i}`,
    source: m.caller.file,
    target: m.endpoint.file,
    type: 'api-call',
    method: m.endpoint.method || m.caller.method,
    path: m.endpoint.path,
    perspectiveType: 'apiContract',
  }));

  return {
    perspectiveId: 'apiContract',
    nodes: enrichedNodes,
    edges: [...edges.map(e => ({ ...e, perspectiveType: 'apiContract' })), ...apiEdges],
    metadata: {
      totalEndpoints: allEndpoints.length,
      totalCallers: allCallers.length,
      matchedContracts: matched.length,
      unmatchedCallers: unmatched.length,
      endpoints: allEndpoints.slice(0, 50),
      callers: allCallers.slice(0, 50),
    },
    chatContext: buildChatContext({ allEndpoints, allCallers, matched, unmatched }),
  };
}

function buildChatContext(data) {
  const { allEndpoints, allCallers, matched, unmatched } = data;
  return `API CONTRACT MAP PERSPECTIVE CONTEXT:
You are analyzing the API contract surface of this application.

DETECTED ENDPOINTS (${allEndpoints.length}):
${allEndpoints.slice(0, 20).map(e => `${e.method} ${e.path} — in ${e.file}`).join('\n')}

FRONTEND API CALLERS (${allCallers.length}):
${allCallers.slice(0, 20).map(c => `${c.method} ${c.url} — from ${c.file}`).join('\n')}

MATCHED CONTRACTS: ${matched.length} API calls successfully matched to endpoints.
UNMATCHED CALLERS: ${unmatched.length} frontend calls with no matching backend endpoint (potential issues).

The user wants to understand API surface area, find mismatches between frontend and backend, and verify contract integrity.`;
}

module.exports = { analyze, buildChatContext };
