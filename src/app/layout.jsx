import './globals.css';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import SessionManager from '@/components/SessionManager';
import PushInitializer from '@/components/PushInitializer';

export const metadata = {
  title: 'HSinside',
  description: 'HSinside 커뮤니티 갤러리',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'HSinside',
  },
  icons: {
    icon: '/icon-192.png',
    apple: '/apple-icon.png',
  },
};

export const viewport = {
  themeColor: '#ffffff',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content', // 키보드 올라올 때 화면 잘림 방지
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
        className="bg-gray-50 text-gray-900 antialiased min-h-[100dvh] w-full max-w-[100vw] overflow-x-hidden flex flex-col"
      >
        <SessionManager>
          <PushInitializer />
          <Header />
          <main className="flex-1 w-full">{children}</main>
          <Footer />
        </SessionManager>
      </body>
    </html>
  );
}
