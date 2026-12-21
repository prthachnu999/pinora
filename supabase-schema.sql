-- รันคำสั่งนี้ใน Supabase Dashboard > SQL Editor (ครั้งเดียว)
-- 1) สร้างตารางเก็บข้อมูล Pinora แยกตามบัญชี Google ของแต่ละคนอย่างปลอดภัย (RLS)

create table if not exists public.pinora_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.pinora_workspaces enable row level security;

drop policy if exists "Users can view their own pinora data" on public.pinora_workspaces;
create policy "Users can view their own pinora data"
  on public.pinora_workspaces
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own pinora data" on public.pinora_workspaces;
create policy "Users can insert their own pinora data"
  on public.pinora_workspaces
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own pinora data" on public.pinora_workspaces;
create policy "Users can update their own pinora data"
  on public.pinora_workspaces
  for update
  using (auth.uid() = user_id);

-- 2) สร้าง Storage Bucket (pinora-media) สำหรับเก็บรูปภาพ วิดีโอ และไฟล์จริงข้ามอุปกรณ์
-- แยกโฟลเดอร์ตาม user_id ของใครของมัน (Private Bucket + RLS)

insert into storage.buckets (id, name, public)
values ('pinora-media', 'pinora-media', false)
on conflict (id) do nothing;

drop policy if exists "Pinora users can upload own media" on storage.objects;
create policy "Pinora users can upload own media"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'pinora-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Pinora users can view own media" on storage.objects;
create policy "Pinora users can view own media"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'pinora-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Pinora users can delete own media" on storage.objects;
create policy "Pinora users can delete own media"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'pinora-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 3) ตารางเก็บ Google Drive Refresh Token สำหรับต่ออายุสิทธิ์ Drive อัตโนมัติ (RLS เฉพาะเจ้าของบัญชี)

create table if not exists public.pinora_drive_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);

alter table public.pinora_drive_tokens enable row level security;

drop policy if exists "Users can view their own drive token" on public.pinora_drive_tokens;
create policy "Users can view their own drive token"
  on public.pinora_drive_tokens
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own drive token" on public.pinora_drive_tokens;
create policy "Users can insert their own drive token"
  on public.pinora_drive_tokens
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own drive token" on public.pinora_drive_tokens;
create policy "Users can update their own drive token"
  on public.pinora_drive_tokens
  for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own drive token" on public.pinora_drive_tokens;
create policy "Users can delete their own drive token"
  on public.pinora_drive_tokens
  for delete
  using (auth.uid() = user_id);

-- 4) ระบบแชร์ลิงก์ออนไลน์ (Cloud Share Links: ตั้งรหัสผ่าน, วันหมดอายุ, ปิดสิทธิ์, ดูประวัติคนเปิดดู, บล็อกรายคน)

