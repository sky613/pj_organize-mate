'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter,useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Archive, BriefcaseBusiness, Download, House, Mail, QrCode, Settings, UsersRound } from 'lucide-react';
import { z } from 'zod';
import { browserSupabase,hasSupabase } from '@/lib/supabase';
import { localPath,newToken } from '@/lib/tokens';
import { dateLabel,errorMessage,nameSchema } from '@/lib/model';
import type { Home,Role } from '@/lib/model';
import { useAdapter,useHomes,useProfile,useRefresh,useSelection } from './state';
import { Button,Confirm,Empty,ErrorLine,Field,Loading,PageTitle } from './ui';

export function ProfileView({section,startLive,busy,error}:{
  section:string;startLive:()=>void;busy:boolean;error:string;
}) {
  const adapter=useAdapter();
  const query=useProfile();
  const profile=query.data;
  const refresh=useRefresh();
  const params=useSearchParams();
  const router=useRouter();
  const [message,setMessage]=useState('');
  const [failure,setFailure]=useState('');
  const [working,setWorking]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const {data:homes=[]}=useHomes();
  const chosen=useSelection(state=>state.homeIds[adapter.mode]);
  const home=homes.find(entry=>entry.id===chosen)??homes[0];
  const redirect=localPath(params.get('next'));
  const emailOnly=section==='login';
  async function run(action:()=>Promise<void>) {
    setWorking(true);setFailure('');setMessage('');
    try{await action();}
    catch(err){setFailure(errorMessage(err));}
    finally{setWorking(false);}
  }
  async function email(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    await run(async()=>{
      const address=z.email().parse(values.get('email'));
      const callback=location.origin+'/auth/confirm?next='+encodeURIComponent(redirect);
      if (adapter.mode==='live'&&profile?.anonymous) await adapter.linkEmail(address,callback);
      else {
        const result=await browserSupabase().auth.signInWithOtp({email:address,options:{emailRedirectTo:callback}});
        if(result.error)throw result.error;
      }
      setMessage('이메일로 보낸 링크를 열어 계속해 주세요.');
    });
  }
  if(section==='onboarding'||emailOnly) return <>
    <PageTitle title={emailOnly?'이메일로 계속하기':'정리 메이트 시작하기'}/>
    <section className="panel form-panel stack">
      {section==='onboarding'&&<><p>사진으로 수납을 기록하고 우리 집 지도에서 물건을 찾아보세요.</p>
        {hasSupabase?<Button className="primary" disabled={busy} onClick={startLive}>실사용 시작</Button>
          :<p className="muted">이 환경에는 실사용 저장소가 연결되어 있지 않아요. 데모를 둘러볼 수 있어요.</p>}
        <Link className="button" href="/home">데모 둘러보기</Link><ErrorLine message={error}/>
      </>}
      {hasSupabase&&<form className="stack" onSubmit={email}>
        <Field label="이메일"><input required name="email" type="email" autoComplete="email" placeholder="name@example.com"/></Field>
        <Button type="submit" className={emailOnly?'primary':''} disabled={working}><Mail size={18}/> 이메일 링크 보내기</Button>
        <p role="status">{message}</p>
        <ErrorLine message={failure || (params.has('error')?'확인 링크를 사용할 수 없어요. 새로 요청해 주세요.':'')}/>
      </form>}
      {!hasSupabase&&emailOnly&&<p>실사용 저장소가 연결되어 있지 않아요.</p>}
    </section>
  </>;
  if(query.isPending)return <Loading/>;
  if(query.isError)return <Empty title="프로필을 불러오지 못했어요"><Button onClick={()=>query.refetch()}>다시 시도</Button></Empty>;
  return <>
    <PageTitle title={section==='settings'?'설정':'마이페이지'}/>
    <section className="panel form-panel stack">
      {section==='profile'?<>
        <form className="stack" onSubmit={event=>{
          event.preventDefault();const values=new FormData(event.currentTarget);
          void run(async()=>{await adapter.updateProfile(nameSchema.parse(values.get('name')));await refresh();setMessage('이름을 저장했어요.');});
        }}>
          <Field label="표시 이름"><input name="name" required maxLength={100} defaultValue={profile?.display_name} placeholder="이름 또는 별명"/></Field>
          <Button type="submit" disabled={working}>이름 저장</Button>
        </form>
        {adapter.mode==='live'&&profile?.anonymous&&<Link href="/login?next=/profile" className="link-card"><Mail size={19}/> 이메일 연결</Link>}
        {profile?.email&&!profile.anonymous&&<p className="muted">{profile.email}</p>}
        {home&&<Link className="link-card" href={'/labels?home='+home.id}><QrCode size={19}/> QR 라벨</Link>}
        <Link className="link-card" href="/homes/new"><House size={19}/> 집 추가</Link>
        {adapter.mode==='demo'||profile?.is_professional?<Link className="link-card" href="/professional"><BriefcaseBusiness size={19}/>
          {adapter.mode==='demo'?'전문가 프로젝트 데모':'전문가 프로젝트'}</Link>
          :<Button onClick={()=>void run(async()=>{await adapter.run('enable_professional');await refresh();router.push('/professional');})} disabled={working}>전문가 모드 활성화</Button>}
        <Link className="link-card" href="/settings"><Settings size={19}/> 설정</Link>
      </>:<>
        <Button onClick={()=>void run(()=>adapter.exportData())} disabled={working}><Download size={19}/> 데이터와 사진 내보내기</Button>
        {adapter.mode==='live'&&<Button onClick={()=>setConfirm(true)} disabled={working}>계정 삭제</Button>}
      </>}
      <p role="status">{message}</p><ErrorLine message={failure}/>
    </section>
    {section==='settings'&&home?.role==='owner'&&adapter.mode==='live'&&<Family home={home} connected={!profile?.anonymous}/>}
    {confirm&&<Confirm title="계정 삭제" body="계정과 소유한 집, 해당 집의 사진이 영구 삭제돼요." busy={working}
      onClose={()=>setConfirm(false)} onConfirm={()=>void run(async()=>{await adapter.run('delete_account');setConfirm(false);router.replace('/');})}/>}
  </>;
}

