/**
 * Portal & Role Impact Perspective
 * Detects multi-portal boundaries (Admin, User, Employee, etc.),
 * shared services, and cross-portal impact paths.
 */

const ROLE_PATTERNS = {
  admin: [/admin/i, /requireAdmin/i, /isAdmin/i, /role.*admin/i, /\/admin\//i, /dashboard/i],
  user: [/user/i, /requireAuth/i, /isAuthenticated/i, /\/user\//i, /customer/i, /client/i, /\/account\//i],
  employee: [/employee/i, /staff/i, /internal/i, /\/employee\//i, /\/staff\//i],
  partner: [/partner/i, /vendor/i, /supplier/i, /\/partner\//i],
  public: [/public/i, /guest/i, /noAuth/i, /\/public\//i, /landing/i, /home/i],
};

const PORTAL_COLORS = { admin: '#ef4444', user: '#3b82f6', employee: '#8b5cf6', partner: '#f59e0b', public: '#22c55e', shared: '#6b7280' };

function detectPortal(node) {
  const pathLower = (node.relativePath || '').toLowerCase();
  const fns = (node.functions || []).map(f => f.name.toLowerCase()).join(' ');
  const code = (node.codeContent || '').substring(0, 2000).toLowerCase();
  const combined = pathLower + ' ' + fns + ' ' + code;

  let scores = {};
  for (const [portal, patterns] of Object.entries(ROLE_PATTERNS)) {
    scores[portal] = 0;
    for (const pattern of patterns) {
      if (pattern.test(combined)) scores[portal] += 1;
    }
  }

  const max = Math.max(...Object.values(scores));
  if (max === 0) return 'shared';

  const matches = Object.entries(scores).filter(([, s]) => s === max);
  if (matches.length > 1) return 'shared';
  return matches[0][0];
}

function analyze(nodes, edges, metadata, projectPath) {
  const enrichedNodes = nodes.map(n => {
    const portal = detectPortal(n);
    return {
      ...n,
      portal,
      portalColor: PORTAL_COLORS[portal] || PORTAL_COLORS.shared,
      perspectiveType: 'portal',
    };
  });

  const nodePortalMap = {};
  enrichedNodes.forEach(n => { nodePortalMap[n.id] = n.portal; });

  // Detect shared services: imported by files from 2+ different portals
  const importedByPortals = {};
  edges.forEach(e => {
    const sourcePortal = nodePortalMap[e.source];
    const targetPortal = nodePortalMap[e.target];
    if (!importedByPortals[e.target]) importedByPortals[e.target] = new Set();
    importedByPortals[e.target].add(sourcePortal);
  });

  const sharedServices = [];
  Object.entries(importedByPortals).forEach(([nodeId, portals]) => {
    const nonShared = [...portals].filter(p => p !== 'shared');
    if (nonShared.length >= 2) {
      sharedServices.push({ nodeId, portals: [...portals] });
      const node = enrichedNodes.find(n => n.id === nodeId);
      if (node) {
        node.isSharedService = true;
        node.sharedBetween = [...portals];
      }
    }
  });

  // Cross-portal edges
  const enrichedEdges = edges.map(e => {
    const sourcePortal = nodePortalMap[e.source];
    const targetPortal = nodePortalMap[e.target];
    return {
      ...e,
      sourcePortal,
      targetPortal,
      isCrossPortal: sourcePortal !== targetPortal && sourcePortal !== 'shared' && targetPortal !== 'shared',
      perspectiveType: 'portal',
    };
  });

  const portalCounts = {};
  enrichedNodes.forEach(n => { portalCounts[n.portal] = (portalCounts[n.portal] || 0) + 1; });
  const crossPortalEdges = enrichedEdges.filter(e => e.isCrossPortal);

  return {
    perspectiveId: 'portal',
    nodes: enrichedNodes,
    edges: enrichedEdges,
    metadata: {
      portalCounts,
      sharedServices: sharedServices.slice(0, 20),
      crossPortalEdgeCount: crossPortalEdges.length,
      portalColors: PORTAL_COLORS,
    },
    chatContext: buildChatContext({ nodes: enrichedNodes, portalCounts, sharedServices, crossPortalEdges }),
  };
}

function buildChatContext(data) {
  const { portalCounts, sharedServices, crossPortalEdges } = data;
  return `PORTAL & ROLE IMPACT PERSPECTIVE CONTEXT:
You are analyzing the multi-portal architecture of this application.

DETECTED PORTALS:
${Object.entries(portalCounts).map(([p, c]) => `- ${p}: ${c} files`).join('\n')}

SHARED SERVICES (used by multiple portals — change these carefully):
${sharedServices.slice(0, 10).map(s => `- ${s.nodeId.split('/').pop()} — shared between: ${s.portals.join(', ')}`).join('\n') || 'None detected'}

CROSS-PORTAL DEPENDENCIES: ${crossPortalEdges.length} edges cross portal boundaries.

The user wants to understand cross-portal impact, role-based access boundaries, and which changes in one portal affect other portals.
When analyzing impact, trace through shared services to find cross-portal ripple effects.`;
}

module.exports = { analyze, buildChatContext };
