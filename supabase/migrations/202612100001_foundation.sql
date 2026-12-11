begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create schema if not exists private;
set local search_path = public, extensions;

create table private.account_deletions (
  user_id uuid primary key references auth.users on delete cascade,
  started_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null default '',
  avatar_url text,
  is_professional boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.homes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  home_type text not null default 'apartment',
  cover_photo_id uuid,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.home_members (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  created_at timestamptz not null default now(),
  unique(home_id, user_id)
);
create table public.floors (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  floor_number integer not null,
  sort_order integer not null default 0,
  viewport jsonb not null default '{"x":0,"y":0,"zoom":1}',
  version integer not null default 0,
  created_at timestamptz not null default now(),
  unique(home_id, floor_number)
);
create function private.valid_rect(r jsonb, normalized boolean) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(r) = 'object'
    and jsonb_typeof(r->'x') = 'number' and jsonb_typeof(r->'y') = 'number'
    and jsonb_typeof(r->'w') = 'number' and jsonb_typeof(r->'h') = 'number'
    and case when normalized then
      (r->>'x')::numeric >= 0 and (r->>'y')::numeric >= 0
      and (r->>'w')::numeric > 0 and (r->>'h')::numeric > 0
      and (r->>'x')::numeric + (r->>'w')::numeric <= 1
      and (r->>'y')::numeric + (r->>'h')::numeric <= 1
    else
      (r->>'w')::numeric > 0 and (r->>'h')::numeric > 0
      and jsonb_typeof(r->'rotation') = 'number' and (r->>'rotation')::numeric in (0,90,180,270)
    end, false);
$$;
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes on delete cascade,
  floor_id uuid not null references public.floors on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  room_type text not null default 'room',
  geometry jsonb not null check (private.valid_rect(geometry, false)),
  color text not null default '#E9E4DA' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now()
);
create unique index rooms_one_unplaced on public.rooms(floor_id) where room_type = 'unplaced';

create table public.storage_units (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes on delete cascade,
  room_id uuid not null references public.rooms on delete restrict,
  parent_id uuid references public.storage_units on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  storage_type text not null default 'cabinet',
  geometry jsonb check (geometry is null or private.valid_rect(geometry, false)),
  region jsonb check (region is null or (parent_id is not null and private.valid_rect(region, true))),
  photo_id uuid,
  memo text not null default '',
  sort_order integer not null default 0,
  depth integer not null default 1 check (depth between 1 and 6),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.items (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes on delete cascade,
  storage_unit_id uuid not null references public.storage_units on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  quantity integer not null default 1 check (quantity >= 1),
  category text not null default '',
  tags text[] not null default '{}',
  photo_id uuid,
  memo text not null default '',
  purchase_date date,
  expiration_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references auth.users on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  contact bytea,
  memo text not null default '',
  created_at timestamptz not null default now()
);
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid references auth.users on delete set null,
  customer_id uuid references public.customers on delete set null,
  home_id uuid not null unique references public.homes on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 100),
  status text not null default 'preparing' check (status in ('preparing','working','reviewing','completed','handed_over','archived')),
  scheduled_date date,
  completed_at timestamptz,
  handed_over_at timestamptz,
  handed_over_to uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create table public.photos (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes on delete cascade,
  storage_unit_id uuid references public.storage_units on delete set null,
  project_id uuid references public.projects on delete set null,
  kind text not null check (kind in ('storage','item','before','after','cover')),
  object_path text not null unique,
  width integer not null check (width between 1 and 1600),
  height integer not null check (height between 1 and 1600),
  byte_size integer not null check (byte_size between 1 and 10485760),
  created_at timestamptz not null default now(),
  check (object_path = 'homes/' || home_id || '/' || id || '.webp')
);
alter table public.homes add foreign key (cover_photo_id) references public.photos on delete set null;
alter table public.storage_units add foreign key (photo_id) references public.photos on delete set null;
alter table public.items add foreign key (photo_id) references public.photos on delete set null;

