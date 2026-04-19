/**
 * Perspective Registry — Maps perspective IDs to analyzer modules.
 * Each perspective is a first-class analytical lens on the codebase.
 */

const perspectives = {
  dependency: {
    id: 'dependency',
    name: 'Dependency Graph',
    icon: 'GitBranch',
    description: 'File-level imports, exports, dead code, and module coupling',
    phase: 0,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  architecture: {
    id: 'architecture',
    name: 'Architecture Layers',
    icon: 'Layers',
    description: 'Presentation, Business Logic, Data Access, and Infrastructure layers',
    phase: 1,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  dataflow: {
    id: 'dataflow',
    name: 'Data Flow',
    icon: 'Workflow',
    description: 'How data moves from entry points through transformations to storage',
    phase: 3,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  portal: {
    id: 'portal',
    name: 'Portal & Role Impact',
    icon: 'Users',
    description: 'Multi-portal boundaries, shared services, and cross-portal impact paths',
    phase: 2,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  apiContract: {
    id: 'apiContract',
    name: 'API Contract Map',
    icon: 'FileJson',
    description: 'Every API endpoint with request/response shapes and frontend callers',
    phase: 3,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  stateManagement: {
    id: 'stateManagement',
    name: 'State Management',
    icon: 'Database',
    description: 'Global stores, which components read/write each slice, coupling hotspots',
    phase: 6,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  security: {
    id: 'security',
    name: 'Security Boundary',
    icon: 'Shield',
    description: 'Auth middleware coverage, unprotected routes, attack surface analysis',
    phase: 5,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  risk: {
    id: 'risk',
    name: 'Risk & Quality',
    icon: 'AlertTriangle',
    description: 'Risk heatmap based on centrality, complexity, and test coverage',
    phase: 5,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  communication: {
    id: 'communication',
    name: 'Communication Map',
    icon: 'Radio',
    description: 'WebSocket events, HTTP calls, message queues, and event emitters',
    phase: 6,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
  temporal: {
    id: 'temporal',
    name: 'Temporal Evolution',
    icon: 'Clock',
    description: 'Change frequency hotspots, growth trends, and staleness detection',
    phase: 7,
    available: true,
    analyze: null,
    buildChatContext: null,
  },
};

// Load analyzer modules
try { const m = require('./dependency'); perspectives.dependency.analyze = m.analyze; perspectives.dependency.buildChatContext = m.buildChatContext; } catch(e) { console.warn('dependency perspective not loaded:', e.message); }
try { const m = require('./architecture'); perspectives.architecture.analyze = m.analyze; perspectives.architecture.buildChatContext = m.buildChatContext; } catch(e) { console.warn('architecture perspective not loaded:', e.message); }
try { const m = require('./dataflow'); perspectives.dataflow.analyze = m.analyze; perspectives.dataflow.buildChatContext = m.buildChatContext; } catch(e) { console.warn('dataflow perspective not loaded:', e.message); }
try { const m = require('./portal'); perspectives.portal.analyze = m.analyze; perspectives.portal.buildChatContext = m.buildChatContext; } catch(e) { console.warn('portal perspective not loaded:', e.message); }
try { const m = require('./apiContract'); perspectives.apiContract.analyze = m.analyze; perspectives.apiContract.buildChatContext = m.buildChatContext; } catch(e) { console.warn('apiContract perspective not loaded:', e.message); }
try { const m = require('./stateManagement'); perspectives.stateManagement.analyze = m.analyze; perspectives.stateManagement.buildChatContext = m.buildChatContext; } catch(e) { console.warn('stateManagement perspective not loaded:', e.message); }
try { const m = require('./security'); perspectives.security.analyze = m.analyze; perspectives.security.buildChatContext = m.buildChatContext; } catch(e) { console.warn('security perspective not loaded:', e.message); }
try { const m = require('./risk'); perspectives.risk.analyze = m.analyze; perspectives.risk.buildChatContext = m.buildChatContext; } catch(e) { console.warn('risk perspective not loaded:', e.message); }
try { const m = require('./communication'); perspectives.communication.analyze = m.analyze; perspectives.communication.buildChatContext = m.buildChatContext; } catch(e) { console.warn('communication perspective not loaded:', e.message); }
try { const m = require('./temporal'); perspectives.temporal.analyze = m.analyze; perspectives.temporal.buildChatContext = m.buildChatContext; } catch(e) { console.warn('temporal perspective not loaded:', e.message); }

function getPerspective(id) { return perspectives[id] || null; }
function getAllPerspectives() { return Object.values(perspectives); }
function getAvailablePerspectives() { return Object.values(perspectives).filter(p => p.analyze !== null); }

module.exports = { getPerspective, getAllPerspectives, getAvailablePerspectives, perspectives };
