import { serverSupabase,serviceSupabase } from '@/lib/supabase-server';

export async function DELETE(request:Request) {
  const client=await serverSupabase();
  const user=client&&(await client.auth.getUser()).data.user;
  if(!user)return Response.json({code:'LOGIN_REQUIRED'},{status:401});
  if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({code:'FORBIDDEN'},{status:403});
  try {
    const service=serviceSupabase();
    const {data:homes,error}=await service.rpc('prepare_account_deletion',{actor:user.id});
    if(error)throw error;
    const bucket=service.storage.from('home-photos');
    for(const homeId of homes as string[]) {
      while(true) {
        const path='homes/'+homeId;
        const list=await bucket.list(path,{limit:100});
        if(list.error)throw list.error;
        if(!list.data.length)break;
        const removed=await bucket.remove(list.data.map(file=>path+'/'+file.name));
        if(removed.error||!removed.data.length)throw new Error('PHOTO_REMOVAL_FAILED');
      }
    }
    const result=await service.auth.admin.deleteUser(user.id);
    if(result.error)throw result.error;
    return Response.json({deleted:true});
  }catch{return Response.json({code:'DELETE_ACCOUNT_FAILED'},{status:500});}
}
