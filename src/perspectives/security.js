/**
 * Security Boundary Perspective
 * Detects protected vs unprotected routes via AST.
 */
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const AUTH_MIDDLEWARES = ['auth', 'requireAuth', 'verifyToken', 'isAuth', 'session', 'protect', 'guard'];
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function isMiddlewareAuth(node) {
  if (!node) return false;
  if (node.type === 'Identifier' && AUTH_MIDDLEWARES.some(m => node.name.toLowerCase().includes(m))) return true;
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
    return AUTH_MIDDLEWARES.some(m => node.callee.name.toLowerCase().includes(m));
  }
  // Array of middlewares -> router.get(path, [auth, validate], handler)
  if (node.type === 'ArrayExpression') {
     return node.elements.some(el => isMiddlewareAuth(el));
  }
  return false;
}

function extractRoutes(nodeData) {
  const code = nodeData.codeContent || '';
  if (!code) return [];
  
  const routes = [];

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
          let isProtected = false;

          // Standard middleware check (Arguments from index 1 to length-2 are usually middlewares)
          const args = path.node.arguments;
          for (let i = 1; i < args.length; i++) {
             if (isMiddlewareAuth(args[i])) isProtected = true;
          }

          // Case 1: app.get('/path' ...)
          if (callee.object.type === 'Identifier' && ['app', 'router'].includes(callee.object.name)) {
            const arg = args[0];
            if (arg && arg.type === 'StringLiteral') routePath = arg.value;
          }
          
          // Case 2: Chained routes router.route('/path').get(...)
          if (callee.object.type === 'CallExpression') {
             // We also need to check the .route() block to see if middlewares were chained there? 
             // Express usually chains them like .post(auth, handler)
             
             let current = callee.object;
             let foundRoute = false;
             while (current && current.type === 'CallExpression') {
               if (current.callee.property && current.callee.property.name === 'route') {
                 const arg = current.arguments[0];
                 if (arg && arg.type === 'StringLiteral') routePath = arg.value;
                 foundRoute = true;
                 break;
               }
               current = current.callee.object;
             }
          }

          if (routePath) {
            routes.push({ method: property.name.toUpperCase(), path: routePath, isProtected, file: nodeData.relativePath });
          }
        }
      }
    });

  } catch (err) {
    console.error('AST parsing failed in security view for', nodeData.relativePath);
  }

  return routes;
}

function analyze(nodes, edges, metadata, projectPath) {
  const allRoutes = [];

  nodes.forEach(n => {
    allRoutes.push(...extractRoutes(n));
  });

  const protectedRoutes = allRoutes.filter(r => r.isProtected);
  const unprotectedRoutes = allRoutes.filter(r => !r.isProtected);

  const coveragePercent = allRoutes.length > 0 
    ? Math.round((protectedRoutes.length / allRoutes.length) * 100) 
    : 100;

  const nodeSecurityMap = {};
  allRoutes.forEach(r => {
    if (!nodeSecurityMap[r.file]) {
      nodeSecurityMap[r.file] = { protected: 0, unprotected: 0 };
    }
    if (r.isProtected) nodeSecurityMap[r.file].protected++;
    else nodeSecurityMap[r.file].unprotected++;
  });

  const enrichedNodes = nodes.map(n => {
    const stats = nodeSecurityMap[n.relativePath];
    let securityLevel = 'unknown'; // default
    
    if (stats) {
      if (stats.unprotected > 0) securityLevel = 'exposed';
      else if (stats.protected > 0) securityLevel = 'protected';
    }

    return {
      ...n,
      securityLevel,
      routeStats: stats || { protected: 0, unprotected: 0 },
      perspectiveType: 'security',
    };
  });

  return {
    perspectiveId: 'security',
    nodes: enrichedNodes,
    edges: edges.map(e => ({ ...e, perspectiveType: 'security' })),
    metadata: {
      totalRoutes: allRoutes.length,
      protectedRoutes: protectedRoutes.length,
      unprotectedRoutes: unprotectedRoutes.length,
      coveragePercent,
      unprotectedList: unprotectedRoutes.slice(0, 50),
    },
    chatContext: buildChatContext(allRoutes, coveragePercent, unprotectedRoutes),
  };
}

function buildChatContext(allRoutes, coveragePercent, unprotected) {
  return `SECURITY BOUNDARY PERSPECTIVE CONTEXT:
You are analyzing the security posture of this application.

ROUTE SECURITY COVERAGE: ${coveragePercent}% (${allRoutes.length - unprotected.length}/${allRoutes.length} routes protected)

UNPROTECTED ROUTES (${unprotected.length}):
${unprotected.slice(0, 30).map(r => `- ${r.method} ${r.path} [${r.file}]`).join('\n')}

The user wants to identify missing authorization middleware, exposed endpoints, and security boundaries.`;
}

module.exports = { analyze, buildChatContext };
