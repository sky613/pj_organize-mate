import { createHmac } from 'node:crypto';
import { headers } from 'next/headers';
import { serviceSupabase } from './supabase-server';

export const validToken=/^[A-Za-z0-9_-]{43}$/;

export async function allowRequest() {
  const values=await headers();
  const ip=values.get('x-vercel-forwarded-for')?.split(',')[0]?.trim()
    ??values.get('x-real-ip')??'local';
  const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!secret)return false;
  const clientKey=createHmac('sha256',secret).update(ip).digest('hex');
  const {data}=await serviceSupabase().rpc('allow_public_request',{client_key:clientKey});
  return data===true;
}
