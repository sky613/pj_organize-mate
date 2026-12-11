'use client';

import { useEffect,useRef,useState } from 'react';
import Link from 'next/link';
import { useRouter,useSearchParams } from 'next/navigation';
import { Archive, ArrowRight, Camera, Clock, Copy, Grip, ImagePlus, MapPin, PencilLine, Plus, QrCode, Trash2 } from 'lucide-react';
import type { Home, HomeData, Item, ItemInput, Photo, Rect, RegionDraft, Storage } from '@/lib/model';
import { dateLabel,errorMessage,id,itemSchema,storagePath,storageSchema } from '@/lib/model';
import { preparePhoto } from '@/lib/image';
import { useAdapter,useRefresh } from './state';
import { Button,Confirm,Dialog,Empty,ErrorLine,Field,PageTitle,useUnsaved } from './ui';

type Context={home:Home;data:HomeData};
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
const emptyItem=(unit:string,name:string):ItemInput=>({
  name,storage_unit_id:unit,quantity:1,category:'',tags:[],memo:'',purchase_date:null,expiration_date:null,
});

export function StorageForm({home,data,unit}:Context & {unit?:Storage}) {
  const adapter=useAdapter();
  const refresh=useRefresh();
  const router=useRouter();
  const params=useSearchParams();
  const [unitId]=useState(()=>unit?.id??id());
  const [name,setName]=useState(unit?.name??'');
  const [room,setRoom]=useState(unit?.room_id??data.rooms.find(r=>r.room_type==='unplaced')?.id??'');
  const [memo,setMemo]=useState(unit?.memo??'');
  const [regions,setRegions]=useState<RegionDraft[]>(()=>data.storage
    .filter(row=>row.parent_id===unit?.id&&row.region)
    .sort((a,b)=>a.sort_order-b.sort_order)
    .map(row=>({id:row.id,region:row.region!,sort_order:row.sort_order,item:''})));
  const [staged,setStaged]=useState<Awaited<ReturnType<typeof preparePhoto>>>();
  const [preview,setPreview]=useState('');
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [processing,setProcessing]=useState(false);
  const [error,setError]=useState('');
  const original=data.photos.find(row=>row.id===unit?.photo_id);
  const projectId=params.get('project') ?? undefined;
  const query='?home='+home.id+(projectId?'&project='+projectId:'');
  useUnsaved(dirty);
  useEffect(()=>{
    if(!staged){setPreview('');return;}
    const url=URL.createObjectURL(staged.blob);
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[staged]);

  async function selectPhoto(file?:File) {
    if (!file) return;
    setError('');setProcessing(true);
    try {setStaged(await preparePhoto(file));setDirty(true);}
    catch (err) {setError(errorMessage(err));}
    finally {setProcessing(false);}
  }
  async function save(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();setError('');setBusy(true);
    const next=event.nativeEvent instanceof SubmitEvent && event.nativeEvent.submitter?.getAttribute('value')==='next';
    let uploaded:Photo|undefined;
    let saved=false;
    try {
      const input=storageSchema.parse({id:unitId,room_id:room,name,memo,photo_id:unit?.photo_id??null,
        regions:regions.map((entry,index)=>({...entry,sort_order:index+1}))});
      if (staged) uploaded=await adapter.uploadPhoto(home.id,staged.blob,staged.width,staged.height,'storage',projectId);
      await adapter.saveStorage({...input,photo_id:uploaded?.id??input.photo_id});
      saved=true;
      setDirty(false);
      await refresh();
      if (next) {
        setName('');setMemo('');setRegions([]);setStaged(undefined);
        window.location.assign('/storage/new'+query);
      } else router.push('/storage/'+unitId+query);
    } catch (err) {
      if (uploaded&&!saved) await adapter.removePhoto(uploaded).catch(()=>undefined);
      setError(errorMessage(err));
    } finally {setBusy(false);}
  }
  return <>
    <PageTitle title={unit?'수납 공간 수정':'사진으로 수납 등록'} description="사진 위에 칸을 표시하면 물건 위치를 쉽게 찾을 수 있어요."/>
    <form className="panel form-panel stack" onSubmit={save} onChange={()=>setDirty(true)}>
      <div className="upload-row">
        <label className="button"><Camera size={19}/> 카메라<input aria-label="카메라로 촬영" className="sr-only" type="file" accept="image/*" capture="environment" onChange={event=>void selectPhoto(event.target.files?.[0])}/></label>
        <label className="button"><ImagePlus size={19}/> 사진 선택<input aria-label="기기에서 사진 선택" className="sr-only" type="file" accept="image/*" onChange={event=>void selectPhoto(event.target.files?.[0])}/></label>
      </div>
      {processing && <p role="status">사진을 처리하고 있어요…</p>}
      {(preview||original?.url) && <RegionEditor url={preview||original!.url!} regions={regions} onChange={value=>{setRegions(value);setDirty(true);}}/>}
      <Field label="수납 이름"><input value={name} onChange={event=>setName(event.target.value)} placeholder="예: 침실 서랍장" required maxLength={100}/></Field>
      <Field label="방"><select value={room} onChange={event=>setRoom(event.target.value)} required>
        {data.floors.map(floor=><optgroup key={floor.id} label={floor.name}>{data.rooms.filter(entry=>entry.floor_id===floor.id).map(entry=>
          <option key={entry.id} value={entry.id}>{entry.name}</option>)}</optgroup>)}</select></Field>
      <Field label="메모"><textarea value={memo} onChange={event=>setMemo(event.target.value)} maxLength={4000} rows={3}/></Field>
      <ErrorLine message={error}/>
      <div className="row">
        <Button className="primary" type="submit" disabled={busy||processing}>{busy?'저장 중…':'저장'}</Button>
        {projectId&&!unit&&<Button type="submit" value="next" disabled={busy||processing}>저장하고 다음 수납</Button>}
      </div>
    </form></>;
}

function RegionEditor({url,regions,onChange}:{url:string;regions:RegionDraft[];onChange:(next:RegionDraft[])=>void}) {
  const target=useRef<HTMLDivElement>(null);
  const gesture=useRef<{id:string;startX:number;startY:number;rect:Rect;resize:boolean}|null>(null);
  const [active,setActive]=useState('');
  const [remove,setRemove]=useState('');
  function update(key:string,value:Partial<RegionDraft>) {
    onChange(regions.map(entry=>entry.id===key?{...entry,...value}:entry));
  }
  function adjust(rect:Rect,dx:number,dy:number,resize:boolean):Rect {
    const max=(n:number)=>Math.max(0,Math.floor(n*100000)/100000);
    return resize ? {...rect,w:clamp(rect.w+dx,0.04,max(1-rect.x)),h:clamp(rect.h+dy,0.04,max(1-rect.y))}
      : {...rect,x:clamp(rect.x+dx,0,max(1-rect.w)),y:clamp(rect.y+dy,0,max(1-rect.h))};
  }
  function pointerStart(event:React.PointerEvent,entry:RegionDraft,resize:boolean) {
    event.preventDefault();event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current={id:entry.id,startX:event.clientX,startY:event.clientY,rect:entry.region,resize};
    setActive(entry.id);
  }
  function pointerMove(event:React.PointerEvent) {
    const drag=gesture.current;const frame=target.current;
    if (!drag||!frame) return;
    const bounds=frame.getBoundingClientRect();
    update(drag.id,{region:adjust(drag.rect,(event.clientX-drag.startX)/bounds.width,(event.clientY-drag.startY)/bounds.height,drag.resize)});
  }
  return <div className="stack">
    <div className="photo-frame" ref={target}>
      <img src={url} alt="칸을 표시할 수납 사진"/>
      {regions.map((entry,index)=><div key={entry.id} className={'photo-region '+(active===entry.id?'selected':'')} style={position(entry.region)}>
        <button type="button" aria-label={(index+1)+'번 칸 이동'} className="region-move"
          onPointerDown={event=>pointerStart(event,entry,false)} onPointerMove={pointerMove}
          onPointerUp={()=>{gesture.current=null;}} onPointerCancel={()=>{gesture.current=null;}}
          onFocus={()=>setActive(entry.id)} onKeyDown={event=>{
            const shifts:Record<string,[number,number]>={ArrowLeft:[-0.02,0],ArrowRight:[0.02,0],ArrowUp:[0,-0.02],ArrowDown:[0,0.02]};
            const shift=shifts[event.key];
            if(shift){event.preventDefault();update(entry.id,{region:adjust(entry.region,...shift,event.shiftKey)});}
          }}>{index+1}</button>
        <button type="button" className="region-handle" aria-label={(index+1)+'번 칸 크기 조절'}
          onPointerDown={event=>pointerStart(event,entry,true)} onPointerMove={pointerMove}
          onPointerUp={()=>{gesture.current=null;}} onPointerCancel={()=>{gesture.current=null;}}><Grip size={14}/></button>
      </div>)}
    </div>
    <Button onClick={()=>{
      const regionId=id();const offset=(regions.length%6)*0.06;
      onChange([...regions,{id:regionId,region:{x:0.1+offset,y:0.1+offset,w:0.25,h:0.25},sort_order:regions.length+1,item:''}]);
      setActive(regionId);
    }}><Plus size={18}/> 칸 추가</Button>
    {regions.map((entry,index)=><div className="row" key={entry.id}>
      <div className="grow"><Field label={(index+1)+'번 칸 대표 물건'}><input maxLength={100} value={entry.item}
        onFocus={()=>setActive(entry.id)} onChange={event=>update(entry.id,{item:event.target.value})}/></Field></div>
      <button type="button" className="icon-button" aria-label={(index+1)+'번 칸 삭제'} onClick={()=>setRemove(entry.id)}><Trash2 size={18}/></button>
    </div>)}
    {remove&&<Confirm title="칸 삭제" body="저장하면 이 칸과 칸에 담긴 물건이 삭제돼요." onClose={()=>setRemove('')}
      onConfirm={()=>{onChange(regions.filter(entry=>entry.id!==remove));setRemove('');}}/>}
  </div>;
}

function position(rect:Rect) {
  return {left:rect.x*100+'%',top:rect.y*100+'%',width:rect.w*100+'%',height:rect.h*100+'%'};
}

export function StorageDetail({home,data,unit,embedded,onRemoved}:Context & {unit:Storage;embedded?:boolean;onRemoved?:()=>void}) {
  const router=useRouter();
  const adapter=useAdapter();
  const refresh=useRefresh();
  const [selected,setSelected]=useState('');
  const [remove,setRemove]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const children=data.storage.filter(row=>row.parent_id===unit.id).sort((a,b)=>a.sort_order-b.sort_order);
  const shown=selected||unit.id;
  const items=data.items.filter(row=>row.storage_unit_id===shown);
  const photo=data.photos.find(row=>row.id===unit.photo_id);
  const query='?home='+home.id;
  const homeLink='/homes/'+home.id;
  const writable=home.role!=='viewer';

  async function erase() {
    setBusy(true);setError('');
    try {await adapter.removeStorage(unit.id);await refresh();if(onRemoved)onRemoved();else router.push(homeLink);}
    catch (err) {setError(errorMessage(err));}
    finally {setBusy(false);setRemove(false);}
  }
  return <>{!embedded&&<PageTitle title="수납 공간" back={homeLink}/>}
    <section className={embedded?'stack':'panel form-panel stack'}>
      <div className="spread">{!embedded&&<h2>{unit.name}</h2>}{writable&&!unit.parent_id&&<Link className="button compact" href={'/storage/'+unit.id+'/edit'+query}><PencilLine size={17}/> 수정</Link>}</div>
      <p className="row muted"><MapPin size={16}/> {storagePath(home,data,unit)}</p>
      {photo?.url && <div className="photo-frame">
        <img src={photo.url} alt={unit.name+' 사진'}/>
        {children.map(child=>child.region&&<button key={child.id} className="photo-region selected" style={position(child.region)}
          aria-pressed={selected===child.id} onClick={()=>setSelected(child.id)}>{child.sort_order}</button>)}
      </div>}
      {children.length>0 && <div className="floor-tabs">
        <button aria-pressed={!selected} onClick={()=>setSelected('')}>기본 공간</button>
        {children.map(child=><button key={child.id} aria-pressed={selected===child.id} onClick={()=>setSelected(child.id)}>{child.name}</button>)}
      </div>}
      <div className="spread"><h2>물건 {items.length}개</h2>{writable&&<Link className="button compact" href={'/items/new'+query+'&storage='+shown}><Plus size={17}/> 물건 등록</Link>}</div>
      {items.length?items.map(item=><Link key={item.id} className="storage-row" href={'/items/'+item.id+query}>
        <span className="storage-icon"><Archive size={20}/></span><span className="row-title"><strong>{item.name}</strong><small>{item.quantity}개</small></span><ArrowRight size={16}/>
      </Link>):<p className="muted">이 공간에 등록된 물건이 없어요.</p>}
      {unit.memo&&<div><h3>메모</h3><p className="preserve">{unit.memo}</p></div>}
      <p className="row muted"><Clock size={16}/> {dateLabel(unit.updated_at)} 수정</p>
      {writable&&<div className="row">
        <Link className="button" href={'/labels'+query+'&storage='+unit.id}><QrCode size={17}/> QR 라벨</Link>
        <Button onClick={()=>setRemove(true)}><Trash2 size={17}/> 수납 삭제</Button>
      </div>}
      <ErrorLine message={error}/>
    </section>
    {remove&&<Confirm title="수납 공간 삭제" body="연결된 칸과 물건도 함께 삭제돼요." busy={busy} onClose={()=>setRemove(false)} onConfirm={erase}/>}
  </>;
}

export function ItemForm({home,data,item}:Context & {item?:Item}) {
  const adapter=useAdapter();
  const refresh=useRefresh();
  const router=useRouter();
  const params=useSearchParams();
  const [values,setValues]=useState<ItemInput>(item??emptyItem(params.get('storage')??data.storage[0]?.id??'',params.get('name')??''));
  const [bulk,setBulk]=useState(false);
  const [batch,setBatch]=useState('');
  const [review,setReview]=useState<string[]|null>(null);
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const [error,setError]=useState('');
  const [staged,setStaged]=useState<Awaited<ReturnType<typeof preparePhoto>>>();
  const [photoPreview,setPhotoPreview]=useState('');
  const existingPhoto=data.photos.find(row=>row.id===item?.photo_id);
  const writable=home.role!=='viewer';
  const query='?home='+home.id;
  useUnsaved(dirty);
  useEffect(()=>{
    if(!staged){setPhotoPreview('');return;}
    const url=URL.createObjectURL(staged.blob);
    setPhotoPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[staged]);

  function update<K extends keyof ItemInput>(key:K,value:ItemInput[K]) {
    setValues(previous=>({...previous,[key]:value}));setDirty(true);
  }
  async function save(rows:ItemInput[],duplicate=false) {
    setBusy(true);setError('');
    let uploaded:Photo|undefined;
    let saved=false;
    try {
      const parsed=rows.map(row=>itemSchema.parse(row));
      if(staged&&!bulk)uploaded=await adapter.uploadPhoto(home.id,staged.blob,staged.width,staged.height,'item');
      await adapter.saveItems(parsed,duplicate?undefined:item?.id,uploaded?.id??(duplicate?item?.photo_id:undefined));
      saved=true;
      setDirty(false);setReview(null);await refresh();
      router.push('/storage/'+parsed[0].storage_unit_id+query);
    } catch (err) {if(uploaded&&!saved)await adapter.removePhoto(uploaded).catch(()=>undefined);setError(errorMessage(err));}
    finally {setBusy(false);}
  }
  async function erase() {
    if(!item)return;
    setBusy(true);setError('');
    try {await adapter.removeItem(item.id);setDirty(false);await refresh();router.push('/storage/'+item.storage_unit_id+query);}
    catch (err) {setError(errorMessage(err));}
    finally {setBusy(false);setConfirm(false);}
  }
  if (!data.storage.length) return <><PageTitle title="물건 등록"/><Empty title="물건을 넣을 수납 공간을 먼저 만들어 주세요">
    {writable&&<Link className="button primary" href={'/storage/new'+query}>수납 공간 등록</Link>}</Empty></>;
  return <>
    <PageTitle title={item?(writable?'물건 수정':'물건 상세'):'물건 등록'}
      back={item?'/storage/'+item.storage_unit_id+query:'/homes/'+home.id}/>
    <form className="panel form-panel stack" onSubmit={event=>{
      event.preventDefault();
      if (bulk) {
        const names=batch.split(/[,\n]/).map(name=>name.trim()).filter(Boolean);
        if (!names.length||names.length>100) {setError('물건 이름을 1개에서 100개까지 입력해 주세요.');return;}
        setReview(names);setError('');
      } else void save([values]);
    }}>
      {!item&&writable&&<div className="floor-tabs">
        <button type="button" aria-pressed={!bulk} onClick={()=>setBulk(false)}>하나씩 등록</button>
        <button type="button" aria-pressed={bulk} onClick={()=>setBulk(true)}>한꺼번에 등록</button>
      </div>}
      {bulk ? <Field label="물건 이름"><textarea rows={5} value={batch} maxLength={10500} placeholder="쉼표 또는 줄바꿈으로 구분하세요." onChange={event=>{setBatch(event.target.value);setDirty(true);}}/></Field>
        :<Field label="물건 이름"><input required value={values.name} maxLength={100} readOnly={!writable} onChange={event=>update('name',event.target.value)}/></Field>}
      <Field label="위치"><select value={values.storage_unit_id} required disabled={!writable} onChange={event=>update('storage_unit_id',event.target.value)}>
        {data.storage.map(unit=><option key={unit.id} value={unit.id}>{storagePath(home,data,unit)}</option>)}</select></Field>
      {!bulk&&<>
        {(photoPreview||existingPhoto?.url)&&<div className="photo-frame"><img src={photoPreview||existingPhoto?.url} alt={values.name+' 사진'}/></div>}
        {writable&&<Field label="물건 사진"><input type="file" accept="image/*" disabled={busy} onChange={async event=>{
          const file=event.target.files?.[0];if(!file)return;
          setBusy(true);setError('');
          try {
            setStaged(await preparePhoto(file));setDirty(true);
          } catch (err){setError(errorMessage(err));}
          finally{setBusy(false);}
        }}/></Field>}
        <div className="two-fields">
          <Field label="수량"><input type="number" min={1} max={999999} value={values.quantity||''} readOnly={!writable} onChange={event=>update('quantity',Number(event.target.value))}/></Field>
          <Field label="분류"><input value={values.category} maxLength={100} readOnly={!writable} onChange={event=>update('category',event.target.value)}/></Field>
        </div>
        <Field label="태그 (쉼표로 구분)"><input defaultValue={values.tags.join(', ')} maxLength={1550} readOnly={!writable}
          onChange={event=>update('tags',event.target.value.split(',').map(tag=>tag.trim()).filter(Boolean))}/></Field>
        <div className="two-fields">
          <Field label="구매일"><input type="date" readOnly={!writable} value={values.purchase_date??''} onChange={event=>update('purchase_date',event.target.value||null)}/></Field>
          <Field label="유통기한"><input type="date" readOnly={!writable} value={values.expiration_date??''} onChange={event=>update('expiration_date',event.target.value||null)}/></Field>
        </div>
        <Field label="메모"><textarea value={values.memo} maxLength={4000} rows={3} readOnly={!writable} onChange={event=>update('memo',event.target.value)}/></Field>
      </>}
      <ErrorLine message={error}/>
      {writable&&<div className="row">
        <Button className="primary" type="submit" disabled={busy}>{bulk?'분리 미리보기':'저장'}</Button>
        {item&&<><Button onClick={()=>void save([values],true)} disabled={busy}><Copy size={17}/> 복제</Button>
          <Button onClick={()=>setConfirm(true)} disabled={busy}><Trash2 size={17}/> 삭제</Button></>}
      </div>}
    </form>
    {review&&<Dialog title="등록할 물건 확인" onClose={()=>setReview(null)}>
      <div className="stack">{review.map((name,index)=><Field key={index} label={(index+1)+'번째 물건'}>
        <input maxLength={100} value={name} onChange={event=>setReview(review.map((entry,i)=>i===index?event.target.value:entry))}/></Field>)}
        <ErrorLine message={error}/>
        <Button className="primary" disabled={busy} onClick={()=>void save(review.map(name=>emptyItem(values.storage_unit_id,name)))}>{review.length}개 저장</Button>
      </div></Dialog>}
    {confirm&&<Confirm title="물건 삭제" body={item?.name+'을(를) 삭제할까요?'} onClose={()=>setConfirm(false)} onConfirm={erase} busy={busy}/>}
  </>;
}
