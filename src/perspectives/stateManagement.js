/**
 * State Management Perspective
 * Detects Zustand, Redux, Context stores and maps reader/writer components.
 */

const STORE_PATTERNS = {
  zustand: { detect: [/create\s*\(/i, /from\s+['"]zustand['"]/i], type: 'zustand' },
  redux: { detect: [/createSlice/i, /createStore/i, /configureStore/i, /from\s+['"]@reduxjs/i, /from\s+['"]redux['"]/i], type: 'redux' },
  context: { detect: [/createContext/i, /useContext/i, /\.Provider/i], type: 'context' },
  mobx: { detect: [/makeObservable/i, /makeAutoObservable/i, /from\s+['"]mobx['"]/i], type: 'mobx' },
  vuex: { detect: [/createStore/i, /from\s+['"]vuex['"]/i], type: 'vuex' },
  pinia: { detect: [/defineStore/i, /from\s+['"]pinia['"]/i], type: 'pinia' },
};

function detectStoreType(node) {
  const code = (node.codeContent || '').substring(0, 3000);
  for (const [name, config] of Object.entries(STORE_PATTERNS)) {
    for (const pattern of config.detect) {
      if (pattern.test(code)) return config.type;
    }
  }
  return null;
}

function analyze(nodes, edges, metadata, projectPath) {
  // Find store files
  const storeFiles = [];
  const storeImportMap = {};

  nodes.forEach(n => {
    const storeType = detectStoreType(n);
    if (storeType) {
      storeFiles.push({ ...n, storeType });
      storeImportMap[n.id] = storeType;
    }
  });

  // Find which components import store files
  const readers = new Set();
  const writers = new Set();
  const storeIds = new Set(storeFiles.map(s => s.id));

  edges.forEach(e => {
    if (storeIds.has(e.target)) {
      readers.add(e.source);
    }
  });

  // Check if readers also write (call setters)
  nodes.forEach(n => {
    if (readers.has(n.id)) {
      const code = (n.codeContent || '').substring(0, 3000);
      if (/set[A-Z]|dispatch|commit|\.setState/i.test(code)) {
        writers.add(n.id);
      }
    }
  });

  const couplingHotspots = [...readers].filter(id => writers.has(id));

  const enrichedNodes = nodes.map(n => {
    const isStore = storeIds.has(n.id);
    const isReader = readers.has(n.id);
    const isWriter = writers.has(n.id);
    return {
      ...n,
      stateRole: isStore ? 'store' : (isReader && isWriter) ? 'readwrite' : isReader ? 'reader' : isWriter ? 'writer' : 'none',
      storeType: storeImportMap[n.id] || null,
      isCouplingHotspot: couplingHotspots.includes(n.id),
      perspectiveType: 'stateManagement',
    };
  });

  return {
    perspectiveId: 'stateManagement',
    nodes: enrichedNodes,
    edges: edges.map(e => ({ ...e, perspectiveType: 'stateManagement', isStoreEdge: storeIds.has(e.target) })),
    metadata: {
      storeFiles: storeFiles.map(s => ({ id: s.id, path: s.relativePath, storeType: s.storeType })),
      readerCount: readers.size,
      writerCount: writers.size,
      couplingHotspots: couplingHotspots.length,
    },
    chatContext: buildChatContext({ storeFiles, readers, writers, couplingHotspots, nodes }),
  };
}

function buildChatContext(data) {
  const { storeFiles, readers, writers, couplingHotspots, nodes } = data;
  return `STATE MANAGEMENT PERSPECTIVE CONTEXT:
You are analyzing the state management architecture.

DETECTED STORES (${storeFiles.length}):
${storeFiles.map(s => `- ${s.relativePath} [${s.storeType}]`).join('\n') || 'None detected'}

READERS (components reading from stores): ${readers.size}
WRITERS (components writing to stores): ${writers.size}
COUPLING HOTSPOTS (both read AND write — potential for bugs): ${couplingHotspots.length}

The user wants to understand state flow, find unnecessary re-renders, and identify tightly coupled state consumers.`;
}

module.exports = { analyze, buildChatContext };
