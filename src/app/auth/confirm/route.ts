import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverSupabase } from '@/lib/supabase-server';
import { localPath } from '@/lib/tokens';

export async function GET(request:Request) {
  const url=new URL(request.url);
  const client=await serverSupabase();
  const code=url.searchParams.get('code');
  const hash=url.searchParams.get('token_hash');
  const kind=z.enum(['email','email_change','magiclink','signup']).safeParse(url.searchParams.get('type'));
  const next=localPath(url.searchParams.get('next'));
  if(client&&code) {
    const result=await client.auth.exchangeCodeForSession(code);
    if(!result.error)return NextResponse.redirect(new URL(next,url));
  } else if(client&&hash&&kind.success) {
    const result=await client.auth.verifyOtp({token_hash:hash,type:kind.data});
    if(!result.error)return NextResponse.redirect(new URL(next,url));
  }
  return NextResponse.redirect(new URL('/login?error=confirmation',url));
}