create table if not exists public.pinora_shares (
  id uuid primary key default gen_random_uuid(),
  token text unique not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_name text,
  title text not null,
  kind text not null check (kind in ('item', 'multi', 'board')),
  payload jsonb not null default '[]'::jsonb,
  allow_download boolean not null default true,
  require_login boolean not null default false,
  passcode_hash text,
  expires_at timestamptz,
  is_active boolean not null default true,
  blocked_emails text[] not null default '{}',
  view_count integer not null default 0,
  last_viewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_pinora_shares_owner on public.pinora_shares(owner_id, created_at desc);
create index if not exists idx_pinora_shares_token on public.pinora_shares(token);

alter table public.pinora_shares enable row level security;

drop policy if exists "Owners can manage their own shares" on public.pinora_shares;
create policy "Owners can manage their own shares"
  on public.pinora_shares
  for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

create table if not exists public.pinora_share_views (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.pinora_shares(id) on delete cascade,
  viewer_user_id uuid,
  viewer_email text,
  viewer_name text,
  viewer_avatar text,
  device_info text,
  viewed_at timestamptz not null default now()
);

create index if not exists idx_pinora_share_views_share on public.pinora_share_views(share_id, viewed_at desc);

alter table public.pinora_share_views enable row level security;

drop policy if exists "Share owners can view share logs" on public.pinora_share_views;
create policy "Share owners can view share logs"
  on public.pinora_share_views
  for select
  using (
    exists (
      select 1 from public.pinora_shares s
      where s.id = share_id and s.owner_id = auth.uid()
    )
  );

drop policy if exists "Share owners can delete share logs" on public.pinora_share_views;
create policy "Share owners can delete share logs"
  on public.pinora_share_views
  for delete
  using (
    exists (
      select 1 from public.pinora_shares s
      where s.id = share_id and s.owner_id = auth.uid()
    )
  );

-- Storage bucket สำหรับไฟล์ที่แนบไปกับลิงก์แชร์ (แยกออกจาก Google Drive ส่วนตัว)
insert into storage.buckets (id, name, public)
values ('pinora-shared-files', 'pinora-shared-files', true)
on conflict (id) do nothing;

drop policy if exists "Owners can upload shared files" on storage.objects;
create policy "Owners can upload shared files"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'pinora-shared-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Owners can delete shared files" on storage.objects;
create policy "Owners can delete shared files"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'pinora-shared-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Anyone with link can read shared files" on storage.objects;
create policy "Anyone with link can read shared files"
  on storage.objects
  for select
  using (bucket_id = 'pinora-shared-files');

-- RPC ฝั่งเซิร์ฟเวอร์สำหรับเปิดดูลิงก์แชร์ (ตรวจสอบสิทธิ์/หมดอายุ/รหัสผ่าน/บล็อก + บันทึกประวัติการเปิดดู)
create or replace function public.access_pinora_share(
  p_token text,
  p_passcode_hash text default null,
  p_device_info text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.pinora_shares%rowtype;
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
begin
  select * into v_share
  from public.pinora_shares
  where token = p_token
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if not v_share.is_active then
    return jsonb_build_object('status', 'revoked', 'title', v_share.title);
  end if;

  if v_share.expires_at is not null and v_share.expires_at < now() then
    return jsonb_build_object('status', 'expired', 'title', v_share.title);
  end if;

  if v_uid is not null then
    select
      u.email,
      coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)),
      coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture')
    into v_email, v_name, v_avatar
    from auth.users u
    where u.id = v_uid;
  end if;

  if v_share.require_login and v_uid is null then
    return jsonb_build_object(
      'status', 'login_required',
      'title', v_share.title,
      'owner_name', v_share.owner_name
    );
  end if;

  if v_email is not null and lower(v_email) = any(
    select lower(x) from unnest(v_share.blocked_emails) as x
  ) then
    return jsonb_build_object('status', 'blocked', 'title', v_share.title);
  end if;

  if v_share.passcode_hash is not null and v_share.passcode_hash <> '' then
    if p_passcode_hash is null or p_passcode_hash <> v_share.passcode_hash then
      return jsonb_build_object(
        'status', 'passcode_required',
        'wrong_passcode', (p_passcode_hash is not null and p_passcode_hash <> ''),
        'title', v_share.title,
        'owner_name', v_share.owner_name
      );
    end if;
  end if;

  -- ไม่นับยอดเปิดดูซ้ำหากเป็นเจ้าของลิงก์เอง แต่ยังคงแสดงตัวอย่างให้ดูได้
  if v_uid is distinct from v_share.owner_id then
    update public.pinora_shares
    set view_count = view_count + 1,
        last_viewed_at = now()
    where id = v_share.id;

    insert into public.pinora_share_views (
      share_id,
      viewer_user_id,
      viewer_email,
      viewer_name,
      viewer_avatar,
      device_info
    ) values (
      v_share.id,
      v_uid,
      v_email,
      v_name,
      v_avatar,
      left(coalesce(p_device_info, 'Unknown'), 120)
    );
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'share', jsonb_build_object(
      'id', v_share.id,
      'token', v_share.token,
      'title', v_share.title,
      'owner_name', v_share.owner_name,
      'kind', v_share.kind,
      'payload', v_share.payload,
      'allow_download', v_share.allow_download,
      'expires_at', v_share.expires_at,
      'created_at', v_share.created_at
    )
  );
end;
$$;

grant execute on function public.access_pinora_share(text, text, text) to anon, authenticated;
