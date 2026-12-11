import { serverSupabase } from '@/lib/supabase-server';
import { validToken } from '@/lib/public-access';
import { InviteAccept } from './accept';
export const dynamic='force-dynamic';
export const metadata={title:'초대',referrer:'no-referrer',robots:{index:false,follow:false}};
export default async function Invitation({params}:{params:Promise<{token:string}>}) {
  const {token}=await params;
  const client=await serverSupabase();
  const data=client&&validToken.test(token)?(await client.rpc('preview_invitation',{token})).data:null;
  const user=client?(await client.auth.getUser()).data.user:null;
  return <main className="content"><section className="panel form-panel stack">
    {data?<InviteAccept token={token} invitation={data} connected={Boolean(user?.email_confirmed_at&&!user.is_anonymous)}/>
      :<h1>만료되었거나 이미 사용된 초대 링크예요</h1>}
  </section></main>;
}
