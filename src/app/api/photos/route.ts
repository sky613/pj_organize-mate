import sharp from 'sharp';
import { z } from 'zod';
import { serverSupabase,serviceSupabase } from '@/lib/supabase-server';

export const runtime='nodejs';
const maxBytes=10*1024*1024;
const inputSchema=z.object({
  homeId:z.uuid(),projectId:z.uuid().optional(),
  width:z.coerce.number().int().min(1).max(1600),height:z.coerce.number().int().min(1).max(1600),
  kind:z.enum(['storage','item','before','after','cover']),
});
const response=(code:string,status:number)=>Response.json({code},{status});

async function parseBody(request:Request) {
  if(!request.body)return null;
  const reader=request.body.getReader();
  const chunks:ArrayBuffer[]=[];
  let size=0;
  while(true) {
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>maxBytes+16384){await reader.cancel();return null;}
    chunks.push(new Uint8Array(value).buffer);
  }
  return new Response(new Blob(chunks),{headers:{'content-type':request.headers.get('content-type')??''}}).formData();
}

export async function POST(request:Request) {
  const client=await serverSupabase();
  const user=client&&(await client.auth.getUser()).data.user;
  if(!client||!user)return response('LOGIN_REQUIRED',401);
  if(request.headers.get('origin')!==new URL(request.url).origin)return response('FORBIDDEN',403);
  if(Number(request.headers.get('content-length'))>maxBytes+16384)return response('PHOTO_TOO_LARGE',413);
  const form=await parseBody(request).catch(()=>null);
  if(!form)return response('INVALID_PHOTO',400);
  const parsed=inputSchema.safeParse({
    homeId:form.get('homeId'),projectId:form.get('projectId')??undefined,
    width:form.get('width'),height:form.get('height'),kind:form.get('kind'),
  });
  const photo=form.get('photo');
  if(!parsed.success||!(photo instanceof File)||photo.type!=='image/webp'||photo.size<16||photo.size>maxBytes) {
    return response('INVALID_PHOTO',400);
  }
  const {homeId,projectId,width,height,kind}=parsed.data;
  const {data:role}=await client.rpc('home_role',{target_home:homeId});
  if(role!=='owner'&&role!=='editor')return response('FORBIDDEN',403);
  if(projectId) {
    const {data}=await client.from('projects').select('id').eq('id',projectId).eq('home_id',homeId).maybeSingle();
    if(!data)return response('FORBIDDEN',403);
  }
  let image:Buffer;
  try {
    const processor=sharp(await photo.arrayBuffer(),{limitInputPixels:1600*1600,failOn:'warning'});
    const metadata=await processor.metadata();
    if(metadata.format!=='webp'||metadata.width!==width||metadata.height!==height||(metadata.pages??1)!==1) {
      return response('INVALID_PHOTO',400);
    }
    image=await processor.webp({quality:88}).toBuffer();
  }catch{return response('INVALID_PHOTO',400);}
  if(image.byteLength>maxBytes)return response('PHOTO_TOO_LARGE',413);
  let service;
  try{service=serviceSupabase();}catch{return response('SUPABASE_NOT_CONFIGURED',503);}
  const id=crypto.randomUUID();
  const reserved=await service.rpc('reserve_photo',{
    actor:user.id,photo_id:id,target_home:homeId,target_project:projectId??null,photo_kind:kind,
    pixel_width:width,pixel_height:height,bytes:image.byteLength,
  });
  if(reserved.error)return response(reserved.error.message.match(/^LIMIT_EXCEEDED:photo_storage_mb$/)?.[0]??'PHOTO_UPLOAD_FAILED',400);
  const path='homes/'+homeId+'/'+id+'.webp';
  const bucket=service.storage.from('home-photos');
  const uploaded=await bucket.upload(path,image,{contentType:'image/webp'});
  if(uploaded.error){
    await service.from('photos').delete().eq('id',id);
    return response('PHOTO_UPLOAD_FAILED',502);
  }
  const signed=await client.storage.from('home-photos').createSignedUrl(path,3600);
  return Response.json({id,object_path:path,width,height,kind,project_id:projectId,url:signed.data?.signedUrl});
}

export async function DELETE(request:Request) {
  const client=await serverSupabase();
  if(!client||!(await client.auth.getUser()).data.user)return response('LOGIN_REQUIRED',401);
  const url=new URL(request.url);
  if(request.headers.get('origin')!==url.origin)return response('FORBIDDEN',403);
  const id=z.uuid().safeParse(url.searchParams.get('id'));
  if(!id.success)return response('INVALID_PHOTO',400);
  const row=await client.from('photos').select('home_id,object_path').eq('id',id.data).maybeSingle();
  if(row.error)return response('PHOTO_REMOVAL_FAILED',502);
  if(!row.data)return Response.json({deleted:true});
  const role=await client.rpc('home_role',{target_home:row.data.home_id});
  if(role.data!=='owner'&&role.data!=='editor')return response('FORBIDDEN',403);
  try {
    const service=serviceSupabase();
    const removed=await service.storage.from('home-photos').remove([row.data.object_path]);
    if(removed.error)return response('PHOTO_REMOVAL_FAILED',502);
    const metadata=await service.from('photos').delete().eq('id',id.data);
    if(metadata.error)return response('PHOTO_REMOVAL_FAILED',502);
    return Response.json({deleted:true});
  }catch {return response('PHOTO_REMOVAL_FAILED',502);}
}
