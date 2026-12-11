'use client';

import { useEffect,useState } from 'react';
import Link from 'next/link';
import { useRouter,useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer, QrCode, ScanLine } from 'lucide-react';
import QRCode from 'qrcode';
import { z } from 'zod';
import { newToken } from '@/lib/tokens';
import { errorMessage,nameSchema } from '@/lib/model';
import type { Home,HomeData } from '@/lib/model';
import { useAdapter,useRefresh } from './state';
import { Button,Dialog,Empty,ErrorLine,Field,Loading,PageTitle } from './ui';

type Label={id:string;storage_unit_id:string|null;status:string;is_public:boolean;public_scope:{items:boolean;photo:boolean};label_name:string};
function sessionToken(label:string,value?:string) {
  try {
    const key='organize-mate-qr:'+label;
    if (value) sessionStorage.setItem(key,value);
    return sessionStorage.getItem(key);
  }catch{return null;}
}

export function LabelsView({home,data,print}:{home:Home;data:HomeData;print:boolean}) {
  const adapter=useAdapter();
  const refresh=useRefresh();
  const params=useSearchParams();
  const linkToken=params.get('link');
  const [storage,setStorage]=useState(params.get('storage')??data.storage[0]?.id??'');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState('');
  const [scope,setScope]=useState({items:false,photo:false});
  const [width,setWidth]=useState(65);
  const [gap,setGap]=useState(5);
  const [recentTokens,setRecentTokens]=useState<Record<string,string>>({});
  const router=useRouter();
  const labels=useQuery({queryKey:['labels',adapter.mode,home.id],queryFn:()=>adapter.list<Label>('labels',home.id)});
  const writable=home.role!=='viewer';
  const active=labels.data?.filter(label=>label.status==='linked')??[];
  const printItems=active.filter(label=>recentTokens[label.id]||sessionToken(label.id));

  async function handle(action:()=>Promise<unknown>) {
    setBusy(true);setError('');
    try{await action();await refresh();}
    catch(err){setError(errorMessage(err));}
    finally{setBusy(false);}
  }
  function remember(label:string,token:string) {
    sessionToken(label,token);setRecentTokens(prev=>({...prev,[label]:token}));
  }
  function create() {
    void handle(async()=>{
      const unit=data.storage.find(entry=>entry.id===storage);
      if(!unit)throw new Error('INVALID_STORAGE');
      if(linkToken) {
        const token=z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(linkToken);
        const label=await adapter.run<string>('link_label',{token,storage:unit.id});
        remember(label,token);router.replace('/labels?home='+home.id);
      } else {
        const {token,hash}=await newToken();
        const label=await adapter.run<string>('create_label',{storage:unit.id,hash,label:nameSchema.parse(unit.name)});
        remember(label,token);
      }
    });
  }
  function change(label:Label,operation:string) {
    void handle(async()=>{
      if (operation==='reissue'&&!window.confirm('실물 라벨을 다시 붙여야 합니다. 계속할까요?')) return;
      if (operation==='unlink'&&!window.confirm('이 수납 공간에서 QR 연결을 해제할까요?')) return;
      const args:Record<string,unknown>={label_id:label.id,operation,expose_items:scope.items,expose_photo:scope.photo};
      if(operation==='reissue') {
        const {token,hash}=await newToken();
        args.replacement_hash=hash;
        remember(await adapter.run<string>('change_label',args),token);
      }else await adapter.run('change_label',args);
      setSelected('');
    });
  }
  if(adapter.mode==='demo')return <><PageTitle title="QR 라벨"/><Empty title="실사용에서 QR 라벨을 연결할 수 있어요"><Link className="button" href="/onboarding">실사용 시작</Link></Empty></>;
  return <>
    <PageTitle title={print?'QR 라벨 인쇄':'QR 라벨'} back={print?'/labels?home='+home.id:'/profile'}/>
    {labels.isPending?<Loading/>:labels.isError?<Empty title="라벨을 불러오지 못했어요"><Button onClick={()=>labels.refetch()}>다시 시도</Button></Empty>:print
      ?<>
        <div className="panel form-panel row no-print">
          <Field label="라벨 너비 (mm)"><input type="number" min={40} max={90} value={width} onChange={event=>setWidth(Number(event.target.value))}/></Field>
          <Field label="간격 (mm)"><input type="number" min={0} max={15} value={gap} onChange={event=>setGap(Number(event.target.value))}/></Field>
          <Button className="primary" disabled={!printItems.length} onClick={()=>window.print()}><Printer size={17}/> A4 인쇄</Button>
        </div>
        {!printItems.length?<Empty title="이 탭에서 생성하거나 연결한 라벨이 없어요"/>:
          <div className="label-grid" style={{'--label-size':Math.max(40,Math.min(90,width))+'mm','--label-gap':Math.max(0,Math.min(15,gap))+'mm'} as React.CSSProperties}>
            {printItems.map((label,index)=>{
              const unit=data.storage.find(row=>row.id===label.storage_unit_id);
              const names=data.items.filter(row=>row.storage_unit_id===unit?.id).slice(0,3).map(row=>row.name);
              return <article key={label.id} className="print-label"><strong>{unit?.name??label.label_name}</strong>
                <p>#{index+1} {names.join(', ')}</p><QrImage token={(recentTokens[label.id]??sessionToken(label.id))!}/><p>{unit?.memo}</p></article>;
            })}
          </div>}
      </>
      :<section className="panel form-panel stack">
        {writable&&<div className="spread">
          <Field label="수납 공간"><select value={storage} onChange={event=>setStorage(event.target.value)}>
            {data.storage.map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></Field>
          <Button className="primary" onClick={create} disabled={busy||!storage}><QrCode size={18}/>{linkToken?'라벨 연결':'QR 만들기'}</Button>
        </div>}
        <Link href={'/labels/print?home='+home.id} className="button"><Printer size={17}/> 일괄 인쇄</Link>
        {active.map(label=>{
          const token=recentTokens[label.id]??sessionToken(label.id);
          return <article key={label.id} className="stack">
            <div className="spread"><h3>{label.label_name}</h3><span className="tag">{label.is_public?'공개':'비공개'}</span></div>
            {token&&<QrImage token={token} download/>}
            {writable&&<div className="row">
              <Button disabled={busy} onClick={()=>{setScope(label.public_scope);setSelected(label.id);}}>공개 범위</Button>
              <Button disabled={busy} onClick={()=>change(label,'unlink')}>연결 해제</Button>
              <Button disabled={busy} onClick={()=>change(label,'reissue')}>재발급</Button>
            </div>}
          </article>;
        })}
        {!active.length&&<p className="muted">연결된 라벨이 없어요.</p>}
        <ErrorLine message={error}/>
      </section>}
    {selected&&<Dialog title="QR 공개 범위" onClose={()=>setSelected('')}>
      <label className="row"><input type="checkbox" checked={scope.items} onChange={event=>setScope({...scope,items:event.target.checked})}/> 물건 이름과 수량</label>
      <label className="row"><input type="checkbox" checked={scope.photo} onChange={event=>setScope({...scope,photo:event.target.checked})}/> 수납 사진</label>
      <div className="row">{active.filter(label=>label.id===selected).map(label=><div className="row" key={label.id}>
        <Button disabled={busy} onClick={()=>change(label,'private')}>비공개</Button>
        <Button disabled={busy} className="primary" onClick={()=>change(label,'public')}>공개</Button></div>)}</div>
      <ErrorLine message={error}/>
    </Dialog>}
  </>;
}

function QrImage({token,download=false}:{token:string;download?:boolean}) {
  const [image,setImage]=useState('');
  useEffect(()=>{
    let active=true;
    void QRCode.toDataURL(location.origin+'/q/'+token,{width:320,errorCorrectionLevel:'M'})
      .then(url=>{if(active)setImage(url);}).catch(()=>undefined);
    return ()=>{active=false;};
  },[token]);
  return image?<div className="stack"><img className="qr-view" src={image} alt="수납 공간 QR 코드"/>
    {download&&<a className="button" href={image} download="organize-mate-qr.png"><Download size={16}/> PNG 다운로드</a>}</div>:null;
}

export function ScanView() {
  const router=useRouter();
  const [active,setActive]=useState(false);
  const [error,setError]=useState('');
  const [link,setLink]=useState('');
  function go(input:string) {
    try {
      const url=new URL(input,location.origin);
      if (url.origin!==location.origin||!/^\/q\/[A-Za-z0-9_-]{43}$/.test(url.pathname)) throw new Error();
      setActive(false);setError('');router.push(url.pathname);
    } catch {setError('정리 메이트 QR 링크를 확인해 주세요.');}
  }
  useEffect(()=>{
    if(!active)return;
    let canceled=false;
    let camera:import('html5-qrcode').Html5Qrcode|undefined;
    let start:Promise<null>|undefined;
    void import('html5-qrcode').then(({Html5Qrcode})=>{
      if(canceled)return;
      camera=new Html5Qrcode('qr-camera');
      start=camera.start({facingMode:'environment'},{fps:8,qrbox:220},decoded=>go(decoded),()=>undefined);
      return start;
    }).catch(()=>{if(!canceled){setError('카메라를 열 수 없어요. 권한을 확인해 주세요.');setActive(false);}});
    return ()=>{
      canceled=true;
      void start?.then(()=>camera?.stop()).then(()=>camera?.clear()).catch(()=>undefined);
    };
    // The scanner is opened and closed only by the camera toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active]);
  return <><PageTitle title="QR 스캔"/><section className="panel form-panel stack">
    <Button className="primary" onClick={()=>{setError('');setActive(!active);}}><ScanLine size={19}/>{active?'카메라 닫기':'카메라 켜기'}</Button>
    <div id="qr-camera" hidden={!active}/>
    <form className="stack" onSubmit={event=>{event.preventDefault();go(link);}}>
      <Field label="QR 링크"><input value={link} onChange={event=>setLink(event.target.value)} placeholder="QR 링크를 붙여넣으세요."/></Field>
      <Button type="submit">링크 열기</Button>
    </form><ErrorLine message={error}/>
  </section></>;
}