create table public.qr_batches (
  id uuid primary key default gen_random_uuid(),
  quantity integer not null check (quantity > 0),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create table public.qr_labels (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  home_id uuid references public.homes on delete cascade,
  storage_unit_id uuid references public.storage_units on delete cascade,
  batch_id uuid references public.qr_batches on delete set null,
  status text not null default 'unassigned' check (status in ('unassigned','linked','revoked')),
  is_public boolean not null default false,
  public_scope jsonb not null default '{"items":false,"photo":false}',
  label_name text not null default '',
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (status <> 'linked' or (home_id is not null and storage_unit_id is not null)),
  check (not is_public or status = 'linked')
);
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes on delete cascade,
  project_id uuid references public.projects on delete cascade,
  invited_by uuid references auth.users on delete set null,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  invitation_type text not null check (invitation_type in ('member','handoff')),
  role text check (role in ('editor','viewer')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users on delete set null,
  revoked_at timestamptz,
  check ((invitation_type = 'member' and role is not null and project_id is null)
      or (invitation_type = 'handoff' and role is null and project_id is not null))
);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  home_id uuid not null references public.homes on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 100),
  report_data jsonb not null default '{}',
  share_token_hash text unique check (share_token_hash ~ '^[a-f0-9]{64}$'),
  share_scope jsonb not null default '{"photo":false}',
  share_revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  feature_limits jsonb not null,
  is_active boolean not null default true
);
create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  plan_id uuid not null references public.plans on delete restrict,
  home_id uuid references public.homes on delete cascade,
  source text not null check (source in ('order','handoff','admin','test')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  status text not null default 'active',
  check (expires_at is null or expires_at > starts_at)
);
create table public.project_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  project_id uuid references public.projects on delete set null,
  transaction_type text not null check (transaction_type in ('grant','reserve','consume','release','revoke')),
  source text check (source in ('order','admin','test')),
  amount integer not null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique(user_id, idempotency_key)
);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users on delete set null,
  home_id uuid not null references public.homes on delete cascade,
  action text not null,
  entity_type text not null,
  entity_id uuid not null,
  created_at timestamptz not null default now()
);
create index homes_owner_idx on public.homes(owner_id);
create index members_user_idx on public.home_members(user_id);
create index rooms_floor_idx on public.rooms(floor_id);
create index rooms_home_idx on public.rooms(home_id);
create index storage_home_idx on public.storage_units(home_id);
create index storage_room_idx on public.storage_units(room_id);
create index storage_parent_idx on public.storage_units(parent_id);
create index items_home_idx on public.items(home_id);
create index items_storage_idx on public.items(storage_unit_id);
create index photos_home_idx on public.photos(home_id);
create index entitlement_user_idx on public.entitlements(user_id);
create function private.tags_text(text[]) returns text language sql immutable
set search_path = '' as $$ select array_to_string($1, ' '); $$;
create index items_name_trgm on public.items using gin (name gin_trgm_ops);
create index items_memo_trgm on public.items using gin (memo gin_trgm_ops);
create index items_tags_trgm on public.items using gin (private.tags_text(tags) gin_trgm_ops);

insert into public.plans(code,name,feature_limits) values
 ('free','기본','{"max_homes":1,"max_storage_units":10,"max_items":100,"max_floors":1,"photo_storage_mb":200,"max_members":1}'),
 ('personal_ext','개인 확장','{"max_homes":3,"max_storage_units":null,"max_items":null,"max_floors":null,"photo_storage_mb":2000,"max_members":4}'),
 ('handoff_ext','인계 확장','{"max_homes":1,"max_storage_units":null,"max_items":null,"max_floors":null,"photo_storage_mb":2000,"max_members":4}');

