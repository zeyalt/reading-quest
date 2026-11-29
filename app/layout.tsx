import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import Script from 'next/script'
import './globals.css'
import BottomNav from '@/components/BottomNav'
import OfflineBanner from '@/components/OfflineBanner'
import ServiceWorkerRegistration from '@/components/ServiceWorkerRegistration'
import { UserProvider } from '@/components/UserContext'
import UserGuard from '@/components/UserGuard'
import TopBar from '@/components/TopBar'
import { ThemeProvider } from '@/components/ThemeContext'

// One rounded face for headings and text. Weights are kept light: 500 for text,
// 600 for labels, 700 for headings (see the @theme block in globals.css).
// Self-hosted (app/fonts, SIL Open Font License) so builds never fetch from
// Google Fonts, which failed intermittently and broke deploys.
const nunito = localFont({
  src: './fonts/nunito-latin-wght-normal.woff2',
  weight: '400 700',
  variable: '--font-nunito',
})

export const metadata: Metadata = {
  title: 'ReadingQuest',
  description: 'Track your reading adventure!',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'ReadingQuest',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#FF6B35',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={nunito.variable} suppressHydrationWarning>
      <head>
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </head>
      <body className="min-h-screen" style={{ fontFamily: 'var(--font-nunito), sans-serif' }}>
        {/* Set the saved theme before React hydrates so there's no flash of the
            wrong theme and no hydration mismatch on the <html> data-theme attr.
            next/script with beforeInteractive is injected into <head> and runs
            before hydration; rendering a raw <script> in the tree instead causes
            React hydration warnings and won't execute on the client. */}
        <Script id="rq-theme-init" strategy="beforeInteractive">
          {`(function(){try{var t=localStorage.getItem('rq_theme')||'light';document.documentElement.setAttribute('data-theme',t);}catch(e){}})();`}
        </Script>
        <ThemeProvider>
          <UserProvider>
            <OfflineBanner />
            <TopBar />
            <UserGuard>
              {/* Top padding clears the fixed TopBar (52px) + safe-area inset. */}
              <main
                className="max-w-[480px] mx-auto pb-20 min-h-screen"
                style={{ paddingTop: 'calc(52px + env(safe-area-inset-top))' }}
              >
                {children}
              </main>
              <BottomNav />
            </UserGuard>
            <ServiceWorkerRegistration />
          </UserProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
