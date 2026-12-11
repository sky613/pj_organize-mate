export async function preparePhoto(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('INVALID_PHOTO');
  const bitmap = await createImageBitmap(file,{imageOrientation:'from-image'});
  try {
    const ratio = Math.min(1,1600 / Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(bitmap.width*ratio));
    canvas.height = Math.max(1,Math.round(bitmap.height*ratio));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('INVALID_PHOTO');
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    for (const quality of [0.85,0.7,0.55]) {
      const blob = await new Promise<Blob>((resolve,reject) =>
        canvas.toBlob(value => value?.type === 'image/webp' ? resolve(value) : reject(new Error('INVALID_PHOTO')),'image/webp',quality));
      if (blob.size<=4*1024*1024) return {blob,width:canvas.width,height:canvas.height};
    }
    throw new Error('PHOTO_TOO_LARGE');
  } finally { bitmap.close(); }
}
