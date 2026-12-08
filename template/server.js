import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { registerTools } from './mcp.js';
import { operations } from './domain.js';

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');

/**
 * Express アプリを組み立てる。保存先（store）は差し替えられる。
 * 本番は store/supabase.js、テストとローカル確認は store/memory.js。
 */
export function createApp({ store, config = {} }) {
  const app = express();

  app.use(cors());
  // Vercelは関数実行前にJSONボディをreq.bodyへパース済みにするため、
  // その場合はexpress.json()を通さない(ストリーム二重読みで空になる)
  app.use((req, res, next) => {
    if (req.body !== undefined) return next();
    return express.json()(req, res, next);
  });
  app.use(express.static(publicDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
    },
  }));
  app.get('/', (req, res) => res.sendFile(path.join(publicDir, 'index.html')));

  // ─── 認証 ───────────────────────────────────────────────────────────────────

  /** JWT（画面）か APIトークン（MCP・外部）から user_id を解決する。DBに届かなければ throw */
  async function resolveUserId(req) {
    const authHeader = req.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (bearer) {
      const userId = await store.verifyJwt(bearer);
      if (userId) return userId;
    }
    const token = req.query.token || bearer;
    if (token) {
      const userId = await store.getUserIdByToken(token);
      if (userId) return userId;
    }
    return null;
  }

  /**
   * 401（トークンが違う）と503（今は確かめられない）を混ぜないこと。前者を
   * 受けたMCPクライアントは認証をやり直させ、ツール一覧を破棄してしまう。
   */
  async function apiAuth(req, res) {
    try {
      const userId = await resolveUserId(req);
      if (!userId) {
        res.status(401).json({ error: 'Unauthorized: valid token required' });
        return null;
      }
      return userId;
    } catch (err) {
      console.error('[auth lookup failed]', err.message);
      res.status(503).json({ error: 'Auth backend unavailable, retry later' });
      return null;
    }
  }

  /** JWT専用（トークン管理用）。APIトークンでトークンを作り直せないようにする */
  async function jwtAuth(req, res) {
    const authHeader = req.headers.authorization;
    const userId = authHeader?.startsWith('Bearer ') ? await store.verifyJwt(authHeader.slice(7)) : null;
    if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return null; }
    return userId;
  }

  const route = (handler) => async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      if (err.name === 'ZodError') return res.status(400).json({ error: err.issues.map((i) => i.message).join(' / ') });
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('[api error]', err.message);
      res.status(500).json({ error: err.message });
    }
  };

  // ─── MCP ────────────────────────────────────────────────────────────────────

  app.get('/mcp', (_req, res) => res.set('Allow', 'POST').status(405).json({ error: 'Method Not Allowed: use POST' }));
  app.delete('/mcp', (_req, res) => res.set('Allow', 'POST').status(405).json({ error: 'Method Not Allowed: use POST' }));
  app.post('/mcp', async (req, res) => {
    try {
      const userId = await apiAuth(req, res);
      if (!userId) return;
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => transport.close());
      const server = new McpServer({ name: '__APP_ID__', version: '1.0.0' });
      registerTools(server, userId, store);
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[MCP POST error]', err.message);
      if (!res.headersSent) res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ─── REST API ───────────────────────────────────────────────────────────────

  app.get('/api/health', (_req,res) => res.json({app:'__APP_NAME__', status:'ok', store:store.mode, database:store.mode==='supabase'?'configured_not_verified':'not_used', appMcp:'implemented'}));

  app.get('/api/config', (req, res) => {
    res.json({ mode: store.mode, supabaseUrl: config.supabaseUrl ?? null, supabaseAnonKey: config.supabaseAnonKey ?? null });
  });

  app.get('/api/auth/token', route(async (req, res) => {
    const userId = await jwtAuth(req, res); if (!userId) return;
    res.json(await store.listTokens(userId));
  }));
  app.post('/api/auth/token', route(async (req, res) => {
    const userId = await jwtAuth(req, res); if (!userId) return;
    res.json(await store.createToken(userId, req.body?.label || null));
  }));
  app.post('/api/auth/token/reset', route(async (req, res) => {
    const userId = await jwtAuth(req, res); if (!userId) return;
    res.json(await store.resetToken(userId));
  }));

  // UI and MCP share the same validated operations.
  app.get('/api/operations', (_req, res) => res.json(Object.fromEntries(Object.entries(operations).map(([k,v]) => [k,{description:v.description,fields:v.fields}]))));
  for (const [name, op] of Object.entries(operations)) {
    app.post(`/api/actions/${name}`, route(async (req, res) => {
      const userId = await apiAuth(req, res); if (!userId) return;
      res.json(await op.run(store, userId, op.schema.parse(req.body ?? {})));
    }));
  }
  app.storeMode = store.mode;
  return app;
}

// ─── 起動 ─────────────────────────────────────────────────────────────────────
// STORE=memory（または --memory）はローカル確認用。Vercel上では使わせない（誰でも dev-token で入れてしまう）。

async function storeFromEnv() {
  if (process.env.STORE === 'memory' || process.argv.includes('--memory')) {
    if (process.env.VERCEL) throw new Error('STORE=memory is for local development only');
    const { createMemoryStore } = await import('./store/memory.js');
    return createMemoryStore({ devLogin: true });
  }
  const { createSupabaseStore } = await import('./store/supabase.js');
  return createSupabaseStore(process.env);
}

const isEntry = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
let app;
if (process.env.VERCEL || isEntry) {
  app = createApp({
    store: await storeFromEnv(),
    config: { supabaseUrl: process.env.SUPABASE_URL, supabaseAnonKey: process.env.SUPABASE_ANON_KEY },
  });
  if (!process.env.VERCEL) {
    const port = process.env.PORT || 3000;
    app.listen(port, '127.0.0.1', () => console.log(`__APP_NAME__ on http://localhost:${port} (store: ${app.storeMode})`));
  }
}

export default app;
