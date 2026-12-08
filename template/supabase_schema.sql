-- __APP_NAME__ の表（第7章）。表の名前には頭に __APP_ID___ を付け、1つのプロジェクトに何本でも同居できるようにする
create table if not exists __APP_ID___api_tokens (id uuid primary key default gen_random_uuid(), user_id uuid not null, label text, created_at timestamptz default now());
create table if not exists __APP_ID___records (id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null, data jsonb not null, created_at timestamptz default now(), updated_at timestamptz default now());
create index if not exists __APP_ID___owner_kind on __APP_ID___records (user_id, kind);
-- RLS は有効にして、許可を1つも作らない。読み書きは全権の鍵を持つサーバーだけ
alter table __APP_ID___api_tokens enable row level security;
alter table __APP_ID___records enable row level security;
revoke all on __APP_ID___api_tokens, __APP_ID___records from anon, authenticated;
