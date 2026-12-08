import { createClient } from '@supabase/supabase-js';
import { notFound } from './errors.js';

const TOKENS = '__APP_ID___api_tokens';
const ENTRIES = '__APP_ID___records';

function lookupFailure(error) {
  const failure = new Error(`token lookup failed: ${error.message}`);
  failure.isLookupFailure = true;
  return failure;
}

/**
 * Supabase の保存先。server.js の service role キーで読み書きし、すべての操作を
 * user_id で絞る（RLS はポリシー無しで有効にして anon からは何も見えなくする）。
 * 形は store/memory.js と同じに保つ。
 */
export function createSupabaseStore(env) {
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  const must = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };

  return {
    mode: 'supabase',
    async verifyJwt(jwt) {
      const { data: { user }, error } = await supabase.auth.getUser(jwt);
      return error || !user ? null : user.id;
    },
    /**
     * DBに問い合わせられなかった場合は throw する。ここで null を返すと
     * 「トークンが間違っている」と区別がつかず、Supabaseが一瞬失敗しただけで401になる。
     */
    async getUserIdByToken(token) {
      const { data, error } = await supabase.from(TOKENS).select('user_id').eq('id', token).maybeSingle();
      if (error) {
        // uuid でない文字列は「形式違い」で返る。トークンが違うのと同じ扱いにする
        if (error.code === '22P02') return null;
        throw lookupFailure(error);
      }
      return data?.user_id ?? null;
    },
    async listTokens(userId) {
      return must(await supabase.from(TOKENS).select('id, label, created_at').eq('user_id', userId).order('created_at', { ascending: false }));
    },
    async createToken(userId, label) {
      return must(await supabase.from(TOKENS).insert({ user_id: userId, label }).select('id, label, created_at').single());
    },
    async resetToken(userId) {
      must(await supabase.from(TOKENS).delete().eq('user_id', userId));
      return this.createToken(userId, 'default');
    },
    // Supabase は1回で最大1,000件しか返さないので、1,000件ずつ読み切る
    async listRecords(userId, kind) { const rows=[]; for(let from=0;;from+=1000){ const page=must(await supabase.from(ENTRIES).select('*').eq('user_id',userId).eq('kind',kind).order('created_at').order('id').range(from,from+999)); rows.push(...page); if(page.length<1000) return rows; } },
    async addRecords(userId, kind, list) { return list.length ? must(await supabase.from(ENTRIES).insert(list.map(data=>({user_id:userId,kind,data}))).select('*')) : []; },
    async addRecord(userId, kind, data) { return must(await supabase.from(ENTRIES).insert({user_id:userId,kind,data}).select('*').single()); },
    async updateRecord(userId, kind, id, data) {
      const old = must(await supabase.from(ENTRIES).select('*').eq('user_id',userId).eq('kind',kind).eq('id',id).maybeSingle());
      if (!old) throw notFound('記録が見つかりません');
      const rows = must(await supabase.from(ENTRIES).update({data:{...old.data,...data},updated_at:new Date().toISOString()}).eq('user_id',userId).eq('kind',kind).eq('id',id).select('*'));
      if (!rows.length) throw notFound('記録が見つかりません'); return rows[0];
    },
    async deleteRecord(userId, kind, id) {
      const rows = must(await supabase.from(ENTRIES).delete().eq('user_id',userId).eq('kind',kind).eq('id',id).select('id'));
      if (!rows.length) throw notFound('記録が見つかりません');
    },
  };
}
