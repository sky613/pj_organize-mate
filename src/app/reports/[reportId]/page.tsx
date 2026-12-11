import Link from 'next/link';
import { z } from 'zod';
import { serverSupabase,serviceSupabase } from '@/lib/supabase-server';
import { validToken } from '@/lib/public-access';
import { dateLabel } from '@/lib/model';
import { ReportControls } from './controls';

export const dynamic='force-dynamic';
export const metadata={title:'정리 보고서',referrer:'no-referrer',robots:{index:false,follow:false}};
const reportSchema=z.object({
  business:z.string(),customer:z.string(),date:z.iso.date(),maintenance:z.string(),
  floors:z.array(z.object({name:z.string(),rooms:z.array(z.object({name:z.string(),color:z.string().regex(/^#[\da-f]{6}$/i),
    geometry:z.object({x:z.number(),y:z.number(),w:z.number(),h:z.number(),rotation:z.number()})}))})),
  spaces:z.array(z.object({name:z.string(),memo:z.string(),path:z.string()})),
  items:z.array(z.object({name:z.string(),quantity:z.number(),path:z.string()})),
});
type Photo={kind:string;path:string};
export default async function ReportPage({params,searchParams}:{params:Promise<{reportId:string}>;searchParams:Promise<{token?:string}>}) {
  const {reportId}=await params;
  const {token}=await searchParams;
  const db=await serverSupabase();
  if(!db||!z.uuid().safeParse(reportId).success)return <main className="content"><h1>보고서를 열 수 없어요</h1></main>;
  const access=await db.from('reports').select('title,report_data,home_id,project_id').eq('id',reportId).maybeSingle();
  let row: {title:string;report_data:unknown}|null=access.data;
  let photos:Photo[]=[];
  let owner=false;
  let visiblePhotos:{kind:string;url:string}[]=[];
  if(access.data) {
    const {data:role}=await db.rpc('home_role',{target_home:access.data.home_id});
    owner=role==='owner';
    const data=await db.from('photos').select('path:object_path,kind').eq('project_id',access.data.project_id).in('kind',['before','after']);
    photos=data.data??[];
  }else if(typeof token==='string'&&validToken.test(token)) {
    const shared=await db.rpc('public_report',{report:reportId,token});
    row=shared.data;photos=shared.data?.photos??[];
  }
  const report=reportSchema.safeParse(row?.report_data);
  if(!row||!report.success)return <main className="content"><section className="panel form-panel stack">
    <h1>보고서를 열 수 없어요</h1><Link className="button" href={'/login?next='+encodeURIComponent('/reports/'+reportId)}>로그인</Link>
  </section></main>;
  if(photos.length) {
    try {
      const storage=access.data?db.storage:serviceSupabase().storage;
      const signed=await storage.from('home-photos').createSignedUrls(photos.map(photo=>photo.path),3600);
      const urls=new Map(signed.data?.map(entry=>[entry.path,entry.signedUrl]));
      visiblePhotos=photos.flatMap(photo=>{const url=urls.get(photo.path);return url?[{kind:photo.kind,url}]:[];});
    }catch { /* Reports remain readable when a photo is unavailable. */ }
  }
  const value=report.data;
  return <main className="content"><article className="panel form-panel stack">
    <ReportControls report={reportId} owner={owner}/>
    <h1>{row.title}</h1><p>{value.business} · {value.customer} · {dateLabel(value.date)}</p>
    {visiblePhotos.length>0&&<section className="stack"><h2>정리 전후 사진</h2><div className="report-photos">
      {visiblePhotos.map(photo=><figure key={photo.url}><img src={photo.url} alt={photo.kind==='before'?'정리 전':'정리 후'}/>
        <figcaption>{photo.kind==='before'?'정리 전':'정리 후'}</figcaption></figure>)}</div></section>}
    <section className="stack"><h2>집 지도</h2>{value.floors.map((floor,index)=><div key={index}><h3>{floor.name}</h3>
      <div className="report-map">{floor.rooms.map((room,i)=>{
        const g=room.geometry;
        return <span key={i} style={{left:g.x/5.3+'%',top:g.y/3.6+'%',width:g.w/5.3+'%',height:g.h/3.6+'%',
          backgroundColor:room.color,transform:'rotate('+g.rotation+'deg)'}}>{room.name}</span>;
      })}</div></div>)}</section>
    <section className="stack"><h2>수납별 정리 결과</h2>{value.spaces.map((space,index)=><div key={index}><h3>{space.name}</h3><p>{space.path}</p><p className="preserve">{space.memo}</p></div>)}</section>
    <section className="stack"><h2>물건 위치</h2>{value.items.map((item,index)=><div key={index}><strong>{item.name} · {item.quantity}개</strong><p>{item.path}</p></div>)}</section>
    <section><h2>유지 방법</h2><p className="preserve">{value.maintenance}</p></section>
  </article></main>;
}
