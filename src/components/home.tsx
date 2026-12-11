'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter,useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Archive, ArrowDownRight, ArrowRight, Camera, ChevronDown, Clock, House, List, Map as MapIcon, PencilLine, Plus, Search } from 'lucide-react';
import type { Home, HomeData, Storage } from '@/lib/model';
import { errorMessage,homeSchema,storagePath } from '@/lib/model';
import { useAdapter,useRefresh,useSelection } from './state';
import { Button,Dialog,Empty,ErrorLine,Field,Loading,PageTitle } from './ui';
import { StorageDetail } from './storage';

const MapEditor=dynamic(()=>import('./map-editor'),{ssr:false,loading:Loading});
type Context={home:Home;data:HomeData};

export function HomeView({home,data,homes,edit,onSelect}:Context & {homes:Home[];edit:boolean;onSelect:(id:string)=>void}) {
  const router=useRouter();
  const params=useSearchParams();
  const [localFloor,setFloor]=useState('');
  const [openStorage,setOpenStorage]=useState('');
  const [newFloor,setNewFloor]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [term,setTerm]=useState('');
  const adapter=useAdapter();
  const refresh=useRefresh();
  const layout=useSelection(state=>state.layout);
  const setLayout=useSelection(state=>state.setLayout);
  const floor=data.floors.find(f=>f.id===(localFloor||params.get('floor'))) ?? data.floors[0];
  const rooms=data.rooms.filter(room=>room.floor_id===floor?.id);
  const roomIds=new Set(rooms.map(room=>room.id));
  const units=data.storage.filter(unit=>roomIds.has(unit.room_id)&&!unit.parent_id);
  const unplaced=data.storage.filter(unit=>!unit.parent_id&&!unit.geometry);
  const recent=data.storage.filter(unit=>!unit.parent_id).sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,4);
  const editable=home.role!=='viewer';
  const path='/homes/'+home.id;
  const query='?home='+home.id;
  const highlight=params.get('highlight');
  const showMap=layout==='map'||Boolean(highlight);
  const detailed=data.storage.find(unit=>unit.id===openStorage);

  async function addFloor(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();setError('');setBusy(true);
    const values=new FormData(event.currentTarget);
    const number=Number(values.get('number'));
    const name=String(values.get('name')).trim();
    try {
      if (!name || name.length>100 || !Number.isSafeInteger(number) || Math.abs(number)>100) {
        setError('층 이름과 층 번호를 확인해 주세요.'); return;
      }
      const next=await adapter.addFloor(home.id,name,number);
      await refresh();setFloor(next.id);setNewFloor(false);
    } catch (err) {setError(errorMessage(err));}
    finally {setBusy(false);}
  }
  return <>
    <section className="home-lead">
      <div className="spread home-lead-header"><div>
        <p className="eyebrow"><House size={15}/> 우리 집</p>
        <h1>{home.name}</h1>
        <p className="lead-description">수납 공간을 보고, 필요한 물건을 찾아보세요.</p>
      </div>
      <div className="home-select"><House size={17}/>
        <select aria-label="집 선택" value={home.id} onChange={event=>{
          if (edit && !window.confirm('저장하지 않은 변경 사항이 있으면 사라질 수 있어요. 집을 변경할까요?')) return;
          setFloor('');onSelect(event.target.value);router.push('/homes/'+event.target.value);
        }}>{homes.map(entry=><option key={entry.id} value={entry.id}>{entry.name}</option>)}</select><ChevronDown size={15}/>
      </div></div>
      <form className="home-search" onSubmit={event=>{event.preventDefault();router.push('/search'+query+'&q='+encodeURIComponent(term));}}>
        <Search size={21}/><input aria-label="우리 집 물건 검색" value={term} onChange={event=>setTerm(event.target.value)} placeholder="무엇을 찾으세요? 예: 여권, 충전기"/>
        <button className="icon-button" aria-label="검색"><ArrowRight size={20}/></button>
      </form>
    </section>

    <div className="home-grid">
      <section className="panel map-panel">
        <header className="spread section-header">
          <div><h2>집 지도</h2><p>공간을 선택하면 수납 내용을 볼 수 있어요.</p></div>
          {editable && <Link className="button compact" href={path+(edit?'':'/edit')+(floor?'?floor='+floor.id:'')}>
            <PencilLine size={16}/> {edit?'조회 모드':'지도 편집'}</Link>}
        </header>
        <div className="spread map-nav">
          <div className="floor-tabs" aria-label="층 선택">
            {data.floors.map(level=><button key={level.id} aria-pressed={level.id===floor?.id} onClick={()=>{
              if (edit && !window.confirm('저장하지 않은 변경 사항이 있으면 사라질 수 있어요. 층을 변경할까요?')) return;
              setFloor(level.id);
            }}>{level.name}</button>)}
            {editable && <button aria-label="층 추가" onClick={()=>{setError('');setNewFloor(true);}}><Plus size={16}/></button>}
          </div>
          {!edit && <div className="segmented" aria-label="지도 또는 목록">
            <button aria-pressed={showMap} onClick={()=>setLayout('map')}><MapIcon size={15}/> 지도</button>
            <button aria-pressed={!showMap} onClick={()=>{setLayout('list');if(highlight)router.replace(path+(floor?'?floor='+floor.id:''));}}><List size={15}/> 목록</button>
          </div>}
        </div>
        {floor && (edit&&editable||showMap) ?
          <MapEditor key={floor.id+':'+String(edit&&editable)+':'+(highlight??'')} floor={floor} rooms={rooms} units={units} unplaced={unplaced} edit={edit&&editable} highlight={highlight} onOpen={setOpenStorage}/>
          : floor ? <div className="list-space">
            {units.length ? units.map(unit=><StorageRow key={unit.id} unit={unit} home={home} data={data}/>)
              :<Empty title="이 층에 수납 공간이 없어요">{editable&&<Link href={'/storage/new'+query} className="button primary">수납 공간 등록</Link>}</Empty>}
          </div> : <Empty title="층을 추가해 집 지도를 시작하세요"/>}
        <div className="map-footer"><span><i className="legend-room"/> 방</span><span><i className="legend-storage"/> 수납 공간</span></div>
      </section>

      <aside className="home-side">
        {editable && <section className="capture-panel">
          <div className="capture-icon"><Camera size={22}/></div>
          <h2>사진으로 수납 등록</h2>
          <p>수납 공간을 찍고 칸마다 어떤 물건이 있는지 기록해 보세요.</p>
          <Link href={'/storage/new'+query} className="button primary">사진 찍기 <ArrowDownRight size={17}/></Link>
        </section>}
        <section className="panel recent-panel">
          <header className="spread"><div className="row"><Clock size={18}/><h2>최근 수정한 수납</h2></div>
            <span className="small-count">{recent.length}개</span></header>
          {recent.length ? recent.map(unit=><StorageRow key={unit.id} unit={unit} home={home} data={data}/>)
            :<p className="muted">수납 공간을 추가하면 여기서 빠르게 열 수 있어요.</p>}
        </section>
      </aside>
    </div>
    {detailed&&<Dialog title={detailed.name} onClose={()=>setOpenStorage('')} drawer>
      <StorageDetail home={home} data={data} unit={detailed} embedded onRemoved={()=>setOpenStorage('')}/>
    </Dialog>}
    {newFloor && <Dialog title="층 추가" onClose={()=>setNewFloor(false)}>
      <form className="stack" onSubmit={addFloor}>
        <Field label="층 이름"><input name="name" required maxLength={100} placeholder="예: 2층"/></Field>
        <Field label="층 번호"><input type="number" name="number" defaultValue={Math.max(0,...data.floors.map(entry=>entry.floor_number))+1} required/></Field>
        <ErrorLine message={error}/><Button className="primary" type="submit" disabled={busy}>층 추가</Button>
      </form>
    </Dialog>}
  </>;
}

