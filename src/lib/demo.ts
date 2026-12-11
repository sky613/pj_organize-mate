import type { DataAdapter } from './adapter';
import { homeSchema, id, initialViewport, itemSchema, roomTemplates, storagePath, storageSchema } from './model';
import type { Floor, Home, HomeData, Item, ItemInput, Layout, Photo, Room, Storage, StorageInput } from './model';
import { downloadArchive } from './export';

const key = 'organize-mate-demo-v1';
const seedId = (value: number) => '00000000-0000-4000-8000-' + String(value).padStart(12,'0');
const seedHome: Home = {id:seedId(1),name:'우리 가족의 집',role:'owner',home_type:'apartment',owner_id:seedId(2)};
const demoDate = '2026-12-10T01:00:00Z';
type State = { homes: Home[]; data: Record<string,HomeData>; displayName: string };
const empty = (): HomeData => ({floors:[],rooms:[],storage:[],items:[],photos:[]});

function floor(home: string, name: string, number: number, floorId = id()): Floor {
  return {id:floorId,home_id:home,name,floor_number:number,sort_order:number,version:0,viewport:initialViewport};
}
function unplaced(level: Floor, roomId = id()): Room {
  return {id:roomId,floor_id:level.id,home_id:level.home_id,name:'미배치',room_type:'unplaced',color:'#E9E4DA',geometry:{x:0,y:0,w:1,h:1,rotation:0}};
}
function seed(): State {
  const first = floor(seedHome.id,'1층',1,seedId(11));
  const second = floor(seedHome.id,'2층',2,seedId(12));
  const rooms: Room[] = roomTemplates.map((r,index) => ({
    ...r,id:seedId(20+index),home_id:seedHome.id,floor_id:first.id,room_type:'room',
  }));
  for (const [index,name] of ['드레스룸','서재','창고'].entries()) {
    rooms.push({id:seedId(30+index),home_id:seedHome.id,floor_id:second.id,name,room_type:'room',
      color:['#E9E4DA','#DCE7D9','#E8E3D8'][index],geometry:{x:32+index*158,y:50,w:148,h:235,rotation:0}});
  }
  rooms.push(unplaced(first,seedId(40)),unplaced(second,seedId(41)));
  const storage: Storage[] = [
    {name:'거실 수납장',room:20,x:52,y:163,w:113,h:43,type:'cabinet'},
    {name:'주방 팬트리',room:21,x:329,y:78,w:136,h:40,type:'pantry'},
    {name:'침실 서랍장',room:22,x:329,y:230,w:124,h:42,type:'drawer'},
    {name:'현관 신발장',room:23,x:51,y:275,w:120,h:40,type:'cabinet'},
    {name:'옷장',room:30,x:45,y:155,w:112,h:45,type:'cabinet'},
    {name:'서재 선반',room:31,x:209,y:155,w:110,h:45,type:'cabinet'},
  ].map(({name,room,x,y,w,h,type},index) => ({id:seedId(50+index),home_id:seedHome.id,room_id:seedId(room),name,
    storage_type:type,geometry:{x,y,w,h,rotation:0},region:null,parent_id:null,photo_id:null,memo:'',
    sort_order:0,updated_at:demoDate}));
  const sample = [['보드게임','가족과 함께'],['상비약','생활'],['파스타','식료품'],['여권','문서'],['손전등','생활'],['겨울 코트','의류'],['충전기','전자기기'],['책갈피','문구']];
  const items: Item[] = sample.map(([name,category],idx) => ({
    id:seedId(70+idx),home_id:seedHome.id,storage_unit_id:seedId([50,50,51,52,53,54,55,55][idx]),
    name,category,quantity:1,tags:[],memo:'',photo_id:null,purchase_date:null,expiration_date:null,
  }));
  return {homes:[seedHome],data:{[seedHome.id]:{floors:[first,second],rooms,storage,items,photos:[]}},displayName:'정리 메이트'};
}

function moveChildren(data:HomeData,unit:Storage) {
  const pending=[unit.id];
  while(pending.length) {
    const parent=pending.pop();
    for(const child of data.storage) {
      if(child.parent_id!==parent)continue;
      child.room_id=unit.room_id;
      pending.push(child.id);
    }
  }
}

