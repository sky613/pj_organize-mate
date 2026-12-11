import { z } from 'zod';

export type Role = 'owner' | 'editor' | 'viewer';
export type Rect = { x: number; y: number; w: number; h: number };
export type Geometry = Rect & { rotation: 0 | 90 | 180 | 270 };
export type Viewport = { x: number; y: number; zoom: number };
export type Home = { id: string; name: string; home_type: string; owner_id: string; role: Role };
export type Floor = { id: string; home_id: string; name: string; floor_number: number; sort_order: number; version: number; viewport: Viewport };
export type Room = { id: string; home_id: string; floor_id: string; name: string; room_type: string; geometry: Geometry; color: string };
export type Storage = { id: string; home_id: string; room_id: string; parent_id: string | null; name: string; storage_type: string; geometry: Geometry | null; region: Rect | null; photo_id: string | null; memo: string; sort_order: number; updated_at: string };
export type Item = { id: string; home_id: string; storage_unit_id: string; name: string; quantity: number; category: string; tags: string[]; memo: string; photo_id: string | null; purchase_date: string | null; expiration_date: string | null };
export type Photo = { id: string; object_path: string; width: number; height: number; url?: string; project_id?: string | null; kind?: string };
export type HomeData = { floors: Floor[]; rooms: Room[]; storage: Storage[]; items: Item[]; photos: Photo[] };
export type Profile = { display_name: string; is_professional: boolean; email?: string; anonymous: boolean };
export type Layout = { floor: Floor; rooms: Room[]; storage: Storage[]; removedRooms: string[]; removedStorage: string[] };
export type RegionDraft = { id: string; region: Rect; sort_order: number; item: string };

export const nameSchema = z.string().trim().min(1, '이름을 입력해 주세요.').max(100);
export const homeSchema = z.object({
  name: nameSchema,
  type: z.enum(['apartment','house','studio','other']),
  floors: z.number().int().min(1).max(20),
});
export const itemSchema = z.object({
  name: nameSchema,
  storage_unit_id: z.uuid(),
  quantity: z.number().int().min(1).max(999999),
  category: z.string().trim().max(100),
  tags: z.array(z.string().trim().min(1).max(50)).max(30),
  memo: z.string().max(4000),
  purchase_date: z.iso.date().nullable(),
  expiration_date: z.iso.date().nullable(),
});
export const storageSchema = z.object({
  id: z.uuid(),
  room_id: z.uuid(),
  name: nameSchema,
  memo: z.string().max(4000),
  photo_id: z.uuid().nullable(),
  regions: z.array(z.object({
    id: z.uuid(),
    sort_order: z.number().int().positive(),
    item: z.string().trim().max(100),
    region: z.object({ x:z.number().min(0), y:z.number().min(0), w:z.number().positive(), h:z.number().positive() })
      .refine(r => r.x + r.w <= 1 && r.y + r.h <= 1, '사진 안에 칸을 배치해 주세요.'),
  })).max(100).optional(),
});
export type StorageInput = z.input<typeof storageSchema>;
export type ItemInput = z.input<typeof itemSchema>;
export const initialViewport: Viewport = { x: 0, y: 0, zoom: 1 };
export const roomTemplates = [
  { name: '거실', color: '#DCE7D9', geometry: { x: 30, y: 30, w: 270, h: 220, rotation: 0 } },
  { name: '주방', color: '#EDE5D6', geometry: { x: 310, y: 30, w: 190, h: 120, rotation: 0 } },
  { name: '침실', color: '#E8E3D8', geometry: { x: 310, y: 160, w: 190, h: 170, rotation: 0 } },
  { name: '현관', color: '#EAE9DF', geometry: { x: 30, y: 260, w: 270, h: 70, rotation: 0 } },
] as const;
export const id = () => crypto.randomUUID();
export const dateLabel = (date: string) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium' }).format(new Date(date));

export function storagePath(home: Home, data: HomeData, unit: Storage) {
  const room = data.rooms.find(entry => entry.id === unit.room_id);
  const floor = data.floors.find(entry => entry.id === room?.floor_id);
  const ancestors: string[] = [];
  let parent = data.storage.find(entry => entry.id === unit.parent_id);
  while (parent && ancestors.length < 6) {
    ancestors.unshift(parent.name);
    const parentId = parent.parent_id;
    parent = data.storage.find(entry => entry.id === parentId);
  }
  return [home.name, floor?.name, room?.name, ...ancestors, unit.name].filter(Boolean).join(' › ');
}

const limits: Record<string, string> = {
  max_homes: '만들 수 있는 집 수에 도달했어요.',
  max_floors: '이 집에 추가할 수 있는 층 수에 도달했어요.',
  max_storage_units: '이 집에 등록할 수 있는 수납 공간 수에 도달했어요.',
  max_items: '이 집에 등록할 수 있는 물건 수에 도달했어요.',
  photo_storage_mb: '이 집의 사진 저장 용량을 모두 사용했어요.',
  max_members: '함께 사용할 수 있는 가족 수에 도달했어요.',
};
const messages: Record<string, string> = {
  LAYOUT_CONFLICT: '다른 기기에서 수정됐어요. 최신 지도를 다시 불러와 주세요.',
  EMAIL_REQUIRED: '이 기능을 이용하려면 먼저 이메일을 연결해 주세요.',
  MOVE_NONEMPTY_STORAGE_TREE: '칸이 있는 수납 공간은 다른 방으로 옮길 수 없어요.',
  FORBIDDEN: '이 작업을 할 권한이 없어요.',
  LOGIN_REQUIRED: '먼저 로그인해 주세요.',
  INVALID_INVITATION: '만료되었거나 이미 사용된 초대 링크예요.',
  NO_PROJECT_CREDITS: '사용할 수 있는 프로젝트 이용권이 없어요.',
  PHOTO_TOO_LARGE: '사진이 너무 커요. 더 작은 사진을 선택해 주세요.',
  INVALID_PHOTO: '사진 파일을 읽을 수 없어요. 다른 사진을 선택해 주세요.',
  CONTACT_KEY_MISSING: '연락처 암호화 키가 설정되지 않았어요. 연락처를 비워 두면 등록할 수 있어요.',
  ACCOUNT_DELETING: '계정이 삭제 처리 중이에요.',
};
export function errorMessage(error: unknown) {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? '입력 내용을 확인해 주세요.';
  const message = typeof error === 'object' && error && 'message' in error ? String(error.message) : '';
  const limit = message.match(/LIMIT_EXCEEDED:([a-z_]+)/)?.[1];
  return (limit && limits[limit]) || messages[message] || '작업을 완료하지 못했어요. 입력을 확인하고 다시 시도해 주세요.';
}
