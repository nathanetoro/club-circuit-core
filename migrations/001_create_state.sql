create table if not exists app_state (
  id integer primary key check (id = 1),
  version integer not null default 0,
  doc jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
