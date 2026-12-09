/**
 * Digital Asset Links: tells Android that the Android app (android/) belongs to this website, so it opens full screen
 * without Chrome's address bar. ANDROID_CERT_SHA256 is the SHA-256 fingerprint of the key that signs the app (several,
 * comma separated, e.g. your own key and Google Play's), set on Vercel. Without it the app still works, with an address bar.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const body = fingerprints.length
    ? [
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: { namespace: 'android_app', package_name: process.env.ANDROID_PACKAGE ?? 'com.aistudentcompanion.app', sha256_cert_fingerprints: fingerprints },
        },
      ]
    : [];
  return Response.json(body, { headers: { 'cache-control': 'public, max-age=3600' } });
}
