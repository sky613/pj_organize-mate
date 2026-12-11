import { notFound } from 'next/navigation';
import { App } from '@/components/app';

const routes = new Set([
  '', 'onboarding', 'login', 'home', 'homes/new', 'homes/:id', 'homes/:id/edit',
  'storage/new', 'storage/:id', 'storage/:id/edit', 'items/new', 'items/:id',
  'search', 'scan', 'labels', 'labels/print', 'profile', 'settings', 'professional',
  'professional/customers', 'professional/projects', 'professional/projects/new',
  'professional/projects/:id', 'professional/credits',
]);

export default async function Page({params}:{params:Promise<{path?:string[]}>}) {
  const {path=[]} = await params;
  const pattern = path.map(segment => /^[\da-f-]{36}$/i.test(segment) ? ':id' : segment).join('/');
  if (!routes.has(pattern)) notFound();
  return <App path={path}/>;
}
