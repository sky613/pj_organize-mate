'use client';

import { useEffect,useRef,useState } from 'react';
import { Group,Layer,Rect as KonvaRect,Stage,Text,Transformer } from 'react-konva';
import type Konva from 'konva';
import { Archive, Grid3X3, Hand, Minus, Plus, Redo2, RotateCw, Trash2, Undo2 } from 'lucide-react';
import type { Floor,Geometry,Room,Storage,Viewport } from '@/lib/model';
import { errorMessage,id } from '@/lib/model';
import { useAdapter,useRefresh } from './state';
import { Button,Confirm,ErrorLine,Field,useUnsaved } from './ui';

type Draft={rooms:Room[];units:Storage[];viewport:Viewport};
type Shape={id:string;name:string;geometry:Geometry;color:string;unit:boolean};
const worldWidth=530;
const worldHeight=360;
const snap=(n:number)=>Math.round(n/10)*10;

export default function MapEditor({floor,rooms,units,unplaced,edit,highlight,onOpen}:{
  floor:Floor;rooms:Room[];units:Storage[];unplaced:Storage[];edit:boolean;highlight:string|null;onOpen:(id:string)=>void;
}) {
  const adapter=useAdapter();
  const refresh=useRefresh();
  const frame=useRef<HTMLDivElement>(null);
  const stage=useRef<Konva.Stage>(null);
  const transform=useRef<Konva.Transformer>(null);
  const touch=useRef<{distance:number;x:number;y:number}|null>(null);
  const [width,setWidth]=useState(worldWidth);
  const [selected,setSelected]=useState('');
  const [unitToPlace,setUnitToPlace]=useState('');
  const [pan,setPan]=useState(false);
  const [remove,setRemove]=useState(false);
  const [error,setError]=useState('');
  const [state,setState]=useState<'saved'|'dirty'|'saving'|'error'>('saved');
  const visible=rooms.filter(room=>room.room_type!=='unplaced');
  const mapped=units.filter(unit=>unit.geometry);
  const initial=useRef<Draft>({rooms:visible,units:[...mapped,...unplaced],viewport:floor.viewport});
  const last=useRef({version:floor.version,draft:initial.current});
  const [draft,setDraft]=useState(initial.current);
  const [past,setPast]=useState<Draft[]>([]);
  const [future,setFuture]=useState<Draft[]>([]);
  const pending=useRef(false);
  const current=useRef(draft);
  const [view,setView]=useState(()=>{
    const target=units.find(unit=>unit.id===highlight)?.geometry;
    return target?{x:worldWidth/2-target.x-target.w/2,y:worldHeight/2-target.y-target.h/2,zoom:1}:floor.viewport;
  });
  const interactive=edit?draft:{rooms:visible,units:mapped,viewport:view};
  const baseScale=width/worldWidth;
  const scale=baseScale*interactive.viewport.zoom;
  const shapes:Shape[]=[
    ...interactive.rooms.map(room=>({id:room.id,name:room.name,geometry:room.geometry,color:room.color,unit:false})),
    ...interactive.units.flatMap(unit=>unit.geometry?[{id:unit.id,name:unit.name,geometry:unit.geometry,color:'#68836A',unit:true}]:[]),
  ];
  const chosen=shapes.find(shape=>shape.id===selected);
  const available=draft.units.filter(unit=>!unit.geometry);
  useUnsaved(edit&&state!=='saved');

  useEffect(()=>{
    const element=frame.current;
    if (!element) return;
    const observer=new ResizeObserver(entries=>setWidth(entries[0].contentRect.width));
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const node=stage.current?.findOne('#shape-'+selected);
    transform.current?.nodes(node?[node]:[]);
    transform.current?.getLayer()?.batchDraw();
  },[selected,draft,edit]);

  function change(next:Draft) {
    setPast(history=>[...history.slice(-39),draft]);setFuture([]);
    current.current=next;setDraft(next);setState('dirty');setError('');
  }
  function moveHistory(redo:boolean) {
    const history=redo?future:past;
    const previous=history.at(-1);
    if (!previous) return;
    if (redo) {setFuture(history.slice(0,-1));setPast(values=>[...values,draft]);}
    else {setPast(history.slice(0,-1));setFuture(values=>[...values,draft]);}
    current.current=previous;setDraft(previous);setState('dirty');setError('');
  }
  async function save() {
    if (pending.current || !edit) return;
    const snapshot=current.current;
    if ([...snapshot.rooms,...snapshot.units].some(entry=>!entry.name.trim())) {
      setError('방과 수납 공간의 이름을 입력해 주세요.');setState('error');return;
    }
    pending.current=true;setState('saving');
    const previous=last.current;
    try {
      const revision=await adapter.saveLayout({floor:{...floor,version:previous.version,viewport:snapshot.viewport},
        rooms:snapshot.rooms,storage:snapshot.units.filter(unit=>previous.draft.units.find(entry=>entry.id===unit.id)!==unit),
        removedRooms:previous.draft.rooms.filter(entry=>!snapshot.rooms.some(next=>next.id===entry.id)).map(entry=>entry.id),
        removedStorage:previous.draft.units.filter(entry=>!snapshot.units.some(next=>next.id===entry.id)).map(entry=>entry.id)});
      last.current={version:revision,draft:snapshot};
      setState(current.current===snapshot?'saved':'dirty');
      void refresh();
    } catch (err) {
      setError(errorMessage(err));
      setState('error');
    } finally {pending.current=false;}
  }
  useEffect(()=>{
    if (!edit || state!=='dirty') return;
    const timer=window.setTimeout(()=>void save(),3000);
    return ()=>clearTimeout(timer);
    // The debounce follows edits, so each draft gets a fresh delay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[draft,state,edit]);

  function update(shape:Shape,values:{geometry?:Geometry;name?:string;color?:string}) {
    change(shape.unit?{...draft,units:draft.units.map(entry=>entry.id===shape.id?{...entry,...values}:entry)}
      :{...draft,rooms:draft.rooms.map(entry=>entry.id===shape.id?{...entry,...values}:entry)});
  }
  function viewport(next:Viewport) {
    if (edit) change({...draft,viewport:next});
    else setView(next);
  }
  function addRoom() {
    const key=id();
    change({...draft,rooms:[...draft.rooms,{id:key,home_id:floor.home_id,floor_id:floor.id,
      name:'새 방',room_type:'room',geometry:{x:60,y:60,w:130,h:110,rotation:0},color:'#E9E4DA'}]});
    setSelected(key);
  }
  function addUnit() {
    const room=draft.rooms.find(entry=>entry.id===selected) ?? draft.rooms[0];
    if (!room) {setError('먼저 방을 추가해 주세요.');return;}
    const key=id();
    change({...draft,units:[...draft.units,{id:key,home_id:floor.home_id,room_id:room.id,parent_id:null,
      name:'새 수납 공간',storage_type:'cabinet',geometry:{x:room.geometry.x+10,y:room.geometry.y+20,w:90,h:40,rotation:0},
      region:null,photo_id:null,memo:'',sort_order:0,updated_at:new Date().toISOString()}]});
    setSelected(key);
  }
  function placeUnit() {
    const room=draft.rooms.find(entry=>entry.id===selected)??draft.rooms[0];
    const unit=available.find(entry=>entry.id===unitToPlace)??available[0];
    if(!room||!unit)return;
    change({...draft,units:draft.units.map(entry=>entry.id===unit.id?{
      ...entry,room_id:room.id,geometry:{x:room.geometry.x+10,y:room.geometry.y+45,w:100,h:40,rotation:0},
    }:entry)});
    setSelected(unit.id);setUnitToPlace('');
  }
  function removeShape() {
    if (!chosen) return;
    if (!chosen.unit && [...draft.units,...units.filter(unit=>!unit.geometry)].some(unit=>unit.room_id===chosen.id)) {
      setError('이 방의 수납 공간을 먼저 옮기거나 삭제해 주세요.');setRemove(false);return;
    }
    const next={...draft,rooms:draft.rooms.filter(entry=>entry.id!==chosen.id),units:draft.units.filter(entry=>entry.id!==chosen.id)};
    change(next);setSelected('');setRemove(false);
  }
  function zoom(next:number) {
    viewport({...interactive.viewport,zoom:Math.max(0.5,Math.min(3,next))});
  }
  const status={saved:'저장됨',dirty:'저장 대기 중',saving:'저장 중…',error:'저장 실패'}[state];

  return <>
    {edit && <div className="map-tools row">
      <Button className="compact" onClick={addRoom}><Plus size={16}/> 방 추가</Button>
      <Button className="compact" onClick={addUnit}><Archive size={16}/> 수납 추가</Button>
      <button className="icon-button" aria-label="실행 취소" title="실행 취소" disabled={!past.length} onClick={()=>moveHistory(false)}><Undo2 size={19}/></button>
      <button className="icon-button" aria-label="다시 실행" title="다시 실행" disabled={!future.length} onClick={()=>moveHistory(true)}><Redo2 size={19}/></button>
      <button className="icon-button" aria-label="지도 이동" aria-pressed={pan} title="지도 이동" onClick={()=>setPan(!pan)}><Hand size={18}/></button>
      <span className="save-state" role="status">{status}</span>
    </div>}
    {edit&&available.length>0&&<div className="map-tools row">
      <Field label="미배치 수납"><select value={available.some(unit=>unit.id===unitToPlace)?unitToPlace:available[0].id}
        onChange={event=>setUnitToPlace(event.target.value)}>{available.map(unit=><option value={unit.id} key={unit.id}>{unit.name}</option>)}</select></Field>
      <Button className="compact" onClick={placeUnit} disabled={!draft.rooms.length}>지도에 배치</Button>
    </div>}
    <div className="map-frame" ref={frame} aria-label={floor.name+' 지도'}>
      <div className="map-coordinate"><Grid3X3 size={15}/> {floor.name} 평면도</div>
      <Stage ref={stage} width={width} height={width/worldWidth*worldHeight}
        onMouseDown={event=>{if(event.target===event.target.getStage())setSelected('');}}
        onTouchMove={event=>{
          const [a,b]=Array.from(event.evt.touches);
          if(!a||!b)return;
          event.evt.preventDefault();
          const next={distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2};
          if(touch.current&&touch.current.distance>0) {
            const previous=touch.current;
            viewport({zoom:Math.max(0.5,Math.min(3,interactive.viewport.zoom*next.distance/previous.distance)),
              x:interactive.viewport.x+(next.x-previous.x)/baseScale,y:interactive.viewport.y+(next.y-previous.y)/baseScale});
          }
          touch.current=next;
        }} onTouchEnd={()=>{touch.current=null;}}>
        <Layer>
          <Group x={interactive.viewport.x*baseScale} y={interactive.viewport.y*baseScale} scaleX={scale} scaleY={scale}
            draggable={edit&&pan} onDragEnd={event=>{
              if (event.target!==event.currentTarget)return;
              viewport({...interactive.viewport,x:event.target.x()/baseScale,y:event.target.y()/baseScale});
            }}>
            {shapes.map(shape=>{
              const {geometry:g}=shape;
              const focused=highlight===shape.id||selected===shape.id;
              return <Group key={shape.id} id={'shape-'+shape.id} x={g.x} y={g.y} rotation={g.rotation}
                draggable={edit&&!pan}
                onClick={event=>{
                  event.cancelBubble=true;setSelected(shape.id);
                  if (!edit&&shape.unit) onOpen(shape.id);
                }} onTap={event=>{
                  event.cancelBubble=true;setSelected(shape.id);
                  if (!edit&&shape.unit) onOpen(shape.id);
                }}
                onDragEnd={event=>{event.cancelBubble=true;update(shape,{geometry:{...g,x:snap(event.target.x()),y:snap(event.target.y())}});}}
                onTransformEnd={event=>{
                  const node=event.target;
                  const w=Math.max(30,snap(g.w*node.scaleX()));
                  const h=Math.max(25,snap(g.h*node.scaleY()));
                  node.scaleX(1);node.scaleY(1);
                  update(shape,{geometry:{...g,x:snap(node.x()),y:snap(node.y()),w,h}});
                }}>
                <KonvaRect width={g.w} height={g.h} cornerRadius={shape.unit?8:12} fill={shape.color}
                  stroke={focused?'#395B45':shape.unit?'#5C795D':'#C4CFC1'} strokeWidth={focused?3:1.2}
                  shadowColor={highlight===shape.id?'#395B45':undefined} shadowBlur={highlight===shape.id?12:0}/>
                <Text width={g.w-12} x={shape.unit?6:13} y={shape.unit?0:14} height={shape.unit?g.h:24}
                  text={shape.name} align={shape.unit?'center':'left'} verticalAlign="middle"
                  fill={shape.unit?'#FFFFFF':'#395B45'} fontFamily="system-ui" fontStyle="bold" fontSize={shape.unit?12:15} ellipsis wrap="none" listening={false}/>
              </Group>;
            })}
            {edit && <Transformer ref={transform} rotateEnabled={false} flipEnabled={false} anchorSize={10}
              borderStroke="#395B45" anchorStroke="#395B45" boundBoxFunc={(old,next)=>Math.abs(next.width)<12||Math.abs(next.height)<12?old:next}/>}
          </Group>
        </Layer>
      </Stage>
      <div className="zoom-buttons">
        <button className="icon-button" aria-label="확대" onClick={()=>zoom(interactive.viewport.zoom+0.2)}><Plus size={17}/></button>
        <button className="icon-button" aria-label="축소" onClick={()=>zoom(interactive.viewport.zoom-0.2)}><Minus size={17}/></button>
      </div>
    </div>
    <div className="map-access" aria-label="지도 공간">
      {shapes.filter(shape=>edit||shape.unit).map(shape=>edit
        ?<button key={shape.id} className="map-chip" aria-pressed={selected===shape.id} onClick={()=>setSelected(shape.id)}>{shape.name}</button>
        :<button key={shape.id} className="map-chip" aria-current={highlight===shape.id?'location':undefined} onClick={()=>onOpen(shape.id)}>{shape.name}</button>)}
    </div>
    {edit&&chosen && <div className="shape-controls">
      <Field label="공간 이름"><input value={chosen.name} maxLength={100} onChange={event=>update(chosen,{name:event.target.value})}/></Field>
      {!chosen.unit && <Field label="방 색"><input type="color" value={chosen.color} onChange={event=>update(chosen,{color:event.target.value})}/></Field>}
      <Button className="compact" aria-label="90도 회전" onClick={()=>update(chosen,{geometry:{...chosen.geometry,rotation:((chosen.geometry.rotation+90)%360) as Geometry['rotation']}})}><RotateCw size={16}/> 회전</Button>
      <Button className="compact" aria-label="선택한 공간 삭제" onClick={()=>setRemove(true)}><Trash2 size={16}/> 삭제</Button>
    </div>}
    {edit && <div className="map-edit-footer row"><ErrorLine message={error}/>
      {state==='error'&&<Button className="compact" onClick={()=>location.reload()}>다시 불러오기</Button>}
      <Button className="primary compact" onClick={save} disabled={state==='saving'||state==='saved'}>지도 저장</Button>
    </div>}
    {remove && chosen && <Confirm title={chosen.name+' 삭제'} body="수납 공간을 삭제하면 그 안에 있는 물건도 함께 지워져요." onClose={()=>setRemove(false)} onConfirm={removeShape}/>}
  </>;
}
