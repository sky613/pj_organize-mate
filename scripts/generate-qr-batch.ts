import { createClient } from '@supabase/supabase-js';
import { createHash,randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { z } from 'zod';

const input=z.object({
  quantity:z.coerce.number().int().min(1).max(1000),creator:z.uuid(),site:z.url().refine(value=>new URL(value).protocol==='https:'),
}).safeParse({quantity:process.argv[2],creator:process.argv[3],site:process.argv[4]});
const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!input.success||!url||!key) {
  console.error('환경 변수와 수량, 생성자 UUID, HTTPS 사이트 주소가 필요합니다.');
  process.exit(1);
}
const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const {quantity,creator,site}=input.data;
const batch=crypto.randomUUID();
const entries=Array.from({length:quantity},()=>randomBytes(32).toString('base64url'));
const output='qr-batch-'+batch+'.csv';
await writeFile(output,'number,url\n'+entries.map((token,index)=>(index+1)+','+new URL('/q/'+token,site)).join('\n')+'\n',{flag:'wx',mode:0o600});
const inserted=await client.rpc('register_qr_batch',{batch,creator,hashes:entries.map(token=>createHash('sha256').update(token).digest('hex'))});
if(inserted.error){
  console.error('배치를 등록하지 못했습니다. 출력된 CSV는 활성화되지 않았습니다.');
  process.exitCode=1;
}else console.log('QR 배치 CSV를 생성했습니다.');
