// テスト用：メモリの保存先でサーバーを立て、画面の入口（post）とAIの道具（call）の両方から呼べるようにする
import { createApp } from '../server.js';
import { createMemoryStore } from '../store/memory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export async function connect(t, options = {}) {
  const store = createMemoryStore(options);
  store.addSession('jwt-a', 'a'); store.addSession('jwt-b', 'b');
  const http = createApp({ store }).listen(0, '127.0.0.1');
  await new Promise((r) => http.once('listening', r));
  t.after(() => new Promise((r) => http.close(r)));
  const base = `http://127.0.0.1:${http.address().port}`;

  const raw = async (name, args = {}, auth = 'jwt-a') => {
    const r = await fetch(`${base}/api/actions/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: JSON.stringify(args) });
    return { status: r.status, value: await r.json() };
  };
  const post = async (path, args = {}) => {
    const r = await raw(path.replace('/api/actions/', ''), args);
    if (r.status !== 200) throw new Error(`${r.status} ${r.value.error ?? ''}`);
    return r.value;
  };

  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), { requestInit: { headers: { Authorization: 'Bearer jwt-a' } } }));
  t.after(() => client.close());
  const callRaw = (name, args = {}) => client.callTool({ name, arguments: args });
  const call = async (name, args = {}) => {
    const r = await callRaw(name, args);
    if (r.isError) throw new Error(r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  return { base, store, client, post, raw, call, callRaw };
}
