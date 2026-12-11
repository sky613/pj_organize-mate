import { createBrowserClient } from '@supabase/ssr';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const hasSupabase = Boolean(url && key);

export function browserSupabase() {
  if (!url || !key) throw new Error('SUPABASE_NOT_CONFIGURED');
  return createBrowserClient(url, key);
}
