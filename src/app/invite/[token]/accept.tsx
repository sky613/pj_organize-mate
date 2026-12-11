'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SupabaseAdapter } from '@/lib/live';
import { errorMessage } from '@/lib/model';
import { Button,ErrorLine } from '@/components/ui';
const adapter=new SupabaseAdapter();
export function InviteAccept({token,invitation,connected}:{token:string;invitation:{home:string;type:string;title?:string;role?:string;rooms?:number;storage?:number;items?:number};connected:boolean}) {
  const router=useRouter();
  const [viewer,setViewer]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const handoff=invitation.type==='handoff';
  async function accept() {
    setBusy(true);setError('');
    try {
      const home=await adapter.run<string>(handoff?'accept_handoff':'accept_invitation',handoff?{token,allow_pro_viewer:viewer}:{token});
      router.replace('/homes/'+home);
    } catch(err){setError(errorMessage(err));}
    finally {setBusy(false);}
  }
  return <>
    <h1>{handoff?'정리 결과 인계':'가족 초대'}</h1>
    <p>{invitation.title??invitation.home}</p>
    {handoff?<p>방 {invitation.rooms}개 · 수납 {invitation.storage}개 · 물건 {invitation.items}개</p>:<p>{invitation.role==='viewer'?'보기':'편집'} 권한으로 참여할 수 있어요.</p>}
    {connected?<>{handoff&&<label className="row"><input type="checkbox" checked={viewer} onChange={event=>setViewer(event.target.checked)}/> 전문가에게 보기 권한 유지</label>}
      <Button className="primary" disabled={busy} onClick={accept}>{handoff?'인계 승인':'초대 수락'}</Button></>
      :<Link href={'/login?next='+encodeURIComponent('/invite/'+token)} className="button primary">이메일로 계속하기</Link>}
    <ErrorLine message={error}/>
  </>;
}
