import type { DataAdapter, Feature } from './adapter';
import { downloadArchive } from './export';
import { homeSchema, itemSchema, storageSchema } from './model';
import type { Floor, Home, HomeData, Item, ItemInput, Layout, Photo, Profile, Role, Room, Storage, StorageInput } from './model';
import { browserSupabase } from './supabase';

function unwrap<T>(response: {data:T;error:unknown}): T {
  if (response.error) throw response.error;
  return response.data;
}

async function readPages<T>(read:(from:number,to:number)=>PromiseLike<{data:T[] | null;error:unknown}>):Promise<T[]> {
  const rows:T[]=[];
  const size=100;
  for(let offset=0;;offset+=size) {
    const page=unwrap(await read(offset,offset+size-1))??[];
    rows.push(...page);
    if(page.length<size)return rows;
  }
}

export class SupabaseAdapter implements DataAdapter {
  readonly mode = 'live';
  private get client() { return browserSupabase(); }

  async listHomes() {
    const homes = unwrap(await this.client.from('homes').select('id,name,home_type,owner_id').order('created_at')) as Omit<Home,'role'>[];
    return Promise.all(homes.map(async home => ({...home,role:unwrap(await this.client.rpc('home_role',{target_home:home.id})) as Role})));
  }
  async getHome(id: string): Promise<HomeData> {
    const db = this.client;
    const [floors,rooms,storage,items,photoRows] = await Promise.all([
      readPages<Floor>((from,to)=>db.from('floors').select('*').eq('home_id',id).order('sort_order').order('id').range(from,to)),
      readPages<Room>((from,to)=>db.from('rooms').select('*').eq('home_id',id).order('id').range(from,to)),
      readPages<Storage>((from,to)=>db.from('storage_units').select('*').eq('home_id',id).order('sort_order').order('id').range(from,to)),
      readPages<Item>((from,to)=>db.from('items').select('*').eq('home_id',id).order('name').order('id').range(from,to)),
      readPages<Photo>((from,to)=>db.from('photos').select('id,object_path,width,height,project_id,kind').eq('home_id',id).order('id').range(from,to)),
    ]);
    const urls=new Map<string,string>();
    for(let offset=0;offset<photoRows.length;offset+=100) {
      const batch=photoRows.slice(offset,offset+100).map(photo=>photo.object_path);
      const signed=unwrap(await db.storage.from('home-photos').createSignedUrls(batch,3600));
      for(const entry of signed??[]) if(entry.path&&entry.signedUrl)urls.set(entry.path,entry.signedUrl);
    }
    return {floors,rooms,storage,items,photos:photoRows.map(photo=>({...photo,url:urls.get(photo.object_path)}))};
  }