export function StorageRow({unit,home,data}:{unit:Storage}&Context) {
  const room=data.rooms.find(entry=>entry.id===unit.room_id);
  const floor=data.floors.find(level=>level.id===room?.floor_id);
  const photo=data.photos.find(entry=>entry.id===unit.photo_id);
  return <Link className="storage-row" href={'/storage/'+unit.id+'?home='+home.id}>
    <span className="storage-icon">{photo?.url?<img src={photo.url} alt=""/>:<Archive size={20}/>}</span>
    <span className="row-title"><strong>{unit.name}</strong><small>{floor?.name} · {room?.name}</small></span>
    <ArrowRight size={16} className="row-arrow"/>
  </Link>;
}

export function NewHome({onCreate}:{onCreate:(id:string)=>void}) {
  const adapter=useAdapter();
  const refresh=useRefresh();
  const router=useRouter();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();setBusy(true);setError('');
    const values=new FormData(event.currentTarget);
    try {
      const input=homeSchema.parse({name:values.get('name'),type:values.get('type'),floors:Number(values.get('floors'))});
      const key=await adapter.createHome(input);
      onCreate(key);await refresh();router.push('/homes/'+key);
    } catch (err) {setError(errorMessage(err));}
    finally {setBusy(false);}
  }
  return <><PageTitle title="집 만들기" description="우리 집의 기본 정보를 입력해 주세요."/>
    <form className="panel form-panel stack" onSubmit={submit}>
      <Field label="집 이름"><input name="name" autoComplete="off" maxLength={100} required placeholder="예: 우리 가족의 집"/></Field>
      <Field label="집 유형"><select name="type"><option value="apartment">아파트</option><option value="house">주택</option><option value="studio">원룸</option><option value="other">기타</option></select></Field>
      <Field label="층수"><input name="floors" required type="number" min={1} max={20} defaultValue={1}/></Field>
      <ErrorLine message={error}/><Button className="primary" type="submit" disabled={busy}>{busy?'만드는 중…':'집 만들기'}</Button>
    </form></>;
}