create function public.home_role(target_home uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when h.owner_id = auth.uid() then 'owner' else m.role end
  from public.homes h left join public.home_members m on m.home_id = h.id and m.user_id = auth.uid()
  where h.id = target_home and auth.uid() is not null;
$$;

create function private.provision_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger provision_profile after insert on auth.users for each row execute function private.provision_profile();
insert into public.profiles(id) select id from auth.users on conflict do nothing;

create function private.set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;

create function private.set_home_from_parent() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parent_home uuid; parent_room uuid; parent_depth integer;
begin
  case tg_table_name
  when 'rooms' then
    select home_id into parent_home from public.floors where id = new.floor_id;
    if tg_op = 'UPDATE' and (new.floor_id <> old.floor_id or
      ((old.room_type = 'unplaced' or new.room_type = 'unplaced') and new.room_type <> old.room_type)) then
      raise exception 'INVALID_ROOM_CHANGE';
    end if;
  when 'storage_units' then
    select home_id into parent_home from public.rooms where id = new.room_id;
    perform pg_advisory_xact_lock(hashtextextended('tree:' || parent_home, 0));
    new.depth := 1;
    if new.parent_id is not null then
      if new.parent_id = new.id then raise exception 'STORAGE_CYCLE'; end if;
      select room_id, depth into strict parent_room, parent_depth
        from public.storage_units where id = new.parent_id;
      if parent_room <> new.room_id then raise exception 'STORAGE_ROOM_MISMATCH'; end if;
      if exists (
        with recursive ancestors as (
          select id, parent_id from public.storage_units where id = new.parent_id
          union
          select u.id, u.parent_id from public.storage_units u join ancestors a on u.id = a.parent_id
        ) select 1 from ancestors where id = new.id
      ) then raise exception 'STORAGE_CYCLE'; end if;
      new.depth := parent_depth + 1;
    end if;
    if tg_op = 'UPDATE' and new.depth <> old.depth
       and exists (select 1 from public.storage_units where parent_id = old.id) then
      raise exception 'MOVE_NONEMPTY_STORAGE_TREE';
    end if;
  when 'items' then
    select home_id into parent_home from public.storage_units where id = new.storage_unit_id;
  when 'photos' then
    if new.storage_unit_id is not null then
      select home_id into strict parent_home from public.storage_units where id = new.storage_unit_id;
    end if;
    if new.project_id is not null then
      if parent_home is not null and not exists (
        select 1 from public.projects where id = new.project_id and home_id = parent_home
      ) then raise exception 'HOME_MISMATCH'; end if;
      select home_id into strict parent_home from public.projects where id = new.project_id;
    end if;
    parent_home := coalesce(parent_home, new.home_id);
    new.object_path := 'homes/' || parent_home || '/' || new.id || '.webp';
  when 'qr_labels' then
    if new.storage_unit_id is not null then
      select home_id into strict parent_home from public.storage_units where id = new.storage_unit_id;
    elsif tg_op = 'UPDATE' and new.status = 'revoked' then
      parent_home := old.home_id;
    end if;
  when 'reports','invitations' then
    if new.project_id is not null then
      select home_id into strict parent_home from public.projects where id = new.project_id;
    end if;
    if tg_table_name = 'invitations' then parent_home := coalesce(parent_home, new.home_id); end if;
  end case;
  if tg_op = 'UPDATE' and old.home_id is not null and parent_home is distinct from old.home_id then
    if tg_table_name <> 'qr_labels' then raise exception 'HOME_MISMATCH'; end if;
    if new.status <> 'unassigned' or parent_home is not null then raise exception 'HOME_MISMATCH'; end if;
  end if;
  new.home_id := parent_home;
  return new;
end;
$$;

create function private.make_unplaced_room() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.rooms(floor_id,name,room_type,geometry)
  values (new.id,'미배치','unplaced','{"x":0,"y":0,"w":1,"h":1,"rotation":0}');
  return new;
end;
$$;
create trigger make_unplaced_room after insert on public.floors for each row execute function private.make_unplaced_room();

create function private.follow_storage_room() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.storage_units set room_id=new.room_id where parent_id=new.id;
  return new;
end;
$$;
create trigger follow_storage_room after update of room_id on public.storage_units for each row
when (old.room_id is distinct from new.room_id) execute function private.follow_storage_room();

create function private.check_photo_reference() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target_photo uuid; target_home uuid;
begin
  if tg_table_name = 'homes' then
    target_photo := new.cover_photo_id; target_home := new.id;
  else
    target_photo := new.photo_id; target_home := new.home_id;
  end if;
  if target_photo is not null and not exists (
    select 1 from public.photos where id = target_photo and home_id = target_home
  ) then raise exception 'PHOTO_HOME_MISMATCH'; end if;
  return new;
end;
$$;

do $$
declare relation text;
begin
  foreach relation in array array['rooms','storage_units','items','photos','qr_labels','reports','invitations'] loop
    execute format('create trigger a_set_home before insert or update on public.%I for each row execute function private.set_home_from_parent()', relation);
  end loop;
  foreach relation in array array['homes','storage_units','items'] loop
    execute format('create trigger b_check_photo before insert or update on public.%I for each row execute function private.check_photo_reference()', relation);
  end loop;
  foreach relation in array array['profiles','homes','storage_units','items','reports'] loop
    execute format('create trigger z_updated_at before update on public.%I for each row execute function private.set_updated_at()', relation);
  end loop;
end;
$$;

create function private.plan_limit(owner uuid, target_home uuid, limit_key text) returns bigint
language sql stable security definer set search_path = '' as $$
  with active as (
    select p.feature_limits, p.code
    from public.plans p where p.code = 'free'
    union all
    select p.feature_limits, p.code
    from public.entitlements e join public.plans p on p.id = e.plan_id
    where e.user_id = owner and e.status = 'active' and p.is_active
      and e.starts_at <= now() and (e.expires_at is null or e.expires_at > now())
      and (e.home_id is null or e.home_id = target_home or (limit_key = 'max_homes' and p.code = 'handoff_ext'))
  )
  select case when bool_or(feature_limits->limit_key = 'null'::jsonb) then null
    else max((feature_limits->>limit_key)::bigint) filter (where limit_key <> 'max_homes' or code <> 'handoff_ext')
      + case when limit_key = 'max_homes' then
        coalesce((select sum((p.feature_limits->>limit_key)::bigint)
          from public.plans p join (
            select distinct e.home_id, e.plan_id from public.entitlements e
            join public.homes h on h.id = e.home_id and h.owner_id = owner
            where e.user_id = owner and e.status = 'active' and e.starts_at <= now()
            and (e.expires_at is null or e.expires_at > now())
          ) e on e.plan_id = p.id where p.code = 'handoff_ext' and p.is_active),0)
      else 0 end end
  from active;
$$;

create function private.enforce_plan_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare owner uuid; key text; used bigint; max_value bigint;
begin
  if tg_table_name = 'homes' then
    owner := new.owner_id;
    key := 'max_homes';
  else
    select owner_id into owner from public.homes where id = new.home_id for share;
    key := case tg_table_name when 'floors' then 'max_floors'
      when 'storage_units' then 'max_storage_units' when 'items' then 'max_items'
      when 'photos' then 'photo_storage_mb' when 'home_members' then 'max_members' end;
  end if;
  if owner is null then raise exception 'HOME_REQUIRED'; end if;
  if tg_table_name = 'homes' then
    perform pg_advisory_xact_lock(hashtextextended('account:' || owner,0));
    if exists(select 1 from private.account_deletions d where d.user_id = owner) then raise exception 'ACCOUNT_DELETING'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('quota:' || owner, 0));
  if tg_table_name = 'homes' then
    max_value := private.plan_limit(owner, null, key);
    select count(*) + 1 into used from public.homes where owner_id = owner;
  elsif tg_table_name = 'photos' then
    max_value := private.plan_limit(owner, new.home_id, key) * 1048576;
    select coalesce(sum(byte_size),0) + new.byte_size into used from public.photos where home_id = new.home_id;
  else
    max_value := private.plan_limit(owner, new.home_id, key);
    execute format('select count(*) + 1 from public.%I where home_id = $1', tg_table_name) into used using new.home_id;
  end if;
  if used > max_value then raise exception 'LIMIT_EXCEEDED:%', key; end if;
  return new;
