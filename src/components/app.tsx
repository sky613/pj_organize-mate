'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Archive, Box, BriefcaseBusiness, Camera, House, LayoutGrid, Plus, QrCode, Search, UserRound } from 'lucide-react';
import { browserSupabase, hasSupabase } from '@/lib/supabase';
import { DemoAdapter } from '@/lib/demo';
import { SupabaseAdapter } from '@/lib/live';
import { AdapterContext, useAdapter, useHomeData, useHomes, useProfile, useSelection } from './state';
import { Button, Dialog, Empty, ErrorLine, Loading } from './ui';
import { HomeView, NewHome, SearchView } from './home';
import { ItemForm, StorageDetail, StorageForm } from './storage';
import { ProfileView } from './profile';
import { LabelsView, ScanView } from './labels';
import { ProfessionalView } from './professional';
import type { Home, HomeData } from '@/lib/model';
import { errorMessage } from '@/lib/model';

const demo = new DemoAdapter();
const live = new SupabaseAdapter();

export function App({path}:{path:string[]}) {
  const [client] = useState(()=>new QueryClient({defaultOptions:{queries:{refetchOnWindowFocus:'always',staleTime:30_000,retry:1}}}));
  const [mode,setMode] = useState<'loading'|'demo'|'live'>('loading');
  useEffect(()=>{
    let active=true;
    function apply(next:'demo'|'live') {
      if (active) setMode(next);
    }
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(()=>undefined);
    }
    if (!hasSupabase) { apply('demo'); return; }
    const db=browserSupabase();
    void db.auth.getSession().then(({data})=>apply(data.session?'live':'demo'),()=>apply('demo'));
    const listener=db.auth.onAuthStateChange((event,session)=>{
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        client.removeQueries({predicate:query=>query.queryKey.includes('live')});
        apply(session?'live':'demo');
      }
    });
    return ()=>{active=false;listener.data.subscription.unsubscribe();};
  },[client]);
  if (mode === 'loading') return <main className="content"><Loading/></main>;
  return <QueryClientProvider client={client}><AdapterContext.Provider value={mode==='demo'?demo:live}>
    <Suspense fallback={<main className="content"><Loading/></main>}><Shell path={path} mode={mode}/></Suspense>
  </AdapterContext.Provider></QueryClientProvider>;
}