  async createHome(input: Parameters<DataAdapter['createHome']>[0]) {
    const {name,type,floors} = homeSchema.parse(input);
    return unwrap(await this.client.rpc('create_home',{home_name:name,kind:type,floor_count:floors})) as string;
  }
  async addFloor(homeId: string,name: string,floorNumber: number) {
    return unwrap(await this.client.from('floors').insert({
      home_id:homeId,name,floor_number:floorNumber,sort_order:floorNumber,
    }).select().single()) as Floor;
  }
  async saveLayout(layout: Layout) {
    return unwrap(await this.client.rpc('save_floor_layout',{
      floor_id:layout.floor.id,expected_version:layout.floor.version,map_viewport:layout.floor.viewport,
      rooms:layout.rooms,storage_units:layout.storage,removed_rooms:layout.removedRooms,removed_storage:layout.removedStorage,
    })) as number;
  }
  async saveStorage(input: StorageInput) {
    return unwrap(await this.client.rpc('save_storage',{input:storageSchema.parse(input)})) as string;
  }
  async removeStorage(id: string) {
    unwrap(await this.client.from('storage_units').delete().eq('id',id).select('id').single());
  }
  async saveItems(inputs: ItemInput[], existingId?: string, photoId?: string | null) {
    const rows = inputs.map(input => ({...itemSchema.parse(input),...(photoId===undefined?{}:{photo_id:photoId})}));
    if (existingId) unwrap(await this.client.from('items').update(rows[0]).eq('id',existingId).select('id').single());
    else unwrap(await this.client.from('items').insert(rows));
  }
  async removeItem(id: string) {
    unwrap(await this.client.from('items').delete().eq('id',id).select('id').single());
  }
  async searchItems(homeId: string, query: string) {
    if (!query.trim()) return [];
    return readPages<Item>((from,to)=>this.client.rpc('search_items',{home:homeId,query:query.trim().slice(0,100)}).order('name').order('id').range(from,to));
  }
  async uploadPhoto(homeId: string, blob: Blob, width: number, height: number, kind = 'storage', projectId?: string) {
    const form = new FormData();
    form.set('homeId',homeId);
    form.set('width',String(width));
    form.set('height',String(height));
    form.set('kind',kind);
    if (projectId) form.set('projectId',projectId);
    form.set('photo',blob,'photo.webp');
    const response = await fetch('/api/photos',{method:'POST',body:form});
    const value = await response.json();
    if (!response.ok) throw new Error(value.code);
    return value as Photo;
  }
  async removePhoto(photo: Photo) {
    const result=await fetch('/api/photos?id='+encodeURIComponent(photo.id),{method:'DELETE'});
    if (!result.ok) throw new Error((await result.json()).code);
  }
  async profile(): Promise<Profile> {
    const auth = await this.client.auth.getUser();
    if (auth.error) throw auth.error;
    const {user} = auth.data;
    if (!user) throw new Error('LOGIN_REQUIRED');
    const profile = unwrap(await this.client.from('profiles').select('display_name,is_professional').eq('id',user.id).single());
    if (!profile) throw new Error('LOGIN_REQUIRED');
    return {display_name:profile.display_name,is_professional:profile.is_professional,email:user.email,anonymous:Boolean(user.is_anonymous)};
  }
  async updateProfile(name: string) {
    const auth = await this.client.auth.getUser();
    if (auth.error) throw auth.error;
    const {user} = auth.data;
    if (!user) throw new Error('LOGIN_REQUIRED');
    unwrap(await this.client.from('profiles').update({display_name:name}).eq('id',user.id));
  }
  async linkEmail(email: string, redirect: string) {
    const {error} = await this.client.auth.updateUser({email},{emailRedirectTo:redirect});
    if (error) throw error;
  }
  async exportData() {
    const homes = await this.listHomes();
    const db=this.client;
    const [profile,customers,projects,credits,household]=await Promise.all([
      this.profile(),this.list('customers'),this.list('projects'),this.list('credits'),
      Promise.all(homes.map(async home=>{
        const [data,labels,members,invitations,reports,activity]=await Promise.all([
          this.getHome(home.id),this.list('labels',home.id),this.list('members',home.id),this.list('invitations',home.id),
          readPages((from,to)=>db.from('reports').select('id,project_id,title,report_data,share_scope,share_revoked_at,created_at,updated_at').eq('home_id',home.id).order('id').range(from,to)),
          readPages((from,to)=>db.from('activity_logs').select('*').eq('home_id',home.id).order('id').range(from,to)),
        ]);
        return [home.id,{...data,labels,members,invitations,reports,activity}] as const;
      })),
    ]);
    const data=Object.fromEntries(household);
    await downloadArchive({profile,homes,data,customers,projects,credits},Object.values(data).flatMap(entry=>entry.photos));
  }
  async list<T>(resource: Feature, key?: string): Promise<T[]> {
    const db = this.client;
    switch (resource) {
      case 'labels':return unwrap(await db.from('qr_labels').select('id,storage_unit_id,status,is_public,public_scope,label_name,created_at').eq('home_id',key!).order('created_at')) as T[];
      case 'members':return unwrap(await db.from('home_members').select('id,user_id,role').eq('home_id',key!)) as T[];
      case 'invitations':return unwrap(await db.from('invitations').select('id,role,expires_at,accepted_at,revoked_at').eq('home_id',key!).eq('invitation_type','member')) as T[];
      case 'customers':return unwrap(await db.from('customers').select('id,name,memo,created_at').order('created_at',{ascending:false})) as T[];
      case 'projects':return unwrap(await db.from('projects').select('id,home_id,customer_id,title,status,scheduled_date,completed_at,handed_over_at,created_at').order('created_at',{ascending:false})) as T[];
      case 'credits':return unwrap(await db.from('project_credits').select('id,transaction_type,amount,source,idempotency_key,created_at').order('created_at',{ascending:false})) as T[];
      case 'reports':return unwrap(await db.from('reports').select('id,title').eq('project_id',key!)) as T[];
    }
  }
  async run<T>(action: string, input: Record<string,unknown> = {}): Promise<T> {
    if (action==='remove_member') return unwrap(await this.client.from('home_members').delete().eq('id',String(input.id)).select('id').single()) as T;
    if (action==='edit_member') return unwrap(await this.client.from('home_members').update({role:input.role}).eq('id',String(input.id)).select('id').single()) as T;
    if (action==='create_report') return unwrap(await this.client.from('reports').insert(input).select('id').single()) as T;
    if (action==='delete_account') {
      const result=await fetch('/api/account',{method:'DELETE'});
      if (!result.ok) throw new Error((await result.json()).code);
      await this.client.auth.signOut({scope:'local'});
      return undefined as T;
    }
    return unwrap(await this.client.rpc(action,input)) as T;
  }
}
