import { AuthProvider } from '@/components/auth-provider';
import { BottomBar, Sidebar, TopBar } from '@/components/nav';
import { PageTransition } from '@/components/page-transition';
import { RecorderBar } from '@/components/recorder-bar';
import { DesktopTopBar } from '@/components/top-bar';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <div className="app-shell flex min-h-dvh">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <TopBar />
          <main className="px-4 pb-32 pt-5 md:px-6 md:pb-10 md:pt-3 lg:px-8">
            <div className="mx-auto max-w-6xl">
              <DesktopTopBar />
              <PageTransition>{children}</PageTransition>
            </div>
          </main>
        </div>
        <RecorderBar />
        <BottomBar />
      </div>
    </AuthProvider>
  );
}