end;
$$;

do $$
declare relation text;
begin
  foreach relation in array array['homes','floors','storage_units','items','photos','home_members'] loop
    execute format('create trigger m_enforce_limit before insert on public.%I for each row execute function private.enforce_plan_limit()', relation);
  end loop;
  foreach relation in array array['profiles','homes','home_members','floors','rooms','storage_units','items','photos','qr_labels','qr_batches','invitations','customers','projects','reports','plans','entitlements','project_credits','activity_logs'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
  end loop;
  foreach relation in array array['floors','rooms','storage_units','items','photos','qr_labels','reports','activity_logs'] loop
    execute format('create policy home_read on public.%I for select to authenticated using (public.home_role(home_id) is not null)', relation);
    execute format('grant select on public.%I to authenticated', relation);
  end loop;
  foreach relation in array array['floors','rooms','storage_units','items','photos','reports'] loop
    execute format('create policy home_insert on public.%I for insert to authenticated with check (public.home_role(home_id) in (''owner'',''editor''))', relation);
    execute format('create policy home_update on public.%I for update to authenticated using (public.home_role(home_id) in (''owner'',''editor'')) with check (public.home_role(home_id) in (''owner'',''editor''))', relation);
    execute format('create policy home_delete on public.%I for delete to authenticated using (public.home_role(home_id) in (''owner'',''editor'') %s)', relation,
      case when relation = 'rooms' then 'and room_type <> ''unplaced''' else '' end);
  end loop;
end;
$$;

grant select on public.profiles,public.homes,public.home_members,public.plans,public.entitlements,public.project_credits,public.projects to authenticated;
grant select(id,professional_id,name,memo,created_at) on public.customers to authenticated;
grant select(id,home_id,project_id,invited_by,invitation_type,role,expires_at,accepted_at,accepted_by,revoked_at) on public.invitations to authenticated;
grant update(display_name,avatar_url) on public.profiles to authenticated;
grant insert(id,name,home_type),update(name,home_type,cover_photo_id) on public.homes to authenticated;
grant update(role),delete on public.home_members to authenticated;
grant insert(id,home_id,name,floor_number,sort_order,viewport),update(name,floor_number,sort_order),delete on public.floors to authenticated;
grant insert(id,floor_id,name,room_type,geometry,color),update(name,color),delete on public.rooms to authenticated;
grant insert(id,room_id,parent_id,name,storage_type,geometry,region,photo_id,memo,sort_order),
  update(room_id,parent_id,name,storage_type,region,photo_id,memo,sort_order),delete on public.storage_units to authenticated;
grant insert(id,storage_unit_id,name,quantity,category,tags,photo_id,memo,purchase_date,expiration_date),
  update(storage_unit_id,name,quantity,category,tags,photo_id,memo,purchase_date,expiration_date),delete on public.items to authenticated;
grant insert(id,project_id,title,report_data),update(title,report_data),delete on public.reports to authenticated;

create policy own_profile_read on public.profiles for select to authenticated using (id = auth.uid());
create policy own_profile_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy home_read on public.homes for select to authenticated using (public.home_role(id) is not null);
create policy home_insert on public.homes for insert to authenticated with check (owner_id = auth.uid());
create policy home_update on public.homes for update to authenticated using (public.home_role(id) = 'owner') with check (owner_id = auth.uid());
create policy members_read on public.home_members for select to authenticated using (public.home_role(home_id) is not null);
create policy members_edit on public.home_members for update to authenticated using (public.home_role(home_id) = 'owner') with check (public.home_role(home_id) = 'owner');
create policy members_delete on public.home_members for delete to authenticated using (public.home_role(home_id) = 'owner');
create policy invitation_owner_read on public.invitations for select to authenticated using (public.home_role(home_id) = 'owner');
create policy customer_read on public.customers for select to authenticated using (professional_id = auth.uid());
create policy project_read on public.projects for select to authenticated using (professional_id = auth.uid() or public.home_role(home_id) is not null);
create policy plan_read on public.plans for select to authenticated using (is_active);
create policy entitlement_read on public.entitlements for select to authenticated using (user_id = auth.uid());
create policy credits_read on public.project_credits for select to authenticated using (user_id = auth.uid());

create function private.photo_home(path text) returns uuid language sql immutable set search_path = '' as $$
  select case when path ~ '^homes/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
    then split_part(path,'/',2)::uuid end;
$$;
create function public.photo_path_home(path text) returns uuid
language sql immutable set search_path = '' as $$ select private.photo_home(path); $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('home-photos','home-photos',false,10485760,array['image/webp']);
create policy home_photo_read on storage.objects for select to authenticated
using (bucket_id = 'home-photos' and public.home_role(public.photo_path_home(name)) is not null);

revoke execute on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.valid_rect(jsonb,boolean), private.photo_home(text) to authenticated;
revoke execute on function public.home_role(uuid),public.photo_path_home(text) from public, anon;
grant execute on function public.home_role(uuid),public.photo_path_home(text) to authenticated;

commit;
