'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, X } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';

export function Button({className='',type='button',...props}:React.ComponentProps<'button'>) {
  return <button type={type} className={'button '+className} {...props}/>;
}
export function Field({label,children}:{label:string;children:React.ReactNode}) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
export function PageTitle({title,description,back='/home'}:{title:string;description?:string;back?:string}) {
  return <header className="page-title">
    <Link href={back} className="icon-button" aria-label="뒤로"><ArrowLeft size={21}/></Link>
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
  </header>;
}
export function Empty({title,description,children}:{title:string;description?:string;children?:React.ReactNode}) {
  return <div className="empty"><h2>{title}</h2>{description && <p>{description}</p>}{children}</div>;
}
export function ErrorLine({message}:{message:string}) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}
export function Loading() {
  return <div className="loading" role="status" aria-label="불러오는 중"><div/><div/><div/></div>;
}

export function Dialog({title,children,onClose,drawer=false}:{title:string;children:React.ReactNode;onClose:()=>void;drawer?:boolean}) {
  return <DialogPrimitive.Root open onOpenChange={open=>{if(!open)onClose();}}>
    <DialogPrimitive.Portal><DialogPrimitive.Overlay className="dialog-overlay"/>
      <DialogPrimitive.Content className={drawer?'dialog drawer':'dialog'} aria-describedby={undefined}>
    <section>
      <header className="spread"><DialogPrimitive.Title asChild><h2>{title}</h2></DialogPrimitive.Title>
        <DialogPrimitive.Close className="icon-button" aria-label="닫기"><X size={21}/></DialogPrimitive.Close></header>
      {children}
    </section>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}

export function Confirm({title,body,onConfirm,onClose,busy}:{title:string;body:string;onConfirm:()=>void;onClose:()=>void;busy?:boolean}) {
  return <Dialog title={title} onClose={onClose}><p>{body}</p>
    <div className="row end"><Button onClick={onClose} disabled={busy}>취소</Button>
      <Button className="danger" onClick={onConfirm} disabled={busy}>삭제</Button></div>
  </Dialog>;
}

export function useUnsaved(dirty:boolean) {
  useEffect(() => {
    if (!dirty) return;
    function unload(event:BeforeUnloadEvent) { event.preventDefault(); }
    function follow(event:MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (anchor && !window.confirm('저장하지 않은 변경 사항이 있어요. 이동할까요?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('beforeunload',unload);
    document.addEventListener('click',follow,true);
    return () => { window.removeEventListener('beforeunload',unload); document.removeEventListener('click',follow,true); };
  },[dirty]);
}
