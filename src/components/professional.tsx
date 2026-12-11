'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BriefcaseBusiness, Camera, FileText, House, Plus, Ticket, UsersRound } from 'lucide-react';
import { z } from 'zod';
import { preparePhoto } from '@/lib/image';
import { dateLabel,errorMessage,id,nameSchema,storagePath } from '@/lib/model';
import type { Profile } from '@/lib/model';
import { newToken } from '@/lib/tokens';
import { useAdapter,useHomeData,useHomes,useRefresh } from './state';
import { Button,Confirm,Empty,ErrorLine,Field,Loading,PageTitle } from './ui';

type Customer={id:string;name:string;memo:string;created_at:string};
type Project={id:string;customer_id:string;home_id:string;title:string;status:string;scheduled_date:string|null;created_at:string;completed_at?:string;handed_over_at?:string};
type Credit={id:string;amount:number;transaction_type:string;source?:string;idempotency_key:string;created_at:string};
type Report={id:string;title:string};
const statuses:Record<string,string>={preparing:'준비 중',working:'작업 중',reviewing:'검토 중',completed:'완료',handed_over:'인계 완료',archived:'보관됨'};
const creditNames:Record<string,string>={grant:'지급',reserve:'예약',consume:'확정',release:'반환',revoke:'회수'};
const date=(value:string|null|undefined)=>value?dateLabel(value):'미정';

