import { randomUUID } from 'crypto';
import { notFound } from './errors.js';

export const DEV_TOKEN = 'dev-token';
export const DEV_SESSION = 'dev-session';
export const DEV_USER = 'dev-user';

/**
 * メモリ上の保存先。テストとローカル確認用で、再起動すると消える。
 * 形（関数名・引数・戻り値・所有者の確認）は store/supabase.js と同じに保つ。
 * devLogin: true なら「dev-session」を画面用の JWT、「dev-token」を MCP 用トークンとして受け付ける。
 */
export function createMemoryStore({ devLogin = false, failLookups = false } = {}) {
  const tokens = [];
  const entries = [];
  const sessions = new Map(devLogin ? [[DEV_SESSION, DEV_USER]] : []);
  if (devLogin) tokens.push({ id: DEV_TOKEN, user_id: DEV_USER, label: 'dev', created_at: new Date().toISOString() });
  const now = () => new Date().toISOString();
  const pick = ({ id, label, created_at }) => ({ id, label, created_at });
  const own = (userId, id) => {
    const row = entries.find((e) => e.id === id && e.user_id === userId);
    if (!row) throw notFound('記録が見つかりません');
    return row;
  };

  return {
    mode: 'memory',
    /** テスト用: 画面のログイン（Supabase の JWT）に相当するものを作る */
    addSession(jwt, userId) { sessions.set(jwt, userId); },
    async verifyJwt(jwt) { return sessions.get(jwt) ?? null; },
    async getUserIdByToken(token) {
      if (failLookups) {
        const failure = new Error('token lookup failed: memory store set to fail');
        failure.isLookupFailure = true;
        throw failure;
      }
      return tokens.find((t) => t.id === token)?.user_id ?? null;
    },
    async listTokens(userId) {
      return tokens.filter((t) => t.user_id === userId).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(pick);
    },
    async createToken(userId, label) {
      const row = { id: randomUUID(), user_id: userId, label, created_at: now() };
      tokens.push(row);
      return pick(row);
    },
    async resetToken(userId) {
      for (let i = tokens.length - 1; i >= 0; i--) if (tokens[i].user_id === userId) tokens.splice(i, 1);
      return this.createToken(userId, 'default');
    },
    async listRecords(userId, kind) { return entries.filter(e => e.user_id === userId && e.kind === kind).map(e => structuredClone(e)); },
    async addRecord(userId, kind, data) {
      const row = { id: randomUUID(), user_id: userId, kind, data: structuredClone(data), created_at: now(), updated_at: now() };
      entries.push(row); return structuredClone(row);
    },
    async updateRecord(userId, kind, id, data) {
      const row = own(userId, id); if (row.kind !== kind) throw notFound('記録が見つかりません');
      row.data = {...row.data, ...structuredClone(data)}; row.updated_at = now(); return structuredClone(row);
    },
    async deleteRecord(userId, kind, id) { const row = own(userId, id); if(row.kind !== kind) throw notFound('記録が見つかりません'); entries.splice(entries.indexOf(row), 1); },
  };
}
