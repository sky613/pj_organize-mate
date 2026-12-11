import type { Floor, Home, HomeData, Item, ItemInput, Layout, Photo, Profile, StorageInput } from './model';
import type { z } from 'zod';
import type { homeSchema } from './model';

export type Feature = 'labels'|'members'|'invitations'|'customers'|'projects'|'credits'|'reports';
export interface DataAdapter {
  readonly mode: 'demo' | 'live';
  listHomes(): Promise<Home[]>;
  getHome(id: string): Promise<HomeData>;
  createHome(input: z.input<typeof homeSchema>): Promise<string>;
  addFloor(homeId: string, name: string, floorNumber: number): Promise<Floor>;
  saveLayout(layout: Layout): Promise<number>;
  saveStorage(input: StorageInput): Promise<string>;
  removeStorage(id: string): Promise<void>;
  saveItems(input: ItemInput[], existingId?: string, photoId?: string | null): Promise<void>;
  removeItem(id: string): Promise<void>;
  searchItems(homeId: string, query: string): Promise<Item[]>;
  uploadPhoto(homeId: string, image: Blob, width: number, height: number, kind?: string, projectId?: string): Promise<Photo>;
  removePhoto(photo: Photo): Promise<void>;
  profile(): Promise<Profile>;
  updateProfile(name: string): Promise<void>;
  linkEmail(email: string, redirect: string): Promise<void>;
  exportData(): Promise<void>;
  list<T>(resource: Feature, key?: string): Promise<T[]>;
  run<T>(action: string, input?: Record<string,unknown>): Promise<T>;
}
