import { appIcon } from '@/lib/app-icon';

export const dynamic = 'force-static';

/** For Android, which crops icons to its own shape. */
export function GET() {
  return appIcon(512, { maskable: true });
}
