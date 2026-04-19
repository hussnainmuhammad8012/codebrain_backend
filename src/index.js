require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const { WebSocketServer } = require('ws');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { PORT, UPLOAD_DIR } = require('./config');

const projectRoute = require('./routes/project');
const graphRoute = require('./routes/graph');
const analysisRoute = require('./routes/analysis');
const chatRoute = require('./routes/chat');
const gatewayRoute = require('./routes/gateway');
const sessionRoute = require('./routes/session');
const decisionsRoute = require('./routes/decisions');
const perspectivesRoute = require('./routes/perspectives');
const reportRoute = require('./routes/report');

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.zip' || ext === '.tar' || ext === '.gz') {
      cb(null, true);
    } else {
      cb(new Error('Only zip, tar, or gz files are allowed'));
    }
  }
});

const app = express();
app.use(cors());
app.use(express.json());

// --- WebSocket Setup ---
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const clients = new Set();

wss.on('connection', (ws) => {
  clients.add(ws);
  console.log('WebSocket client connected. Total:', clients.size);

  ws.on('close', () => {
    clients.delete(ws);
    console.log('WebSocket client disconnected. Total:', clients.size);
  });
});

function broadcast(data) {
  const message = JSON.stringify(data);
  for (const client of clients) {
    if (client.readyState === 1) {
      client.send(message);
    }
  }
}

// --- Shared project state ---
let currentProjectId = null;

function getCurrentProjectId() {
  return currentProjectId;
}

// Wire up routes
projectRoute.setBroadcast(broadcast);
graphRoute.setGetProjectId(getCurrentProjectId);
analysisRoute.setGetProjectId(getCurrentProjectId);
chatRoute.setGetProjectId(getCurrentProjectId);
sessionRoute.setGetProjectId(getCurrentProjectId);
decisionsRoute.setGetProjectId(getCurrentProjectId);
perspectivesRoute.setGetProjectId(getCurrentProjectId);
// Report doesn't strictly need project ID injection if we pull from DB directly, but good practice
if (reportRoute.setGetProjectId) reportRoute.setGetProjectId(getCurrentProjectId);

// Override project load to capture projectId
const originalProjectRouter = projectRoute.router;
app.use('/api/project', (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (body && body.projectId && req.method === 'POST') {
      currentProjectId = body.projectId;
    }
    return originalJson(body);
  };
  next();
}, originalProjectRouter);

// Override multer to attach file to request
app.post('/api/project/upload', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}, projectRoute.router);

app.use('/api/graph', graphRoute.router);
app.use('/api/analysis', analysisRoute.router);
app.use('/api/chat', chatRoute.router);
app.use('/api/gateway', gatewayRoute.router);
app.use('/api/session', sessionRoute.router);
app.use('/api/decisions', decisionsRoute.router);
app.use('/api/perspectives', perspectivesRoute.router);
app.use('/api/report', reportRoute.router);

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok' }));

server.listen(PORT, () => {
  console.log(`\n🧠 CodeBrain backend running on http://localhost:${PORT}`);
  console.log(`⚡ WebSocket server on ws://localhost:${PORT}`);
  console.log(`🔌 AI Gateway active — auto-failover across free providers`);
  console.log(`🔬 10 Perspective Lenses loaded\n`);
});
