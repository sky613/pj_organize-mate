begin;

alter table public.storage_units drop constraint storage_units_room_id_fkey;
alter table public.storage_units add foreign key (room_id) references public.rooms(id) on delete no action deferrable initially deferred;

create function public.create_home(home_name text, kind text, floor_count integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target uuid; new_floor uuid; level integer;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  if floor_count not between 1 and 20 or kind not in ('apartment','house','studio','other') then
    raise exception 'INVALID_HOME';
  end if;
  insert into public.homes(name,home_type,owner_id) values (home_name,kind,auth.uid()) returning id into target;
  if public.home_role(target) is distinct from 'owner' then raise exception 'FORBIDDEN'; end if;
  for level in 1..floor_count loop
    insert into public.floors(home_id,name,floor_number,sort_order) values (target,level || '층',level,level) returning id into new_floor;
    if level = 1 then
      insert into public.rooms(floor_id,name,geometry,color) values
        (new_floor,'거실','{"x":30,"y":30,"w":270,"h":220,"rotation":0}','#DCE7D9'),
        (new_floor,'주방','{"x":310,"y":30,"w":190,"h":120,"rotation":0}','#EDE5D6'),
        (new_floor,'침실','{"x":310,"y":160,"w":190,"h":170,"rotation":0}','#E8E3D8'),
        (new_floor,'현관','{"x":30,"y":260,"w":270,"h":70,"rotation":0}','#EAE9DF');
    end if;
  end loop;
  return target;
end;
$$;

create function public.save_floor_layout(
  floor_id uuid, expected_version integer, rooms jsonb, storage_units jsonb,
  removed_rooms uuid[] default '{}', removed_storage uuid[] default '{}', map_viewport jsonb default null
) returns integer
language plpgsql security definer set search_path = '' as $$
declare target_home uuid; revision integer; entry record;
begin
  select f.home_id into target_home from public.floors f where f.id = floor_id;
  perform 1 from public.homes h where h.id = target_home for share;
  select f.home_id into target_home from public.floors f where f.id = floor_id for update;
  if coalesce(public.home_role(target_home),'') not in ('owner','editor') then raise exception 'FORBIDDEN'; end if;
  if map_viewport is not null and (
    jsonb_typeof(map_viewport->'x') is distinct from 'number' or
    jsonb_typeof(map_viewport->'y') is distinct from 'number' or
    jsonb_typeof(map_viewport->'zoom') is distinct from 'number' or
    (map_viewport->>'zoom')::numeric not between 0.5 and 3
  ) then raise exception 'INVALID_VIEWPORT'; end if;
  update public.floors f set version = f.version + 1, viewport = coalesce(map_viewport,f.viewport)
    where f.id = floor_id and f.version = expected_version returning f.version into revision;
  if revision is null then raise exception 'LAYOUT_CONFLICT'; end if;

  delete from public.storage_units u using public.rooms r where u.room_id = r.id
    and r.floor_id = save_floor_layout.floor_id and u.parent_id is null and u.id = any(removed_storage);
  delete from public.rooms r where r.floor_id = save_floor_layout.floor_id
    and r.room_type <> 'unplaced' and r.id = any(removed_rooms);

  for entry in select * from jsonb_to_recordset(rooms) as x(id uuid,name text,geometry jsonb,color text) loop
    update public.rooms r set name = entry.name, geometry = entry.geometry, color = entry.color
      where r.id = entry.id and r.floor_id = save_floor_layout.floor_id and r.room_type <> 'unplaced';
    if not found then
      insert into public.rooms(id,floor_id,name,geometry,color) values (entry.id,floor_id,entry.name,entry.geometry,entry.color);
    end if;
  end loop;
  for entry in select * from jsonb_to_recordset(storage_units) as x(id uuid,room_id uuid,name text,geometry jsonb) loop
    if not exists (select 1 from public.rooms r where r.id = entry.room_id and r.home_id = target_home
      and (entry.geometry is null or (r.floor_id = save_floor_layout.floor_id and r.room_type <> 'unplaced'))) then
      raise exception 'INVALID_MAP_ROOM';
    end if;
    update public.storage_units u set name = entry.name, room_id = entry.room_id, geometry = entry.geometry
      where u.id = entry.id and u.home_id = target_home and u.parent_id is null
      and (u.geometry is null or exists (select 1 from public.rooms current_room
        where current_room.id = u.room_id and current_room.floor_id = save_floor_layout.floor_id));
    if not found then
      insert into public.storage_units(id,room_id,name,geometry) values (entry.id,entry.room_id,entry.name,entry.geometry);
    end if;
  end loop;
  return revision;
end;
$$;

create function public.save_storage(input jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  target uuid := (input->>'id')::uuid;
  room uuid := (input->>'room_id')::uuid;
  target_home uuid;
  existing_home uuid;
  region_entry record;
  region_id uuid;
begin
  select home_id into target_home from public.rooms where id = room;
  perform 1 from public.homes h where h.id = target_home for share;
  if coalesce(public.home_role(target_home),'') not in ('owner','editor') then raise exception 'FORBIDDEN'; end if;
  select home_id into existing_home from public.storage_units where id = target for update;
  if found then
    if existing_home <> target_home then raise exception 'FORBIDDEN'; end if;
    update public.storage_units set name = input->>'name', room_id = room,
      memo = coalesce(input->>'memo',''), photo_id = (input->>'photo_id')::uuid,
      geometry = case when room_id = room then geometry end where id = target and parent_id is null;
    if not found then raise exception 'INVALID_STORAGE'; end if;
  else
    insert into public.storage_units(id,room_id,name,memo,photo_id)
      values (target,room,input->>'name',coalesce(input->>'memo',''),(input->>'photo_id')::uuid);
  end if;

  for region_entry in
    select * from jsonb_to_recordset(coalesce(input->'regions','[]')) as x(id uuid, region jsonb, item text, sort_order integer)
  loop
    if region_entry.region is null then raise exception 'INVALID_REGION'; end if;
    update public.storage_units set region = region_entry.region, sort_order = region_entry.sort_order,
      name = region_entry.sort_order || '번 칸' where id = region_entry.id and parent_id = target;
    if not found then
      insert into public.storage_units(id,room_id,parent_id,name,region,sort_order)
        values (region_entry.id,room,target,region_entry.sort_order || '번 칸',region_entry.region,region_entry.sort_order);
    end if;
    if nullif(btrim(region_entry.item),'') is not null then
      insert into public.items(storage_unit_id,name) values (region_entry.id,btrim(region_entry.item));
    end if;
  end loop;

  if input ? 'regions' then
    delete from public.storage_units u where u.parent_id = target and u.region is not null
      and not exists (select 1 from jsonb_array_elements(input->'regions') e where (e->>'id')::uuid = u.id);
  end if;
  return target;
end;
$$;

create function public.search_items(home uuid, query text) returns setof public.items
language sql stable security invoker set search_path = '' as $$
  select i.* from public.items i join public.storage_units s on s.id = i.storage_unit_id
    join public.rooms r on r.id = s.room_id
  cross join lateral (select '%' || replace(replace(replace(query,'\','\\'),'%','\%'),'_','\_') || '%' as term) q
  where i.home_id = home and public.home_role(home) is not null and length(btrim(query)) between 1 and 100
    and (i.name ilike q.term or i.memo ilike q.term or private.tags_text(i.tags) ilike q.term
      or i.category ilike q.term or s.name ilike q.term or r.name ilike q.term
      or exists (with recursive parents as (
        select p.id,p.parent_id,p.name from public.storage_units p where p.id = s.parent_id
        union all select p.id,p.parent_id,p.name from public.storage_units p join parents a on p.id = a.parent_id
      ) select 1 from parents where name ilike q.term))
  order by i.name, i.id;
$$;
grant execute on function private.tags_text(text[]) to authenticated;
revoke execute on function public.create_home(text,text,integer),
  public.save_floor_layout(uuid,integer,jsonb,jsonb,uuid[],uuid[],jsonb),
  public.save_storage(jsonb), public.search_items(uuid,text) from public, anon;
grant execute on function public.create_home(text,text,integer),
  public.save_floor_layout(uuid,integer,jsonb,jsonb,uuid[],uuid[],jsonb),
  public.save_storage(jsonb), public.search_items(uuid,text) to authenticated;

commit;
