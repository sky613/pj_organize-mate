'use client';

import { createContext, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DataAdapter } from '@/lib/adapter';

type Selection = {
  homeIds: Record<string,string>;
  setHome: (mode:string,id:string) => void;
  layout: 'map'|'list';
  setLayout: (layout:'map'|'list')=>void;
};
export const useSelection = create<Selection>()(persist(set=>({
  homeIds:{},setHome:(mode,id)=>set(state=>({homeIds:{...state.homeIds,[mode]:id}})),
  layout:'map',setLayout:layout=>set({layout}),
}),{name:'organize-mate-selection'}));

export const AdapterContext = createContext<DataAdapter|null>(null);
export function useAdapter() {
  const adapter=useContext(AdapterContext);
  if (!adapter) throw new Error('DataAdapter context missing');
  return adapter;
}
export function useHomeData(homeId?:string) {
  const adapter=useAdapter();
  return useQuery({queryKey:['home',adapter.mode,homeId],enabled:Boolean(homeId),queryFn:()=>adapter.getHome(homeId!)});
}
export function useHomes() {
  const adapter=useAdapter();
  return useQuery({queryKey:['homes',adapter.mode],queryFn:()=>adapter.listHomes()});
}
export function useProfile() {
  const adapter=useAdapter();
  return useQuery({queryKey:['profile',adapter.mode],queryFn:()=>adapter.profile()});
}
export function useRefresh() {
  const query=useQueryClient();
  return async () => {
    await Promise.all(['home','homes','search','profile','professional','members','labels'].map(key=>query.invalidateQueries({queryKey:[key]})));
  };
}
