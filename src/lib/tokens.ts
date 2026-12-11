export async function newToken() {
  const raw=crypto.getRandomValues(new Uint8Array(32));
  const token=btoa(String.fromCharCode(...raw)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  return {token,hash};
}
export function localPath(path: string|null) {
  return path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : '/home';
}