function Shell({path,mode}:{path:string[];mode:'demo'|'live'}) {
  const router=useRouter();
  const [section='home',entry,action]=path;
  const [register,setRegister]=useState(false);
  const [living,setLiving]=useState(false);
  const [error,setError]=useState('');
  const {data:profile}=useProfile();
  const {data:homes=[],isPending,isError,refetch}=useHomes();
  const selected=useSelection(state=>state.homeIds[mode]);
  const setHome=useSelection(state=>state.setHome);
  const params=useSearchParams();
  const requested=(section==='homes' && entry!=='new'?entry:undefined) ?? params.get('home') ?? undefined;
  const preferred=homes.find(home=>home.id===requested) ?? homes.find(home=>home.id===selected) ?? homes[0];
  const needsLookup=['storage','items'].includes(section) && Boolean(entry && entry!=='new');
  const lookup=useHomeLookup(needsLookup?entry:undefined,section,homes,preferred);
  const home=lookup.home ?? preferred;
  const dataQuery=useHomeData(home?.id);
  const data=dataQuery.data;
  const context=home && data ? {home,data} : undefined;
  const queryHome=home?'?home='+home.id:'';
  const canWrite=home?.role !== 'viewer';

  async function startLive() {
    if (!hasSupabase) { router.push('/onboarding'); return; }
    if (section === 'onboarding' && living) return;
    setLiving(true);setError('');
    try {
      const db=browserSupabase();
      const current=await db.auth.getSession();
      if (!current.data.session) {
        const response=await db.auth.signInAnonymously();
        if (response.error) throw response.error;
      }
      router.push('/home');
    } catch (err) { setError(errorMessage(err)); }
    finally { setLiving(false); }
  }

  function withHome(render:(value:{home:Home;data:HomeData})=>React.ReactNode) {
    if (context) return render(context);
    if (isPending || (home && dataQuery.isPending) || lookup.pending) return <Loading/>;
    if (isError || (home && dataQuery.isError)) return <Empty title="집 정보를 불러오지 못했어요"><Button onClick={()=>home?dataQuery.refetch():refetch()}>다시 시도</Button></Empty>;
    return <Empty title="사진 한 장으로 시작해 보세요" description="집을 만들면 수납 공간과 물건을 정리할 수 있어요.">
      <Link className="button primary" href="/homes/new">집 만들기</Link></Empty>;
  }
  let screen:React.ReactNode;
  if (section==='homes' && entry==='new') screen=<NewHome onCreate={id=>setHome(mode,id)}/>;
  else if (section==='home' || section==='homes') screen=withHome(value=><HomeView {...value} homes={homes} edit={action==='edit'} onSelect={id=>setHome(mode,id)}/>);
  else if (section==='search') screen=withHome(value=><SearchView {...value}/>);
  else if (section==='storage') screen=withHome(({home,data})=>{
    const unit=data.storage.find(row=>row.id===entry);
    if (entry==='new' || action==='edit') return canWrite && (entry==='new' || unit)
      ? <StorageForm home={home} data={data} unit={unit} key={entry} /> : <Empty title="수납 공간을 수정할 수 없어요"/>;
    return unit?<StorageDetail home={home} data={data} unit={unit}/>:lookup.pending?<Loading/>:<Empty title="수납 공간을 찾을 수 없어요"/>;
  });
  else if (section==='items') screen=withHome(({home,data})=>{
    const item=data.items.find(row=>row.id===entry);
    return (entry==='new'||item) ? <ItemForm home={home} data={data} item={item} key={entry}/>
      :lookup.pending?<Loading/>:<Empty title="물건을 찾을 수 없어요"/>;
  });
  else if (section==='profile'||section==='settings'||section==='login'||section==='onboarding') {
    screen=<ProfileView section={section} startLive={startLive} busy={living} error={error}/>;
  }
  else if (section==='scan') screen=<ScanView/>;
  else if (section==='labels') screen=withHome(value=><LabelsView {...value} print={entry==='print'}/>);
  else if (section==='professional') screen=<ProfessionalView entry={entry} action={action} profile={profile}/>;

  const tabs=[
    {text:'우리 집',href:'/home',Icon:House,active:['home','homes','storage'].includes(section)},
    {text:'검색',href:'/search'+queryHome,Icon:Search,active:section==='search'},
    {text:'등록',Icon:Plus,active:false},
    {text:profile?.is_professional?'프로젝트':'정리용품',href:profile?.is_professional?'/professional':undefined,
      Icon:profile?.is_professional?BriefcaseBusiness:Box,active:section==='professional'},
    {text:'마이페이지',href:'/profile',Icon:UserRound,active:['profile','settings','login','onboarding'].includes(section)},
  ];
  return <>
    {mode==='demo' && <div className="demo-bar"><span><i/> 데모 · 저장되지 않음</span>
      <button onClick={startLive} disabled={living}>{living?'연결 중…':'실사용 시작'} <span aria-hidden>›</span></button>
    </div>}
    <header className="site-header"><div className="header-inner">
      <Link href="/home" className="brand"><span className="brand-mark"><Archive size={19}/></span> 정리 메이트</Link>
      <div className="row">
        <Link href="/scan" className="icon-button" aria-label="QR 스캔"><QrCode size={21}/></Link>
        <Link href="/profile" className="avatar" aria-label="마이페이지"><UserRound size={17}/></Link>
      </div>
    </div></header>
    <main className="content" id="main-content">{screen}{section!=='onboarding' && <ErrorLine message={error}/>}</main>
    <nav className="bottom-nav" aria-label="주 메뉴"><div>
      {tabs.map(({text,href,Icon,active})=>href?
        <Link key={text} href={href} aria-current={active?'page':undefined} className={active?'nav-active':''}><Icon size={22}/><span>{text}</span></Link>
        :text==='등록'?<button key={text} className="register-tab" onClick={()=>setRegister(true)}><span><Icon size={23}/></span>{text}</button>
        :<span className="nav-disabled" key={text} aria-disabled="true"><Icon size={22}/><span>{text}</span></span>)}
    </div></nav>
    {register && <Dialog title="무엇을 등록할까요?" onClose={()=>setRegister(false)} drawer>
      {canWrite ? <div className="action-grid">
        <Link className="button" href={(home?'/storage/new':'/homes/new')+queryHome} onClick={()=>setRegister(false)}><Camera size={21}/> 수납 공간</Link>
        <Link className="button" href={(home?'/items/new':'/homes/new')+queryHome} onClick={()=>setRegister(false)}><Box size={21}/> 물건</Link>
        <Link className="button" href="/homes/new" onClick={()=>setRegister(false)}><LayoutGrid size={20}/> 집</Link>
      </div> : <p>보기 전용 집에서는 등록할 수 없어요.</p>}
    </Dialog>}
  </>;
}

function useHomeLookup(id:string|undefined,section:string,homes:Home[],preferred:Home|undefined) {
  const [resolved,setResolved]=useState<{id:string;home?:Home}>();
  const list=useHomes();
  const adapter = useAdapter();
  useEffect(()=>{
    if (!id || !list.data) return;
    let active=true;
    const sorted=[...homes].sort((a,b)=>Number(b.id===preferred?.id)-Number(a.id===preferred?.id));
    void (async()=>{
      for (const home of sorted) {
        try {
          const data=await adapter.getHome(home.id);
          if ((section==='storage'?data.storage:data.items).some(entity=>entity.id===id)) {
            if (active) setResolved({id,home});
            return;
          }
        } catch { /* An inaccessible home cannot contain a readable entity. */ }
      }
      if (active) setResolved({id});
    })();
    return ()=>{active=false;};
  },[id,section,list.data,preferred?.id,adapter,homes]);
  return {home:resolved?.id===id?resolved?.home:undefined,pending:Boolean(id && resolved?.id!==id && list.isPending===false && !list.isError)};
}

