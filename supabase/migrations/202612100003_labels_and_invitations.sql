begin;

create function private.has_linked_email() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select email_confirmed_at is not null and not is_anonymous
    from auth.users where id = auth.uid()),false);
$$;
revoke execute on function private.has_linked_email() from public,anon,authenticated;

create function private.token_hash(token text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(token, 'sha256'), 'hex');
$$;
revoke execute on function private.token_hash(text) from public,anon,authenticated;

create table private.request_windows (
  client_key text not null,
  window_start timestamptz not null,
  request_count integer not null,
  primary key(client_key,window_start)
);
create function public.allow_public_request(client_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare total integer;
begin
  delete from private.request_windows where window_start < now() - interval '5 minutes';
  insert into private.request_windows as w values (client_key,date_trunc('minute',now()),1)
    on conflict on constraint request_windows_pkey do update set request_count = w.request_count + 1
    returning request_count into total;
  return total <= 45;
end;
$$;
revoke execute on function public.allow_public_request(text) from public,anon,authenticated;
grant execute on function public.allow_public_request(text) to service_role;

create function public.create_label(storage uuid, hash text, label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target_home uuid; label_id uuid;
begin
  select home_id into target_home from public.storage_units where id = storage;
  perform 1 from public.homes h where h.id = target_home for share;
  if coalesce(public.home_role(target_home),'') not in ('owner','editor') then raise exception 'FORBIDDEN'; end if;
  if length(btrim(label)) not between 1 and 100 then raise exception 'INVALID_LABEL'; end if;
  insert into public.qr_labels(token_hash,storage_unit_id,status,label_name)
    values (hash,storage,'linked',label) returning id into label_id;
  return label_id;
end;
$$;

create function public.change_label(label_id uuid, operation text, expose_items boolean default false, expose_photo boolean default false, replacement_hash text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare label public.qr_labels; result uuid; target_home uuid;
begin
  select q.home_id into target_home from public.qr_labels q where q.id = label_id;
  perform 1 from public.homes h where h.id = target_home for share;
  select * into label from public.qr_labels where id = label_id for update;
  if label.home_id is distinct from target_home or coalesce(public.home_role(target_home),'') not in ('owner','editor') then raise exception 'FORBIDDEN'; end if;
  if label.status <> 'linked' then raise exception 'INVALID_LABEL'; end if;
  case operation
  when 'public' then
    if not private.has_linked_email() then raise exception 'EMAIL_REQUIRED'; end if;
    update public.qr_labels set is_public = true, public_scope = jsonb_build_object('items',expose_items,'photo',expose_photo) where id = label_id;
  when 'private' then
    update public.qr_labels set is_public = false where id = label_id;
  when 'unlink' then
    update public.qr_labels set status = 'unassigned', is_public = false, revoked_at = null, storage_unit_id = null
      where id = label_id;
  when 'reissue' then
    update public.qr_labels set status = 'revoked', is_public = false, revoked_at = now() where id = label_id;
    insert into public.qr_labels(token_hash,storage_unit_id,status,label_name,batch_id)
      values(replacement_hash,label.storage_unit_id,'linked',label.label_name,label.batch_id) returning id into result;
  else raise exception 'INVALID_LABEL';
  end case;
  return coalesce(result,label_id);
end;
$$;

create function public.link_label(token text, storage uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target_home uuid; result uuid;
begin
  select home_id into target_home from public.storage_units where id = storage;
  perform 1 from public.homes h where h.id = target_home for share;
  if coalesce(public.home_role(target_home),'') not in ('owner','editor') then raise exception 'FORBIDDEN'; end if;
  if token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'INVALID_TOKEN'; end if;
  update public.qr_labels q set storage_unit_id = storage, status = 'linked',
    label_name = (select name from public.storage_units where id = storage)
    where q.token_hash = private.token_hash(token) and q.status = 'unassigned'
    returning q.id into result;
  if result is null then raise exception 'INVALID_LABEL'; end if;
  return result;
end;
$$;

create function public.resolve_label(token text, actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare label public.qr_labels; unit public.storage_units;
begin
  perform set_config('request.jwt.claim.sub', coalesce(actor::text,''), true);
  perform set_config('request.jwt.claims', case when actor is null then '{}' else jsonb_build_object('sub',actor)::text end, true);
  if token !~ '^[A-Za-z0-9_-]{43}$' then return '{"state":"missing"}'; end if;
  select * into label from public.qr_labels where token_hash = private.token_hash(token);
  if not found then return '{"state":"missing"}'; end if;
  if label.status = 'revoked' then return '{"state":"revoked"}'; end if;
  if label.status = 'unassigned' then return jsonb_build_object('state',case when auth.uid() is null then 'login' else 'unassigned' end); end if;
  if public.home_role(label.home_id) is not null then
    return jsonb_build_object('state','private','storage',label.storage_unit_id,'home',label.home_id);
  end if;
  if not label.is_public then return '{"state":"login"}'; end if;
  select * into unit from public.storage_units where id = label.storage_unit_id;
  return jsonb_build_object('state','public','name',unit.name,
    'items',case when label.public_scope->'items' = 'true' then (
      with recursive subtree as (
        select unit.id id union all select u.id from public.storage_units u join subtree s on u.parent_id = s.id
      ) select coalesce(jsonb_agg(jsonb_build_object('name',i.name,'quantity',i.quantity) order by i.name),'[]')
        from public.items i join subtree s on s.id = i.storage_unit_id
    ) end,
    'photo',case when label.public_scope->'photo' = 'true' then
      (select object_path from public.photos where id = unit.photo_id and home_id = label.home_id) end);
end;
$$;

create function public.make_invitation(target_home uuid, hash text, invite_role text, target_project uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invite_id uuid;
begin
  if public.home_role(target_home) is distinct from 'owner' then raise exception 'FORBIDDEN'; end if;
  if not private.has_linked_email() then raise exception 'EMAIL_REQUIRED'; end if;
  if target_project is not null and not exists(
    select 1 from public.projects p where p.id = target_project and p.home_id = target_home
      and p.professional_id = auth.uid() and p.status = 'completed'
  ) then raise exception 'INVALID_PROJECT'; end if;
  insert into public.invitations(home_id,project_id,invited_by,token_hash,invitation_type,role,expires_at)
    values(target_home,target_project,auth.uid(),hash,case when target_project is null then 'member' else 'handoff' end,
      invite_role,now()+interval '7 days') returning id into invite_id;
  return invite_id;
end;
$$;

create function public.revoke_invitation(invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare target_home uuid;
begin
  select home_id into target_home from public.invitations where id = invite_id;
  if public.home_role(target_home) is distinct from 'owner' then raise exception 'FORBIDDEN'; end if;
  update public.invitations set revoked_at = now()
    where id = invite_id and accepted_at is null and revoked_at is null;
end;
$$;

create function public.preview_invitation(token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('type',i.invitation_type,'home',h.name,'title',p.title,'role',i.role,
    'rooms',case when i.invitation_type='handoff' then
      (select count(*) from public.rooms r where r.home_id=h.id and r.room_type<>'unplaced') end,
    'storage',case when i.invitation_type='handoff' then
      (select count(*) from public.storage_units u where u.home_id=h.id and u.parent_id is null) end,
    'items',case when i.invitation_type='handoff' then
      (select count(*) from public.items x where x.home_id=h.id) end)
  from public.invitations i join public.homes h on h.id=i.home_id
    left join public.projects p on p.id=i.project_id
  where token ~ '^[A-Za-z0-9_-]{43}$' and i.token_hash=private.token_hash(token)
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    and h.owner_id = i.invited_by;
$$;

create function public.accept_invitation(token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invite public.invitations; owner uuid;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  if not private.has_linked_email() then raise exception 'EMAIL_REQUIRED'; end if;
  if token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'INVALID_INVITATION'; end if;
  update public.invitations set accepted_at = now(), accepted_by = auth.uid()
    where token_hash = private.token_hash(token) and invitation_type = 'member'
      and accepted_at is null and revoked_at is null and expires_at > now()
    returning * into invite;
  if not found then raise exception 'INVALID_INVITATION'; end if;
  select owner_id into owner from public.homes where id = invite.home_id for share;
  if owner is distinct from invite.invited_by or owner = auth.uid() then raise exception 'INVALID_INVITATION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('quota:' || owner,0));
  if public.home_role(invite.home_id) is null then
    insert into public.home_members(home_id,user_id,role) values(invite.home_id,auth.uid(),invite.role);
  end if;
  return invite.home_id;
end;
$$;

revoke execute on function public.resolve_label(text,uuid) from public,anon,authenticated;
grant execute on function public.resolve_label(text,uuid) to service_role;
revoke execute on function public.create_label(uuid,text,text), public.change_label(uuid,text,boolean,boolean,text),
  public.link_label(text,uuid), public.make_invitation(uuid,text,text,uuid),
  public.revoke_invitation(uuid), public.preview_invitation(text), public.accept_invitation(text) from public,anon;
grant execute on function public.create_label(uuid,text,text), public.change_label(uuid,text,boolean,boolean,text),
  public.link_label(text,uuid), public.make_invitation(uuid,text,text,uuid),
  public.revoke_invitation(uuid), public.preview_invitation(text), public.accept_invitation(text) to authenticated;
grant execute on function public.preview_invitation(text) to anon;
commit;
