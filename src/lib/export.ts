import { strToU8, zip } from 'fflate';
import type { Photo } from './model';

export async function downloadArchive(value: unknown, photos: Photo[]) {
  const payload: Record<string, Uint8Array> = {'data.json':strToU8(JSON.stringify(value,(key,item) => key === 'url' ? undefined : item,2))};
  for (const photo of photos) {
    if (!photo.url) throw new Error('PHOTO_DOWNLOAD_FAILED');
    const response = await fetch(photo.url);
    if (!response.ok) throw new Error('PHOTO_DOWNLOAD_FAILED');
    payload['photos/'+photo.id+'.webp'] = new Uint8Array(await response.arrayBuffer());
  }
  const archive = await new Promise<Uint8Array>((resolve,reject) =>
    zip(payload,{level:0},(err,bytes) => err ? reject(err) : resolve(bytes)));
  const url = URL.createObjectURL(new Blob([new Uint8Array(archive)],{type:'application/zip'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'organize-mate.zip';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url),1000);
}
