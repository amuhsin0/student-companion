// Straightens and cleans pages away from the screen's own work, so that the app does not stop while it does (lib/pages.ts).
import { scan, type ScanJob } from './scan';

self.onmessage = (e: MessageEvent<{ id: number; job: ScanJob }>) => {
  const page = scan(e.data.job);
  (self as unknown as Worker).postMessage({ id: e.data.id, page }, [page.data.buffer]);
};
