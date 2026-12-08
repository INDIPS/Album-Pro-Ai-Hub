import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.STUDIO_DATA_DIR
  ? path.resolve(process.env.STUDIO_DATA_DIR)
  : path.resolve(process.cwd(), '.studio-data');
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const PSD_JOBS_DIR = path.join(DATA_DIR, 'photoshop-jobs');

fs.mkdirSync(PROJECTS_DIR, { recursive: true });
fs.mkdirSync(PSD_JOBS_DIR, { recursive: true });

interface PhotoshopJob {
  jobId: string;
  projectId: string;
  fileName: string;
  targetType: 'spread' | 'photo';
  spreadId: string;
  elementId: string | null;
  status: 'queued' | 'opened-in-ps' | 'returned';
  createdAt: string;
  returnedAt?: string;
  filePath: string;
  returnedFilePath?: string;
}

const photoshopJobs = new Map<string, PhotoshopJob>();
const bridgeHeartbeats = new Map<string, number>(); // projectId -> timestamp

interface UploadSession {
  uploadId: string;
  fileName: string;
  totalBytes: number;
  totalChunks: number;
  receivedChunks: Set<number>;
  createdAt: string;
}

interface RoomClient {
  ws: WebSocket;
  clientId: string;
  roomId: string;
  name: string;
  color: string;
  spreadId: string;
  cursorX: number;
  cursorY: number;
  activeElementId: string | null;
  lastSeen: number;
}

const uploadSessions = new Map<string, UploadSession>();
const proofTokens = new Map<string, string>(); // token -> projectId
const rooms = new Map<string, Map<string, RoomClient>>();

function safeProjectId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default-project';
}

function projectFilePath(projectId: string): string {
  return path.join(PROJECTS_DIR, `${safeProjectId(projectId)}.json`);
}

function readStoredProject(projectId: string): Record<string, unknown> | null {
  const filePath = projectFilePath(projectId);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function writeStoredProject(projectId: string, payload: Record<string, unknown>): void {
  const filePath = projectFilePath(projectId);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf-8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Fallback for Windows antivirus/indexer transient locks on rename
    fs.copyFileSync(tmpPath, filePath);
    fs.rmSync(tmpPath, { force: true });
  }
}

