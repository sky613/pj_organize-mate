begin;

create function public.enable_professional() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_linked_email() then raise exception 'EMAIL_REQUIRED'; end if;
  update public.profiles set is_professional = true where id = auth.uid();
end;
$$;

create function private.is_professional() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_linked_email() and exists(select 1 from public.profiles where id = auth.uid() and is_professional);
$$;
revoke execute on function private.is_professional() from public,anon,authenticated;

create function public.create_customer(customer_name text, contact_text text, note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare secret text; payload bytea; customer uuid;
begin
  if not private.is_professional() then raise exception 'FORBIDDEN'; end if;
  if length(coalesce(contact_text,'')) > 200 or length(coalesce(note,'')) > 4000 then raise exception 'INVALID_CUSTOMER'; end if;
  if nullif(btrim(contact_text),'') is not null then
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'organize_mate_contact_key' limit 1;
    if nullif(secret,'') is null then raise exception 'CONTACT_KEY_MISSING'; end if;
    payload := extensions.pgp_sym_encrypt(btrim(contact_text),secret,'cipher-algo=aes256');
  end if;
  insert into public.customers(professional_id,name,contact,memo) values(auth.uid(),customer_name,payload,coalesce(note,''))
    returning id into customer;
  return customer;
end;
$$;

alter table public.projects add column memo text not null default '' check (length(memo) <= 4000);
revoke select on public.projects from authenticated;
grant select(id,professional_id,customer_id,home_id,title,status,scheduled_date,completed_at,handed_over_at,created_at)
 on public.projects to authenticated;

create function public.project_memo(project uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.memo from public.projects p where p.id = project and public.home_role(p.home_id) is not null;
$$;

create function public.create_project(customer uuid, project_title text, scheduled date, request_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target_home uuid; project uuid; balance bigint; request_id text := 'reserve:' || request_key;
begin
  if not private.is_professional() then raise exception 'FORBIDDEN'; end if;
  if request_key is null then raise exception 'INVALID_REQUEST'; end if;
  perform pg_advisory_xact_lock(hashtextextended('credits:' || auth.uid(),0));
  select project_id into project from public.project_credits where user_id=auth.uid() and idempotency_key=request_id;
  if found then return project; end if;
  if not exists(select 1 from public.customers where id=customer and professional_id=auth.uid()) then raise exception 'FORBIDDEN'; end if;
  select coalesce(sum(amount),0) into balance from public.project_credits where user_id=auth.uid();
  if balance < 1 then raise exception 'NO_PROJECT_CREDITS'; end if;
  target_home := public.create_home(project_title,'other',1);
  insert into public.projects(professional_id,customer_id,home_id,title,scheduled_date)
    values(auth.uid(),customer,target_home,project_title,scheduled) returning id into project;
  insert into public.project_credits(user_id,project_id,transaction_type,amount,idempotency_key)
    values(auth.uid(),project,'reserve',-1,request_id);
  return project;
end;
$$;

create function public.update_project(project uuid, next_status text, note text) returns void
language plpgsql security definer set search_path = '' as $$
declare row_project public.projects;
begin
  select * into row_project from public.projects where id=project for update;
  if row_project.professional_id is distinct from auth.uid() or public.home_role(row_project.home_id) is distinct from 'owner' then
    raise exception 'FORBIDDEN';
  end if;
  if row_project.status in ('handed_over','archived') or next_status not in ('preparing','working','reviewing','completed') then
    raise exception 'INVALID_PROJECT';
  end if;
  update public.projects set memo=note,status=next_status,
    completed_at=case when next_status='completed' then coalesce(completed_at,now()) else null end
    where id=project;
end;
$$;

create function public.cancel_project(project uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare row_project public.projects;
begin
  select * into row_project from public.projects where id=project for update;
  if row_project.professional_id is distinct from auth.uid() or public.home_role(row_project.home_id) is distinct from 'owner' then
    raise exception 'FORBIDDEN';
  end if;
  if row_project.status='handed_over' then raise exception 'INVALID_PROJECT'; end if;
  if row_project.status='archived' then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('credits:' || auth.uid(),0));
  insert into public.project_credits(user_id,project_id,transaction_type,amount,idempotency_key)
    values(auth.uid(),project,'release',1,'cancel:' || project) on conflict(user_id,idempotency_key) do nothing;
  update public.projects set status='archived' where id=project;
end;
$$;

create function public.accept_handoff(token text, allow_pro_viewer boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invite public.invitations; job public.projects; owner uuid; member_capacity bigint;
begin
  if not private.has_linked_email() then raise exception 'EMAIL_REQUIRED'; end if;
  if token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'INVALID_INVITATION'; end if;
  update public.invitations set accepted_at=now(),accepted_by=auth.uid()
    where token_hash=private.token_hash(token) and invitation_type='handoff'
      and accepted_at is null and revoked_at is null and expires_at > now()
    returning * into invite;
  if not found then raise exception 'INVALID_INVITATION'; end if;
  select * into job from public.projects where id=invite.project_id for update;
  select owner_id into owner from public.homes where id=invite.home_id for update;
  if owner is distinct from invite.invited_by or owner=auth.uid() or job.professional_id is distinct from owner
      or job.status is distinct from 'completed' or job.home_id is distinct from invite.home_id then
    raise exception 'INVALID_INVITATION';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('credits:' || owner,0));
  perform pg_advisory_xact_lock(hashtextextended('account:' || least(owner,auth.uid()),0));
  perform pg_advisory_xact_lock(hashtextextended('account:' || greatest(owner,auth.uid()),0));
  if exists(select 1 from private.account_deletions where user_id in (owner,auth.uid())) then
    raise exception 'ACCOUNT_DELETING';
  end if;
  if not exists(select 1 from public.project_credits where project_id=job.id and user_id=owner and transaction_type='reserve') then
    raise exception 'NO_PROJECT_CREDITS';
  end if;
  insert into public.project_credits(user_id,project_id,transaction_type,amount,idempotency_key)
    values(owner,job.id,'consume',0,'handoff:' || job.id);
  update public.homes set owner_id=auth.uid(),version=version+1 where id=invite.home_id;
  delete from public.home_members where home_id=invite.home_id and user_id in (owner,auth.uid());
  insert into public.entitlements(user_id,plan_id,home_id,source)
    select auth.uid(),id,invite.home_id,'handoff' from public.plans where code='handoff_ext';
  if allow_pro_viewer then
    insert into public.home_members(home_id,user_id,role) values(invite.home_id,owner,'viewer');
  end if;
  update public.reports set share_revoked_at=now() where home_id=invite.home_id and share_token_hash is not null;
  update public.qr_labels set is_public=false where home_id=invite.home_id and is_public;
  update public.projects set status='handed_over',handed_over_at=now(),handed_over_to=auth.uid() where id=job.id;
  insert into public.activity_logs(user_id,home_id,action,entity_type,entity_id)
    values(auth.uid(),invite.home_id,'handoff','project',job.id);
  return invite.home_id;
end;
$$;

create function public.share_report(report uuid, hash text, include_photos boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare target_home uuid;
begin
  select r.home_id into target_home from public.reports r where id=report;
  perform 1 from public.homes h where h.id=target_home for share;
  if public.home_role(target_home) is distinct from 'owner' then raise exception 'FORBIDDEN'; end if;
  if not private.has_linked_email() then raise exception 'EMAIL_REQUIRED'; end if;
  update public.reports set share_token_hash=coalesce(hash,share_token_hash),
    share_scope=jsonb_build_object('photo',include_photos),
    share_revoked_at=case when hash is null then now() else null end where id=report;
end;
$$;

create function public.public_report(report uuid, token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title',r.title,'report_data',r.report_data,
    'photos',case when r.share_scope->'photo'='true' then (
      select coalesce(jsonb_agg(jsonb_build_object('kind',p.kind,'path',p.object_path) order by p.created_at),'[]')
      from public.photos p where p.project_id=r.project_id and p.home_id=r.home_id and p.kind in ('before','after')
    ) end)
  from public.reports r where r.id=report and token ~ '^[A-Za-z0-9_-]{43}$'
    and r.share_token_hash=private.token_hash(token) and r.share_revoked_at is null;
$$;

revoke execute on function public.enable_professional(), public.create_customer(text,text,text), public.project_memo(uuid),
  public.create_project(uuid,text,date,uuid),public.update_project(uuid,text,text),public.cancel_project(uuid),
  public.accept_handoff(text,boolean),public.share_report(uuid,text,boolean),public.public_report(uuid,text) from public,anon;
grant execute on function public.enable_professional(),public.create_customer(text,text,text),public.project_memo(uuid),
  public.create_project(uuid,text,date,uuid),public.update_project(uuid,text,text),public.cancel_project(uuid),
  public.accept_handoff(text,boolean),public.share_report(uuid,text,boolean),public.public_report(uuid,text) to authenticated;
grant execute on function public.public_report(uuid,text) to anon;
commit;