export class DemoAdapter implements DataAdapter {
  readonly mode = 'demo';
  private memory = seed();
  private memoryOnly = false;

  private read() {
    if (this.memoryOnly) return this.memory;
    try {
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) as State : this.memory;
    } catch { return this.memory; }
  }

  private write(state: State) {
    this.memory = state;
    try { localStorage.setItem(key,JSON.stringify(state)); this.memoryOnly = false; }
    catch { this.memoryOnly = true; }
  }

  async listHomes() { return this.read().homes; }
  async getHome(homeId: string) {
    const data = this.read().data[homeId];
    if (!data) throw new Error('FORBIDDEN');
    return data;
  }

  async createHome(input: Parameters<DataAdapter['createHome']>[0]) {
    const values = homeSchema.parse(input);
    const state = this.read();
    const homeId = id();
    state.homes.push({id:homeId,name:values.name,home_type:values.type,owner_id:seedHome.owner_id,role:'owner'});
    const data = empty();
    for (let number=1; number<=values.floors; number++) {
      const level = floor(homeId,number+'층',number);
      data.floors.push(level);
      data.rooms.push(unplaced(level));
      if (number === 1) data.rooms.push(...roomTemplates.map(r => ({...r,id:id(),home_id:homeId,floor_id:level.id,room_type:'room'})));
    }
    state.data[homeId] = data;
    this.write(state);
    return homeId;
  }

  async addFloor(homeId: string, name: string, number: number) {
    const state = this.read();
    const data = state.data[homeId];
    if (data.floors.some(entry => entry.floor_number === number)) throw new Error('DUPLICATE_FLOOR');
    const level = floor(homeId,name,number);
    data.floors.push(level);
    data.rooms.push(unplaced(level));
    this.write(state);
    return level;
  }

  async saveLayout(layout: Layout) {
    const state = this.read();
    const data = state.data[layout.floor.home_id];
    const level = data.floors.find(f => f.id === layout.floor.id);
    if (!level || level.version !== layout.floor.version) throw new Error('LAYOUT_CONFLICT');
    const removed = new Set(layout.removedStorage);
    for (let step=0; step<6; step++) {
      for (const unit of data.storage) if (unit.parent_id && removed.has(unit.parent_id)) removed.add(unit.id);
    }
    data.storage = data.storage.filter(unit => !removed.has(unit.id));
    data.items = data.items.filter(item => !removed.has(item.storage_unit_id));
    if (data.storage.some(unit => layout.removedRooms.includes(unit.room_id))) throw new Error('ROOM_NOT_EMPTY');
    data.rooms = data.rooms.filter(room => !layout.removedRooms.includes(room.id) && !layout.rooms.some(entry => entry.id === room.id));
    data.rooms.push(...layout.rooms);
    for (const unit of layout.storage) moveChildren(data,unit);
    data.storage = data.storage.filter(unit => !layout.storage.some(entry => entry.id === unit.id));
    data.storage.push(...layout.storage);
    level.version++;
    level.viewport = layout.floor.viewport;
    this.write(state);
    return level.version;
  }

  async saveStorage(input: StorageInput) {
    const value = storageSchema.parse(input);
    const state = this.read();
    const data = Object.values(state.data).find(entry => entry.rooms.some(room => room.id === value.room_id));
    if (!data) throw new Error('FORBIDDEN');
    const room = data.rooms.find(entry => entry.id === value.room_id)!;
    const existing = data.storage.find(entry => entry.id === value.id);
    const updated_at = new Date().toISOString();
    const unit: Storage = {
      ...existing,id:value.id,home_id:room.home_id,name:value.name,room_id:room.id,memo:value.memo,photo_id:value.photo_id,
      region:null,parent_id:null,storage_type:existing?.storage_type ?? 'cabinet',sort_order:0,
      geometry:existing?.room_id === room.id ? existing.geometry : null,updated_at,
    };
    data.storage = data.storage.filter(entry => entry.id !== unit.id).concat(unit);
    moveChildren(data,unit);
    if (value.regions) {
      const keep = new Set(value.regions.map(entry => entry.id));
      const removed = data.storage.filter(entry => entry.parent_id === unit.id && entry.region && !keep.has(entry.id));
      const removedIds = new Set(removed.map(entry => entry.id));
      data.storage = data.storage.filter(entry => !removedIds.has(entry.id) && !keep.has(entry.id));
      data.items = data.items.filter(item => !removedIds.has(item.storage_unit_id));
      for (const region of value.regions) {
        data.storage.push({...unit,id:region.id,parent_id:unit.id,name:region.sort_order+'번 칸',region:region.region,
          geometry:null,photo_id:null,sort_order:region.sort_order,memo:'',storage_type:'region'});
        if (region.item) data.items.push({id:id(),home_id:room.home_id,storage_unit_id:region.id,name:region.item,
          quantity:1,category:'',tags:[],memo:'',photo_id:null,purchase_date:null,expiration_date:null});
      }
    }
    this.write(state);
    return unit.id;
  }

  async removeStorage(unitId: string) {
    const state = this.read();
    for (const data of Object.values(state.data)) {
      if (!data.storage.some(unit => unit.id === unitId)) continue;
      const removed = new Set([unitId]);
      for (let step=0; step<6; step++) {
        for (const unit of data.storage) if (unit.parent_id && removed.has(unit.parent_id)) removed.add(unit.id);
      }
      data.storage = data.storage.filter(unit => !removed.has(unit.id));
      data.items = data.items.filter(item => !removed.has(item.storage_unit_id));
    }
    this.write(state);
  }

  async saveItems(inputs: ItemInput[], existingId?: string, photoId?: string | null) {
    const state = this.read();
    for (const input of inputs) {
      const values = itemSchema.parse(input);
      const data = Object.values(state.data).find(entry => entry.storage.some(unit => unit.id === values.storage_unit_id));
      if (!data) throw new Error('FORBIDDEN');
      const unit = data.storage.find(entry => entry.id === values.storage_unit_id)!;
      const original = data.items.find(item => item.id === existingId);
      if (existingId && !original) throw new Error('FORBIDDEN');
      data.items = data.items.filter(item => item.id !== existingId);
      data.items.push({...values,id:existingId ?? id(),home_id:unit.home_id,photo_id:photoId ?? original?.photo_id ?? null});
    }
    this.write(state);
  }
  async removeItem(itemId: string) {
    const state = this.read();
    for (const data of Object.values(state.data)) data.items = data.items.filter(item => item.id !== itemId);
    this.write(state);
  }
  async searchItems(homeId: string, query: string) {
    const data = await this.getHome(homeId);
    const home = this.read().homes.find(entry => entry.id === homeId)!;
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return data.items.filter(item => {
      const unit = data.storage.find(entry => entry.id === item.storage_unit_id);
      return [item.name,item.memo,item.category,...item.tags,unit && storagePath(home,data,unit)]
        .some(value => value && value.toLowerCase().includes(term));
    });
  }

  async uploadPhoto(homeId: string, blob: Blob, width: number, height: number) {
    const state = this.read();
    const url = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    const photoId = id();
    const photo = {id:photoId,width,height,url,object_path:'homes/'+homeId+'/'+photoId+'.webp'};
    state.data[homeId].photos.push(photo);
    this.write(state);
    return photo;
  }
  async removePhoto(photo: Photo) {
    const state = this.read();
    for (const data of Object.values(state.data)) data.photos = data.photos.filter(entry => entry.id !== photo.id);
    this.write(state);
  }
  async profile() { return {display_name:this.read().displayName,is_professional:false,anonymous:true}; }
  async updateProfile(name: string) {
    const state = this.read();
    state.displayName = name;
    this.write(state);
  }
  async linkEmail() { throw new Error('LOGIN_REQUIRED'); }
  async exportData() {
    const state = this.read();
    await downloadArchive(state,Object.values(state.data).flatMap(entry => entry.photos));
  }
  async list<T>(resource: import('./adapter').Feature): Promise<T[]> {
    const customer = {id:seedId(92),name:'김고객',memo:'수납 위치 안내 요청',created_at:demoDate};
    const project = {id:seedId(93),home_id:seedHome.id,customer_id:customer.id,title:'김고객 정리 프로젝트',
      status:'working',scheduled_date:'2026-12-10',created_at:demoDate};
    return (resource==='customers'?[customer]:resource==='projects'?[project]:[]) as T[];
  }
  async run<T>(): Promise<T> { throw new Error('LOGIN_REQUIRED'); }
}