export function ProfessionalView({entry,action,profile}:{entry?:string;action?:string;profile?:Profile}) {
  const adapter=useAdapter();
  const router=useRouter();
  const refresh=useRefresh();
  const demo=adapter.mode==='demo';
  const enabled=demo||Boolean(profile?.is_professional);
  const query=useQuery({queryKey:['professional',adapter.mode],enabled,queryFn:async()=>{
    const [customers,projects,credits]=await Promise.all([
      adapter.list<Customer>('customers'),adapter.list<Project>('projects'),adapter.list<Credit>('credits'),
    ]);
    return {customers,projects,credits};
  }});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [requestKey,setRequestKey]=useState(id);
  async function task(work:()=>Promise<void>) {
    setBusy(true);setError('');
    try{await work();await refresh();}
    catch(err){setError(errorMessage(err));}
    finally{setBusy(false);}
  }
  if(!demo&&!profile)return <Loading/>;
  if(!enabled)return <><PageTitle title="전문가 프로젝트"/><Empty title="마이페이지에서 전문가 모드를 활성화해 주세요">
    <Link className="button primary" href="/profile">마이페이지</Link></Empty></>;
  if(query.isPending)return <Loading/>;
  if(query.isError)return <Empty title="프로젝트 정보를 불러오지 못했어요"><Button onClick={()=>query.refetch()}>다시 시도</Button></Empty>;
  const {customers,projects,credits}=query.data!;
  const balance=credits.reduce((sum,entry)=>sum+entry.amount,0);
  const isTest=credits.some(row=>row.source==='test'||row.idempotency_key.startsWith('test:'));

  if(entry==='customers')return <><PageTitle title="고객" back="/professional"/><section className="panel form-panel stack">
    {!demo&&<form className="stack" onSubmit={event=>{
      event.preventDefault();
      const form=event.currentTarget;
      const input=new FormData(form);
      void task(async()=>{
        await adapter.run('create_customer',{customer_name:nameSchema.parse(input.get('name')),
          contact_text:z.string().trim().max(200).parse(input.get('contact'))||null,note:z.string().max(4000).parse(input.get('memo'))});
        form.reset();
      });
    }}>
      <Field label="고객 이름 또는 별칭"><input name="name" required maxLength={100}/></Field>
      <Field label="연락처 (선택)"><input name="contact" maxLength={200} autoComplete="off"/></Field>
      <Field label="메모"><textarea name="memo" maxLength={4000}/></Field>
      <Button className="primary" type="submit" disabled={busy}>고객 등록</Button><ErrorLine message={error}/>
    </form>}
    {customers.map(customer=><article className="link-card" key={customer.id}><UsersRound size={20}/><div><h3>{customer.name}</h3><p>{customer.memo}</p></div></article>)}
    {!customers.length&&<p className="muted">등록된 고객이 없어요.</p>}
  </section></>;
  if(entry==='credits')return <><PageTitle title="프로젝트 이용권" back="/professional"/>
    <section className="panel form-panel stack"><h2>남은 이용권 {balance}장</h2>
      {isTest&&<span className="tag">테스트 이용권</span>}
      {credits.map(row=><div className="spread" key={row.id}><span>{date(row.created_at)} · {creditNames[row.transaction_type]}{row.source==='test'?' · 테스트 이용권':''}</span><strong>{row.amount>0?'+':''}{row.amount}</strong></div>)}
      {!credits.length&&<p className="muted">아직 이용권 기록이 없어요.</p>}
    </section></>;
  if(entry==='projects'&&action==='new')return <><PageTitle title="프로젝트 만들기" back="/professional/projects"/>
    <form className="panel form-panel stack" onSubmit={event=>{
      event.preventDefault();
      const input=new FormData(event.currentTarget);
      void task(async()=>{
        const project=await adapter.run<string>('create_project',{
          customer:z.uuid().parse(input.get('customer')),project_title:nameSchema.parse(input.get('title')),
          scheduled:input.get('date')?z.iso.date().parse(input.get('date')):null,request_key:requestKey,
        });
        setRequestKey(id());
        router.replace('/professional/projects/'+project);
      });
    }}>
      <p className="muted">남은 이용권 {balance}장</p>
      <Field label="고객"><select name="customer" required><option value="">고객 선택</option>
        {customers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
      {!customers.length&&<Link href="/professional/customers" className="button">고객 등록</Link>}
      <Field label="프로젝트 이름"><input name="title" required maxLength={100}/></Field>
      <Field label="예정일"><input type="date" name="date"/></Field>
      <ErrorLine message={error}/><Button className="primary" type="submit" disabled={busy||demo||balance<1}>프로젝트 생성</Button>
    </form></>;
  if(entry==='projects'&&action) {
    const project=projects.find(entry=>entry.id===action);
    return project?<ProjectDetail project={project} customer={customers.find(entry=>entry.id===project.customer_id)} key={project.id}/>
      :<Empty title="프로젝트를 찾을 수 없어요"/>;
  }
  return <>
    <PageTitle title={entry==='projects'?'프로젝트':'전문가 프로젝트'} back={entry==='projects'?'/professional':'/profile'}/>
    <section className="panel form-panel stack">
      {!entry&&<>
        <div className="stat-grid">{[
          ['전체',projects.length],['진행 중',projects.filter(row=>['preparing','working','reviewing'].includes(row.status)).length],
          ['완료',projects.filter(row=>row.status==='completed').length],['인계 완료',projects.filter(row=>row.status==='handed_over').length],
        ].map(([label,count])=><div className="stat" key={label}><span>{label}</span><strong>{count}</strong></div>)}</div>
        <div className="action-grid">
          <Link href="/professional/customers" className="link-card"><UsersRound size={18}/> 고객</Link>
          <Link href="/professional/credits" className="link-card"><Ticket size={18}/> 이용권 {balance}장</Link>
        </div>
        {isTest&&<span className="tag">테스트 이용권</span>}
        {customers.length>0&&<p className="muted">최근 고객 · {customers.slice(0,3).map(row=>row.name).join(', ')}</p>}
      </>}
      <div className="spread"><h2>프로젝트</h2>{!demo&&<Link href="/professional/projects/new" className="button primary"><Plus size={17}/> 프로젝트 생성</Link>}</div>
      {projects.map(project=><Link className="link-card" key={project.id} href={'/professional/projects/'+project.id}>
        <BriefcaseBusiness size={20}/><span className="grow"><strong>{project.title}</strong><br/><small>{customers.find(row=>row.id===project.customer_id)?.name} · {date(project.scheduled_date)}</small></span>
        <span className="tag">{statuses[project.status]}</span>
      </Link>)}
      {!projects.length&&<p className="muted">프로젝트가 없어요.</p>}
    </section>
  </>;
}

function ProjectDetail({project,customer}:{project:Project;customer?:Customer}) {
  const adapter=useAdapter();
  const refresh=useRefresh();
  const {data:homes=[]}=useHomes();
  const home=homes.find(entry=>entry.id===project.home_id);
  const data=useHomeData(home?.id).data;
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [handoff,setHandoff]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [builder,setBuilder]=useState(false);
  const canEdit=adapter.mode==='live'&&home?.role==='owner'&&!['handed_over','archived'].includes(project.status);
  const query=useQuery({queryKey:['professional',adapter.mode,project.id],enabled:adapter.mode==='live'&&Boolean(home),queryFn:async()=>({
    memo:await adapter.run<string>('project_memo',{project:project.id}),reports:await adapter.list<Report>('reports',project.id),
  })});
  async function task(work:()=>Promise<void>) {
    setBusy(true);setError('');
    try{await work();await refresh();}
    catch(err){setError(errorMessage(err));}
    finally{setBusy(false);}
  }
  return <><PageTitle title={project.title} description={(customer?.name??'')+' · '+date(project.scheduled_date)} back="/professional/projects"/>
    <section className="panel form-panel stack">
      <div><span className="tag">{statuses[project.status]}</span></div>
      {home&&<div className="row">
        <Link className="button" href={'/homes/'+home.id}><House size={18}/> 고객 집 지도</Link>
        <Link className="button" href={'/labels?home='+home.id}>QR 라벨</Link>
        {canEdit&&<Link className="button primary" href={'/storage/new?home='+home.id+'&project='+project.id}><Camera size={18}/> 현장 연속 등록</Link>}
      </div>}
      {data&&<><p>수납 {data.storage.filter(row=>!row.parent_id).length}개 · 물건 {data.items.length}개</p>
        {data.storage.filter(row=>!row.parent_id).map(row=><Link className="link-card" href={'/storage/'+row.id+'?home='+home?.id} key={row.id}>{row.name}</Link>)}</>}
      {data&&<div className="report-photos">{data.photos.filter(photo=>photo.project_id===project.id&&photo.url&&['before','after'].includes(photo.kind??'')).map(photo=>
        <figure key={photo.id}><img src={photo.url} alt={photo.kind==='before'?'정리 전':'정리 후'}/><figcaption>{photo.kind==='before'?'정리 전':'정리 후'}</figcaption></figure>)}</div>}
      {canEdit&&<>
        <form className="stack" onSubmit={event=>{
          event.preventDefault();const input=new FormData(event.currentTarget);
          void task(async()=>{await adapter.run('update_project',{project:project.id,
            next_status:z.enum(['preparing','working','reviewing','completed']).parse(input.get('status')),
            note:z.string().max(4000).parse(input.get('memo'))});});
        }}>
          <Field label="상태"><select name="status" defaultValue={project.status}>
            {Object.entries(statuses).slice(0,4).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></Field>
          <Field label="작업 메모"><textarea name="memo" maxLength={4000} key={query.data?.memo} defaultValue={query.data?.memo??''}/></Field>
          <Button type="submit" disabled={busy}>작업 내용 저장</Button>
        </form>
        <div className="two-fields">{(['before','after'] as const).map(kind=><Field key={kind} label={kind==='before'?'정리 전 사진':'정리 후 사진'}>
          <input type="file" accept="image/*" disabled={busy} onChange={event=>{
            const file=event.target.files?.[0];
            if(file) void task(async()=>{const image=await preparePhoto(file);await adapter.uploadPhoto(project.home_id,image.blob,image.width,image.height,kind,project.id);});
          }}/></Field>)}</div>
        <div className="row">
          <Button onClick={()=>setBuilder(!builder)}><FileText size={18}/> 보고서 작성</Button>
          {project.status==='completed'&&<Button onClick={()=>void task(async()=>{
            const {token,hash}=await newToken();
            await adapter.run('make_invitation',{target_home:project.home_id,hash,invite_role:null,target_project:project.id});
            setHandoff(location.origin+'/invite/'+token);
          })} disabled={busy}>인계 링크 만들기</Button>}
          <Button onClick={()=>setConfirm(true)} disabled={busy}>프로젝트 취소</Button>
        </div>
        {handoff&&<Field label="7일 인계 링크"><input value={handoff} readOnly onFocus={event=>event.target.select()}/></Field>}
        {builder&&home&&data&&<form className="stack" onSubmit={event=>{
          event.preventDefault();const input=new FormData(event.currentTarget);
          void task(async()=>{
            const title=nameSchema.parse(input.get('title'));
            await adapter.run('create_report',{project_id:project.id,title,report_data:{
              business:nameSchema.parse(input.get('business')),customer:customer?.name??'',date:project.scheduled_date??project.created_at.slice(0,10),
              maintenance:z.string().max(4000).parse(input.get('maintenance')),
              floors:data.floors.map(floor=>({name:floor.name,rooms:data.rooms.filter(room=>room.floor_id===floor.id&&room.room_type!=='unplaced')
                .map(({name,color,geometry})=>({name,color,geometry}))})),
              spaces:data.storage.filter(unit=>!unit.parent_id).map(unit=>({name:unit.name,memo:unit.memo,path:storagePath(home,data,unit)})),
              items:data.items.flatMap(item=>{const unit=data.storage.find(row=>row.id===item.storage_unit_id);
                return unit?[{name:item.name,quantity:item.quantity,path:storagePath(home,data,unit)}]:[];}),
            }});
            setBuilder(false);
          });
        }}>
          <Field label="보고서 제목"><input name="title" defaultValue={project.title+' 보고서'} required maxLength={100}/></Field>
          <Field label="업체 이름"><input name="business" required maxLength={100}/></Field>
          <Field label="유지 방법"><textarea name="maintenance" maxLength={4000} rows={4}/></Field>
          <Button className="primary" type="submit" disabled={busy}>보고서 저장</Button>
        </form>}
      </>}
      {query.data?.reports.map(report=><Link className="link-card" href={'/reports/'+report.id} key={report.id}><FileText size={17}/> {report.title}</Link>)}
      <ErrorLine message={error}/>
    </section>
    {confirm&&<Confirm title="프로젝트 취소" body="프로젝트를 보관하고 예약된 이용권을 반환해요." busy={busy} onClose={()=>setConfirm(false)}
      onConfirm={()=>void task(async()=>{await adapter.run('cancel_project',{project:project.id});setConfirm(false);})}/>}
  </>;
}
