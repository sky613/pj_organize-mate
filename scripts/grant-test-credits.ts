import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const input=z.object({user:z.uuid(),quantity:z.coerce.number().int().min(1).max(1000),request:z.uuid()}).safeParse({
  user:process.argv[2],quantity:process.argv[3],request:process.argv[4],
});
const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!input.success||!url||!key) {
  console.error('환경 변수와 사용자 UUID, 장수, 요청 UUID가 필요합니다.');
  process.exit(1);
}
const {user,quantity,request}=input.data;
const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const result=await client.from('project_credits').upsert({
  user_id:user,amount:quantity,transaction_type:'grant',source:'test',idempotency_key:'test:'+request,
},{onConflict:'user_id,idempotency_key',ignoreDuplicates:true});
if(result.error) {
  console.error('이용권 원장을 갱신하지 못했습니다.');
  process.exitCode=1;
}else console.log('이용권 지급 요청을 처리했습니다.');
