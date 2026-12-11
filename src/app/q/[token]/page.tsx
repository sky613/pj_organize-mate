import Link from 'next/link';
import { redirect } from 'next/navigation';
import { allowRequest,validToken } from '@/lib/public-access';
import { serverSupabase,serviceSupabase } from '@/lib/supabase-server';

export const dynamic='force-dynamic';
export const metadata={title:'수납 QR',referrer:'no-referrer',robots:{index:false,follow:false}};
type Result={state:string;storage?:string;home?:string;name?:string;items?:{name:string;quantity:number}[];photo?:string};
export default async function QR({params}:{params:Promise<{token:string}>}) {
  const {token}=await params;
  const db=await serverSupabase();
  let result:Result={state:'missing'};
  let photo:string|undefined;
  if(db&&validToken.test(token)){
    if(!await allowRequest())return <main className="content"><h1>잠시 후 다시 시도해 주세요</h1></main>;
    const auth=await db.auth.getUser();
    const service=serviceSupabase();
    const resolved=await service.rpc('resolve_label',{token,actor:auth.data.user?.id??null});
    if(resolved.data)result=resolved.data;
    if(result.state==='public'&&result.photo)photo=(await service.storage.from('home-photos').createSignedUrl(result.photo,3600)).data?.signedUrl;
  }
  if(result.state==='private')redirect('/storage/'+result.storage+'?home='+result.home);
  const title={missing:'QR 라벨을 찾을 수 없어요',revoked:'사용 중지된 라벨이에요',login:'로그인해서 수납 공간을 열어 주세요',unassigned:'연결할 수납 공간을 선택하세요'}[result.state];
  return <main className="content"><section className="panel form-panel stack">
    <h1>{result.name??title}</h1>
    {result.state==='public'&&<>
      {photo&&<div className="photo-frame"><img src={photo} alt="공개된 수납 사진"/></div>}
      {result.items?.map((item,index)=><p key={index}>{item.name} · {item.quantity}개</p>)}
    </>}
    {result.state==='login'&&<Link href={'/login?next='+encodeURIComponent('/q/'+token)} className="button primary">로그인</Link>}
    {result.state==='unassigned'&&<Link href={'/labels?link='+token} className="button primary">내 수납에 연결</Link>}
    <Link href="/home" className="button">우리 집으로</Link>
  </section></main>;
}
