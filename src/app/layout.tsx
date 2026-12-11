import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default:'정리 메이트', template:'%s · 정리 메이트' },
  description:'사진으로 정리하고 집 지도에서 물건을 찾는 우리 집 정리 지도',
  appleWebApp:{capable:true,title:'정리 메이트'},
};
export const viewport: Viewport = { themeColor:'#F7F6F2', width:'device-width', initialScale:1 };

export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="ko"><body>{children}</body></html>;
}
