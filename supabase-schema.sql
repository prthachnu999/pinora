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