type Member={id:string;user_id:string;role:Exclude<Role,'owner'>};
type Invite={id:string;role:string;expires_at:string;accepted_at:string|null;revoked_at:string|null};

function Family({home,connected}:{home:Home;connected:boolean}) {
  const adapter=useAdapter();
  const refresh=useRefresh();
  const [link,setLink]=useState('');
  const [error,setError]=useState('');
  const [removing,setRemoving]=useState('');
  const [busy,setBusy]=useState(false);
  const data=useQuery({queryKey:['members',adapter.mode,home.id],queryFn:async()=>({
    members:await adapter.list<Member>('members',home.id),invites:await adapter.list<Invite>('invitations',home.id),
  })});
  async function task(action:()=>Promise<unknown>) {
    setError('');setBusy(true);
    try{await action();await refresh();}
    catch(err){setError(errorMessage(err));}
    finally{setBusy(false);}
  }
  return <section className="panel form-panel stack mt-4">
    <h2 className="row"><UsersRound size={20}/> {home.name} 가족 공유</h2>
    {connected?<form className="row" onSubmit={event=>{
      event.preventDefault();const raw=new FormData(event.currentTarget).get('role');
      void task(async()=>{
        const role=z.enum(['editor','viewer']).parse(raw);
        const token=await newToken();
        await adapter.run('make_invitation',{target_home:home.id,hash:token.hash,invite_role:role});
        setLink(location.origin+'/invite/'+token.token);
      });
    }}><Field label="초대 권한"><select name="role"><option value="viewer">보기</option><option value="editor">편집</option></select></Field>
      <Button className="primary" type="submit" disabled={busy}>7일 초대 링크 만들기</Button></form>
      :<Link className="button" href="/login?next=/settings">이메일 연결</Link>}
    {link&&<Field label="초대 링크"><input readOnly value={link} onFocus={event=>event.target.select()}/></Field>}
    {data.data?.invites.filter(entry=>!entry.revoked_at&&!entry.accepted_at&&Date.parse(entry.expires_at)>Date.now()).map(entry=>
      <div className="spread" key={entry.id}><span>{entry.role==='editor'?'편집':'보기'} · {dateLabel(entry.expires_at)} 만료</span>
        <Button disabled={busy} onClick={()=>void task(()=>adapter.run('revoke_invitation',{invite_id:entry.id}))}>초대 취소</Button></div>)}
    {data.data?.members.map(member=><div className="spread" key={member.id}>
      <span className="row"><Archive size={16}/> 구성원 {member.user_id.slice(0,6)}</span>
      <Field label="권한"><select value={member.role} disabled={busy} onChange={event=>void task(()=>adapter.run('edit_member',{id:member.id,role:event.target.value}))}>
        <option value="viewer">보기</option><option value="editor">편집</option></select></Field>
      <Button disabled={busy} onClick={()=>setRemoving(member.id)}>제거</Button>
    </div>)}
    {data.isPending&&<Loading/>}{data.isError&&<Button onClick={()=>data.refetch()}>다시 시도</Button>}
    <ErrorLine message={error}/>
    {removing&&<Confirm title="구성원 제거" body="이 구성원은 더 이상 집에 접근할 수 없어요." onClose={()=>setRemoving('')} busy={busy}
      onConfirm={()=>void task(async()=>{await adapter.run('remove_member',{id:removing});setRemoving('');})}/>}
  </section>;
}
