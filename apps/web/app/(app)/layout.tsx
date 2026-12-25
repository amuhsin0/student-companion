import { AppStart } from '@/components/app-start';
import { AuthProvider } from '@/components/auth-provider';
import { BrowserColors } from '@/components/browser-colors';
import { FocusTimer } from '@/components/focus-timer';
import { BottomBar, Sidebar, TopBar } from '@/components/nav';
import { PageTransition } from '@/components/page-transition';
import { RecorderBar } from '@/components/recorder-bar';
import { SearchPanel } from '@/components/search';
import { DesktopTopBar } from '@/components/top-bar';
import { WidgetWatch } from '@/components/widget-card';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppStart />
      <WidgetWatch />
      <div className="app-shell group/shell flex min-h-dvh">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <TopBar />
          {/* Clipped sideways: a screen that slides in from the side must not make the page wider while it does. */}
          <main className="overflow-x-clip px-4 pb-32 pt-5 group-has-[[data-floating]]/shell:pb-48 md:px-6 md:pb-10 md:pt-3 md:group-has-[[data-floating]]/shell:pb-24 lg:px-8">
            <div className="mx-auto max-w-6xl">
              <DesktopTopBar />
              <BrowserColors />
              <PageTransition>{children}</PageTransition>
            </div>
          </main>
        </div>
        <RecorderBar />
        <FocusTimer />
        <BottomBar />
        <SearchPanel />
      </div>
    </AuthProvider>
  );
}
