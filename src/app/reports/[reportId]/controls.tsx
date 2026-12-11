'use client';
import { useState } from 'react';
import { SupabaseAdapter } from '@/lib/live';
import { errorMessage } from '@/lib/model';
import { newToken } from '@/lib/tokens';
import { Button,ErrorLine,Field } from '@/components/ui';
const adapter=new SupabaseAdapter();
export function ReportControls({report,owner}:{report:string;owner:boolean}) {
  const [include,setInclude]=useState(false);
  const [link,setLink]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function share(revoke:boolean) {
    setBusy(true);setError('');
    try {
      const pair=revoke?null:await newToken();
      await adapter.run('share_report',{report,hash:pair?.hash??null,include_photos:include});
      setLink(pair?location.origin+'/reports/'+report+'?token='+pair.token:'');
    }catch(err){setError(errorMessage(err));}
    finally{setBusy(false);}
  }
  return <div className="stack no-print">
    <div className="row"><Button onClick={()=>window.print()}>인쇄 / PDF 저장</Button>
      {owner&&<><label className="row"><input type="checkbox" checked={include} onChange={event=>setInclude(event.target.checked)}/> 공개 링크에 사진 포함</label>
        <Button disabled={busy} onClick={()=>void share(false)}>공유 링크 만들기</Button>
        <Button disabled={busy} onClick={()=>void share(true)}>공유 폐기</Button></>}
    </div>
    {link&&<Field label="공유 링크"><input value={link} readOnly onFocus={event=>event.target.select()}/></Field>}
    <ErrorLine message={error}/>
  </div>;
}