export function SearchView({home,data}:Context) {
  const adapter=useAdapter();
  const url=useSearchParams();
  const [query,setQuery]=useState(url.get('q')??'');
  const [term,setTerm]=useState(query.trim());
  useEffect(()=>{
    const timeout=window.setTimeout(()=>setTerm(query.trim()),300);
    return ()=>clearTimeout(timeout);
  },[query]);
  const result=useQuery({queryKey:['search',adapter.mode,home.id,term],queryFn:()=>adapter.searchItems(home.id,term),enabled:Boolean(term)});
  const results=result.data??[];
  return <>
    <PageTitle title="물건 검색" description={home.name}/>
    <div className="panel search-panel">
      <div className="home-search"><Search size={22}/><input aria-label="물건 검색" value={query} maxLength={100} onChange={event=>setQuery(event.target.value)} placeholder="물건, 태그, 수납 공간을 검색하세요."/></div>
      {!term?<Empty title="어떤 물건을 찾으세요?" description="물건 이름이나 수납 공간 이름을 입력해 보세요."/>
        :result.isPending?<Loading/>
        :result.isError?<Empty title="검색을 완료하지 못했어요"><Button onClick={()=>result.refetch()}>다시 시도</Button></Empty>
        :!results.length?<Empty title="검색 결과가 없어요">{home.role!=='viewer' && <Link className="button primary" href={'/items/new?home='+home.id+'&name='+encodeURIComponent(term)}>이 이름으로 등록</Link>}</Empty>
        :<><p className="muted" aria-live="polite">검색 결과 {results.length}개</p>{results.map(item=>{
          const unit=data.storage.find(row=>row.id===item.storage_unit_id);
          const room=data.rooms.find(row=>row.id===unit?.room_id);
          let top=unit;
          for (let depth=0;depth<6&&top?.parent_id;depth++) {
            const parentId=top.parent_id;
            top=data.storage.find(row=>row.id===parentId)??top;
          }
          const photo=data.photos.find(row=>row.id===(item.photo_id??top?.photo_id));
          const base='/homes/'+home.id+'?floor='+room?.floor_id;
          return <article className="result-row" key={item.id}>
            <span className="storage-icon">{photo?.url?<img src={photo.url} alt=""/>:<Archive size={22}/>}</span>
            <div className="row-title"><Link href={'/items/'+item.id+'?home='+home.id}><strong>{item.name}</strong> · {item.quantity}개</Link>
              {unit&&<small>{storagePath(home,data,unit)}</small>}</div>
            {top?.geometry && <Link className="button compact" href={base+'&highlight='+top.id}><MapIcon size={16}/> 지도에서 보기</Link>}
          </article>;
        })}</>}
    </div>
  </>;
}
