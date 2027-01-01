-- v12: รหัสแยกรายคน + ผู้บันทึกของข้อมูลทุกชนิด
-- เพิ่มอย่างเดียว ไม่แก้/ลบข้อมูลเดิม รันซ้ำได้ · รันก่อน deploy Edge Function v12
create table if not exists public.app_users (
  id text primary key,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  role text not null default 'user' check (role in ('admin','user')),
  code_sha256 text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create unique index if not exists app_users_name_idx on public.app_users (lower(btrim(name)));
alter table public.app_users enable row level security;
revoke all on public.app_users from anon, authenticated;
grant select, insert, update on public.app_users to service_role;

alter table public.cable_summaries add column if not exists created_by text;
alter table public.cable_summaries add column if not exists updated_by text;
alter table public.pole_photos add column if not exists created_by text;
alter table public.pole_surveys add column if not exists created_by text;
alter table public.pole_surveys add column if not exists updated_by text;
alter table public.saved_routes add column if not exists created_by text;
alter table public.app_drafts add column if not exists created_by text;
alter table public.device_heartbeats add column if not exists user_id text;
create index if not exists cable_summaries_created_by_idx on public.cable_summaries (created_by);
create index if not exists pole_photos_created_by_idx on public.pole_photos (created_by);

-- สรุปงานรายคน (created_by ว่าง = ไม่ระบุผู้บันทึก)
create or replace function public.user_stats()
returns table (user_id text, cables bigint, km double precision, photos bigint, surveys bigint, kml bigint, last_at timestamptz)
language sql stable set search_path to '' as $$
  select x.uid, sum(x.cables)::bigint, sum(x.km)::double precision, sum(x.photos)::bigint, sum(x.surveys)::bigint, sum(x.kml)::bigint, max(x.last_at)
  from (
    select coalesce(created_by,'') uid, count(*) cables, coalesce(sum(distance_km),0) km, 0::bigint photos, 0::bigint surveys, 0::bigint kml, max(updated_at) last_at
      from public.cable_summaries where status is distinct from 'ลบแล้ว' group by 1
    union all select coalesce(created_by,''), 0, 0, count(*), 0, 0, max(created_at) from public.pole_photos group by 1
    union all select coalesce(created_by,''), 0, 0, 0, count(*), 0, max(updated_at) from public.pole_surveys group by 1
    union all select coalesce(created_by,''), 0, 0, 0, 0, count(*), max(updated_at) from public.saved_routes group by 1
  ) x group by x.uid
$$;
revoke all on function public.user_stats() from public, anon, authenticated;
grant execute on function public.user_stats() to service_role;
