/**
 * Communication & Event Map Perspective
 * Detects WebSocket, EventEmitter, HTTP client, and message queue patterns.
 */

const COMM_PATTERNS = {
  websocket: { patterns: [/WebSocket/i, /\bws\b/, /socket\.io/i, /\.on\s*\(\s*['"]connection['"]/i, /wss\./i], protocol: 'WebSocket' },
  http: { patterns: [/fetch\s*\(/i, /axios/i, /\.get\s*\(\s*['"]http/i, /node-fetch/i, /got\s*\(/i, /request\s*\(/i], protocol: 'HTTP' },
  eventEmitter: { patterns: [/EventEmitter/i, /\.emit\s*\(/i, /\.on\s*\(/i, /\.once\s*\(/i, /\.addEventListener/i], protocol: 'Event' },
  messageQueue: { patterns: [/amqplib/i, /bull/i, /rabbitmq/i, /kafka/i, /\.publish\s*\(/i, /\.subscribe\s*\(/i], protocol: 'Queue' },
  redis: { patterns: [/redis/i, /ioredis/i, /\.pub\./i, /\.sub\./i], protocol: 'Redis' },
  grpc: { patterns: [/grpc/i, /protobuf/i, /\.proto$/i], protocol: 'gRPC' },
};

function detectCommunication(node) {
  const code = (node.codeContent || '').substring(0, 4000);
  const detected = [];

  for (const [type, config] of Object.entries(COMM_PATTERNS)) {
    for (const pattern of config.patterns) {
      if (pattern.test(code)) {
        detected.push({ type, protocol: config.protocol });
        break;
      }
    }
  }
  return detected;
}

// Extract event names from code
function extractEvents(code) {
  const events = [];
  const patterns = [
    /\.on\s*\(\s*['"]([^'"]+)['"]/gi,
    /\.emit\s*\(\s*['"]([^'"]+)['"]/gi,
    /addEventListener\s*\(\s*['"]([^'"]+)['"]/gi,
  ];
  for (const pattern of patterns) {
    const regex = new RegExp(pattern.source, pattern.flags);
    let match;
    while ((match = regex.exec(code)) !== null) {
      events.push(match[1]);
    }
  }
  return [...new Set(events)];
}

function analyze(nodes, edges, metadata, projectPath) {
  const communicators = [];
  const allEvents = {};

  const enrichedNodes = nodes.map(n => {
    const comms = detectCommunication(n);
    const events = extractEvents((n.codeContent || '').substring(0, 4000));

    if (comms.length > 0) {
      communicators.push({ file: n.relativePath, protocols: comms.map(c => c.protocol), events });
    }
    if (events.length > 0) {
      events.forEach(e => {
        if (!allEvents[e]) allEvents[e] = [];
        allEvents[e].push(n.relativePath);
      });
    }

    return {
      ...n,
      communicationProtocols: comms.map(c => c.protocol),
      communicationType: comms.length > 0 ? comms[0].type : 'none',
      isCommunicator: comms.length > 0,
      eventNames: events,
      perspectiveType: 'communication',
    };
  });

  // Protocol summary
  const protocolCounts = {};
  communicators.forEach(c => {
    c.protocols.forEach(p => { protocolCounts[p] = (protocolCounts[p] || 0) + 1; });
  });

  return {
    perspectiveId: 'communication',
    nodes: enrichedNodes,
    edges: edges.map(e => ({ ...e, perspectiveType: 'communication' })),
    metadata: {
      communicatorCount: communicators.length,
      protocolCounts,
      eventMap: Object.entries(allEvents).slice(0, 30).map(([event, files]) => ({ event, files })),
      communicators: communicators.slice(0, 30),
    },
    chatContext: buildChatContext({ communicators, protocolCounts, allEvents }),
  };
}

function buildChatContext(data) {
  const { communicators, protocolCounts, allEvents } = data;
  return `COMMUNICATION & EVENT MAP PERSPECTIVE CONTEXT:
You are analyzing how different parts of this application communicate beyond direct imports.

PROTOCOLS DETECTED:
${Object.entries(protocolCounts).map(([p, c]) => `- ${p}: ${c} files`).join('\n') || 'No inter-process communication detected.'}

COMMUNICATING FILES:
${communicators.slice(0, 15).map(c => `- ${c.file} [${c.protocols.join(', ')}]${c.events.length > 0 ? ' — events: ' + c.events.slice(0, 3).join(', ') : ''}`).join('\n')}

EVENT MAP (${Object.keys(allEvents).length} unique events):
${Object.entries(allEvents).slice(0, 10).map(([event, files]) => `- "${event}" — used in: ${files.map(f => f.split('/').pop()).join(', ')}`).join('\n')}

The user wants to understand communication topology, event flow, and protocol usage across the application.`;
}

module.exports = { analyze, buildChatContext };
