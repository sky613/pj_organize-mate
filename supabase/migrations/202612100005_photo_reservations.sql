begin;

create function public.reserve_photo(
  actor uuid,photo_id uuid,target_home uuid,target_project uuid,photo_kind text,
  pixel_width integer,pixel_height integer,bytes integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claim.sub', actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',actor)::text, true);
  perform 1 from public.homes where id=target_home for share;
  perform pg_advisory_xact_lock(hashtextextended('account:' || h.owner_id,0)) from public.homes h where h.id=target_home;
  if exists (select 1 from private.account_deletions d join public.homes h on h.owner_id=d.user_id where h.id=target_home) then
    raise exception 'ACCOUNT_DELETING';
  end if;
  if coalesce(public.home_role(target_home),'') not in ('owner','editor') then raise exception 'FORBIDDEN'; end if;
  if target_project is not null and not exists (
    select 1 from public.projects where id=target_project and home_id=target_home
  ) then raise exception 'FORBIDDEN'; end if;
  insert into public.photos(id,home_id,project_id,kind,width,height,byte_size)
  values (photo_id,target_home,target_project,photo_kind,pixel_width,pixel_height,bytes);
  return photo_id;
end;
$$;
revoke execute on function public.reserve_photo(uuid,uuid,uuid,uuid,text,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.reserve_photo(uuid,uuid,uuid,uuid,text,integer,integer,integer) to service_role;

create function public.register_qr_batch(batch uuid,creator uuid,hashes text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if cardinality(hashes) not between 1 and 1000 or creator is null then raise exception 'INVALID_BATCH'; end if;
  insert into public.qr_batches(id,quantity,created_by) values(batch,cardinality(hashes),creator);
  insert into public.qr_labels(batch_id,token_hash) select batch,unnest(hashes);
end;
$$;
revoke execute on function public.register_qr_batch(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.register_qr_batch(uuid,uuid,text[]) to service_role;

create function public.prepare_account_deletion(actor uuid) returns setof uuid
language plpgsql security definer set search_path = '' as $$
begin
  if actor is null then raise exception 'LOGIN_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account:' || actor,0));
  insert into private.account_deletions(user_id) values(actor) on conflict do nothing;
  return query select id from public.homes where owner_id=actor;
end;
$$;
revoke execute on function public.prepare_account_deletion(uuid) from public,anon,authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;

create function private.revoke_storage_labels() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.qr_labels set status='revoked',is_public=false,revoked_at=now(),storage_unit_id=null
  where storage_unit_id=old.id and exists(select 1 from public.homes where id=old.home_id);
  return old;
end;
$$;
revoke execute on function private.revoke_storage_labels() from public,anon,authenticated;
create trigger revoke_storage_labels before delete on public.storage_units
for each row execute function private.revoke_storage_labels();

commit;