function broadcastRoom(roomId: string, message: object, excludeClientId?: string): void {
  const room = rooms.get(roomId);
  if (!room) return;
  const serialized = JSON.stringify(message);
  for (const [id, client] of room.entries()) {
    if (excludeClientId && id === excludeClientId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function getPresenceList(roomId: string) {
  const room = rooms.get(roomId);
  if (!room) return [];
  return Array.from(room.values()).map((c) => ({
    clientId: c.clientId,
    name: c.name,
    color: c.color,
    spreadId: c.spreadId,
    cursorX: c.cursorX,
    cursorY: c.cursorY,
    activeElementId: c.activeElementId,
    lastSeen: c.lastSeen,
  }));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      platform: process.platform,
      nodeVersion: process.version,
      timestamp: new Date().toISOString(),
    });
  });

  // Project Load & Cloud/Server Sync
  app.get('/api/projects/:id', (req, res) => {
    const project = readStoredProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.json({ project });
  });

  app.put('/api/projects/:id', (req, res) => {
    const id = safeProjectId(req.params.id);
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid project payload' });
      return;
    }
    const updated = {
      ...req.body,
      id,
      updatedAt: new Date().toISOString(),
    };
    writeStoredProject(id, updated);
    res.json({ ok: true, updatedAt: updated.updatedAt });
  });

  // Version Control Snapshots
  app.post('/api/projects/:id/versions', (req, res) => {
    const id = safeProjectId(req.params.id);
    const existing = readStoredProject(id) ?? { id, versions: [] };
    const versions = Array.isArray(existing.versions) ? existing.versions : [];
    const incoming = req.body;
    if (!incoming || typeof incoming !== 'object' || !incoming.id) {
      res.status(400).json({ error: 'Invalid version snapshot' });
      return;
    }
    const nextVersions = [incoming, ...versions.filter((v: { id?: string }) => v.id !== incoming.id)].slice(0, 30);
    writeStoredProject(id, { ...existing, versions: nextVersions, updatedAt: new Date().toISOString() });
    broadcastRoom(id, { type: 'version:saved', version: incoming });
    res.json({ ok: true, count: nextVersions.length });
  });

  // Shareable Online Client Proofing Link & Comments
  app.post('/api/projects/:id/proof-link', (req, res) => {
    const id = safeProjectId(req.params.id);
    const token = crypto.randomBytes(8).toString('hex');
    proofTokens.set(token, id);
    res.json({ ok: true, token, projectId: id });
  });

  app.get('/api/proof/:token', (req, res) => {
    const projectId = proofTokens.get(req.params.token) ?? 'charlotte-oliver-2026';
    const project = readStoredProject(projectId);
    res.json({ ok: true, projectId, project });
  });

  app.post('/api/projects/:id/comments', (req, res) => {
    const id = safeProjectId(req.params.id);
    const existing = readStoredProject(id) ?? { id, proofComments: [] };
    const comments = Array.isArray(existing.proofComments) ? existing.proofComments : [];
    const comment = req.body;
    if (!comment || typeof comment !== 'object' || !comment.text) {
      res.status(400).json({ error: 'Invalid comment' });
      return;
    }
    const nextComments = [comment, ...comments].slice(0, 200);
    writeStoredProject(id, { ...existing, proofComments: nextComments });
    broadcastRoom(id, { type: 'comment:added', comment });
    res.json({ ok: true, comment });
  });

  // Chunked Resumable Upload Endpoints (Studio / Device Server Sync)
  app.post('/api/uploads/init', (req, res) => {
    const { fileName, totalBytes, totalChunks } = req.body ?? {};
    const uploadId = `upl-${crypto.randomBytes(6).toString('hex')}`;
    uploadSessions.set(uploadId, {
      uploadId,
      fileName: String(fileName || 'untitled.jpg').slice(0, 180),
      totalBytes: Number(totalBytes) || 0,
      totalChunks: Math.max(1, Math.min(2000, Number(totalChunks) || 1)),
      receivedChunks: new Set<number>(),
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true, uploadId });
  });

  app.post('/api/uploads/chunk', (req, res) => {
    const { uploadId, chunkIndex } = req.body ?? {};
    const session = uploadSessions.get(String(uploadId));
    if (!session) {
      res.status(404).json({ error: 'Upload session not found' });
      return;
    }
    const idx = Number(chunkIndex);
    if (Number.isInteger(idx) && idx >= 0 && idx < session.totalChunks) {
      session.receivedChunks.add(idx);
    }
    const complete = session.receivedChunks.size >= session.totalChunks;
    res.json({
      ok: true,
      uploadId: session.uploadId,
      received: session.receivedChunks.size,
      totalChunks: session.totalChunks,
      complete,
    });
  });

  app.get('/api/uploads/:uploadId/status', (req, res) => {
    const session = uploadSessions.get(req.params.uploadId);
    if (!session) {
      res.status(404).json({ error: 'Upload session not found' });
      return;
    }
    res.json({
      uploadId: session.uploadId,
      fileName: session.fileName,
      receivedChunks: Array.from(session.receivedChunks).sort((a, b) => a - b),
      totalChunks: session.totalChunks,
    });
  });

  // =========================================================================
  // Adobe Photoshop Direct Link Bridge API (Send Layered .PSD <-> Return Save)
  // =========================================================================
  app.post('/api/photoshop/send', (req, res) => {
    const { projectId, fileName, targetType, spreadId, elementId, psdBase64 } = req.body ?? {};
    if (!psdBase64 || typeof psdBase64 !== 'string') {
      res.status(400).json({ error: 'Missing layered PSD binary payload' });
      return;
    }
    const cleanProjectId = safeProjectId(String(projectId || 'charlotte-oliver-2026'));
    const jobId = `ps-${crypto.randomBytes(6).toString('hex')}`;
    const safeName = String(fileName || `${jobId}.psd`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);
    const filePath = path.join(PSD_JOBS_DIR, `${jobId}_${safeName}`);
    fs.writeFileSync(filePath, Buffer.from(psdBase64, 'base64'));

    const job: PhotoshopJob = {
      jobId,
      projectId: cleanProjectId,
      fileName: safeName,
      targetType: targetType === 'photo' ? 'photo' : 'spread',
      spreadId: String(spreadId || ''),
      elementId: elementId ? String(elementId) : null,
      status: 'queued',
      createdAt: new Date().toISOString(),
      filePath,
    };
    photoshopJobs.set(jobId, job);

    const lastBeat = bridgeHeartbeats.get(cleanProjectId) ?? 0;
    const bridgeOnline = Date.now() - lastBeat < 8000;

    broadcastRoom(cleanProjectId, {
      type: 'photoshop:queued',
      job: {
        jobId: job.jobId,
        fileName: job.fileName,
        targetType: job.targetType,
        spreadId: job.spreadId,
        elementId: job.elementId,
        status: job.status,
        createdAt: job.createdAt,
      },
    });

    res.json({ ok: true, jobId, fileName: safeName, bridgeOnline });
  });

  app.get('/api/photoshop/status/:projectId', (req, res) => {
    const cleanProjectId = safeProjectId(req.params.projectId);
    const lastBeat = bridgeHeartbeats.get(cleanProjectId) ?? 0;
    const bridgeOnline = Date.now() - lastBeat < 8000;
    const jobs = Array.from(photoshopJobs.values())
      .filter((j) => j.projectId === cleanProjectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 15)
      .map(({ filePath: _fp, returnedFilePath: _rfp, ...pub }) => pub);
    res.json({ ok: true, bridgeOnline, lastHeartbeat: lastBeat || null, jobs });
  });

  app.get('/api/photoshop/pending/:projectId', (req, res) => {
    const cleanProjectId = safeProjectId(req.params.projectId);
    bridgeHeartbeats.set(cleanProjectId, Date.now());
    const pending = Array.from(photoshopJobs.values()).filter(
      (j) => j.projectId === cleanProjectId && j.status === 'queued'
    );
    for (const job of pending) {
      job.status = 'opened-in-ps';
    }
    res.json({
      ok: true,
      jobs: pending.map(({ filePath: _fp, returnedFilePath: _rfp, ...pub }) => pub),
    });
  });

  app.get('/api/photoshop/download/:jobId', (req, res) => {
    const job = photoshopJobs.get(req.params.jobId);
    if (!job || !fs.existsSync(job.filePath)) {
      res.status(404).json({ error: 'Photoshop job file not found' });
      return;
    }
    res.setHeader('Content-Type', 'image/vnd.adobe.photoshop');
    res.setHeader('Content-Disposition', `attachment; filename="${job.fileName}"`);
    fs.createReadStream(job.filePath).pipe(res);
  });

  app.post('/api/photoshop/return', (req, res) => {
    const { projectId, jobId, fileName, targetType, spreadId, elementId, psdBase64 } = req.body ?? {};
    if (!psdBase64 || typeof psdBase64 !== 'string') {
      res.status(400).json({ error: 'Missing returned PSD payload' });
      return;
    }
    const cleanProjectId = safeProjectId(String(projectId || 'charlotte-oliver-2026'));
    const effectiveJobId = String(jobId || `ps-ret-${crypto.randomBytes(4).toString('hex')}`);
    const safeName = String(fileName || `${effectiveJobId}_edited.psd`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);
    const retPath = path.join(PSD_JOBS_DIR, `ret_${effectiveJobId}_${safeName}`);
    fs.writeFileSync(retPath, Buffer.from(psdBase64, 'base64'));

    const existing = photoshopJobs.get(effectiveJobId);
    if (existing) {
      existing.status = 'returned';
      existing.returnedAt = new Date().toISOString();
      existing.returnedFilePath = retPath;
    } else {
      photoshopJobs.set(effectiveJobId, {
        jobId: effectiveJobId,
        projectId: cleanProjectId,
        fileName: safeName,
        targetType: targetType === 'photo' ? 'photo' : 'spread',
        spreadId: String(spreadId || ''),
        elementId: elementId ? String(elementId) : null,
        status: 'returned',
        createdAt: new Date().toISOString(),
        returnedAt: new Date().toISOString(),
        filePath: retPath,
        returnedFilePath: retPath,
      });
    }

    bridgeHeartbeats.set(cleanProjectId, Date.now());
    broadcastRoom(cleanProjectId, {
      type: 'photoshop:returned',
      jobId: effectiveJobId,
      fileName: safeName,
      targetType: targetType === 'photo' ? 'photo' : 'spread',
      spreadId: String(spreadId || ''),
      elementId: elementId ? String(elementId) : null,
    });

    res.json({ ok: true, jobId: effectiveJobId });
  });

  app.get('/api/photoshop/returned/:jobId', (req, res) => {
    const job = photoshopJobs.get(req.params.jobId);
    const targetPath = job?.returnedFilePath;
    if (!targetPath || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Returned PSD not found' });
      return;
    }
    res.setHeader('Content-Type', 'image/vnd.adobe.photoshop');
    fs.createReadStream(targetPath).pipe(res);
  });

  const server = http.createServer(app);

  // Real-Time Multi-User Collaboration WebSocket Server
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let joinedRoomId: string | null = null;
    let clientId: string | null = null;

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (msg.type === 'room:join') {
          const roomId = safeProjectId(String(msg.roomId || 'charlotte-oliver-2026'));
          clientId = String(msg.clientId || `client-${crypto.randomBytes(4).toString('hex')}`);
          joinedRoomId = roomId;

          if (!rooms.has(roomId)) {
            rooms.set(roomId, new Map());
          }
          const room = rooms.get(roomId)!;
          room.set(clientId, {
            ws,
            clientId,
            roomId,
            name: String(msg.name || 'Studio Designer').slice(0, 40),
            color: String(msg.color || '#E5A93C').slice(0, 16),
            spreadId: String(msg.spreadId || ''),
            cursorX: 50,
            cursorY: 50,
            activeElementId: null,
            lastSeen: Date.now(),
          });

          broadcastRoom(roomId, {
            type: 'presence:list',
            users: getPresenceList(roomId),
          });
          return;
        }

        if (!joinedRoomId || !clientId) return;
        const room = rooms.get(joinedRoomId);
        const sender = room?.get(clientId);
        if (!sender) return;
        sender.lastSeen = Date.now();

        if (msg.type === 'cursor:move') {
          sender.cursorX = Number(msg.x) || 50;
          sender.cursorY = Number(msg.y) || 50;
          sender.spreadId = String(msg.spreadId || sender.spreadId);
          sender.activeElementId = msg.activeElementId ? String(msg.activeElementId) : null;
          broadcastRoom(
            joinedRoomId,
            {
              type: 'cursor:update',
              clientId,
              name: sender.name,
              color: sender.color,
              spreadId: sender.spreadId,
              cursorX: sender.cursorX,
              cursorY: sender.cursorY,
              activeElementId: sender.activeElementId,
            },
            clientId
          );
        } else if (msg.type === 'spread:update') {
          broadcastRoom(
            joinedRoomId,
            {
              type: 'spread:update',
              clientId,
              spreads: msg.spreads,
              themeId: msg.themeId,
            },
            clientId
          );
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      if (joinedRoomId && clientId) {
        const room = rooms.get(joinedRoomId);
        if (room) {
          room.delete(clientId);
          if (room.size === 0) {
            rooms.delete(joinedRoomId);
          } else {
            broadcastRoom(joinedRoomId, {
              type: 'presence:list',
              users: getPresenceList(joinedRoomId),
            });
          }
        }
      }
    });
  });

  // Mount Vite in dev or static dist in production (works via NODE_ENV=production or --prod flag on Windows & Linux)
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      console.error('Production build not found in ./dist. Run "npm run build" first.');
      process.exit(1);
    }
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Close the other process or set PORT=3001.`);
    } else {
      console.error('Server startup error:', err.message);
    }
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    const modeLabel = isProd ? 'production' : 'development';
    console.log(`\nLumina Atelier Studio (${modeLabel}) running on ${process.platform}`);
    console.log(`  Local:   http://localhost:${PORT}`);
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
      for (const addr of iface ?? []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          console.log(`  Network: http://${addr.address}:${PORT}`);
        }
      }
    }
  });

  // Graceful cross-platform shutdown (Ctrl+C on Windows & Linux, SIGTERM on Linux/containers)
  const shutdown = () => {
    wss.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();
