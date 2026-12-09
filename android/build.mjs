// Builds the Android app: a Trusted Web Activity that opens the website full screen, through Chrome
// (Google sign-in is blocked in plain app web views, but works here).
//
//   npm run build -- --url https://your-site.vercel.app
//
// Without a signing key it makes a debug APK you can install on your own phone (android/out/companion-debug.apk).
// With companion-release.keystore and BUBBLEWRAP_KEYSTORE_PASSWORD + BUBBLEWRAP_KEY_PASSWORD set, it makes the signed
// APK and the .aab for Google Play. See README › Android app.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const flag = process.argv.indexOf('--url');
const raw = flag > 0 ? process.argv[flag + 1] : process.env.APP_URL;
if (!raw) {
  console.error('Give the website address: npm run build -- --url https://your-site.vercel.app');
  process.exit(1);
}
const url = new URL(raw);
if (url.protocol !== 'https:') {
  console.error('The address must start with https:// (Android only trusts secure sites, and Google sign-in needs it).');
  process.exit(1);
}
if (url.host === 'your-site.vercel.app') {
  console.error('That is the example address. Put the website online first (README › Put it online), then use the address Vercel gives you.');
  process.exit(1);
}
const origin = url.origin;

// The settings, with this site's address filled in, go into build/, where the Android project is generated.
const work = join(here, 'build');
mkdirSync(work, { recursive: true });
const twa = JSON.parse(readFileSync(join(here, 'twa-manifest.json'), 'utf8'));
Object.assign(twa, {
  host: url.host,
  iconUrl: `${origin}/icon-512.png`,
  maskableIconUrl: `${origin}/icon-maskable-512.png`,
  webManifestUrl: `${origin}/manifest.webmanifest`,
  fullScopeUrl: `${origin}/`,
  signingKey: { path: join(here, 'companion-release.keystore'), alias: 'companion' },
});
writeFileSync(join(work, 'twa-manifest.json'), JSON.stringify(twa, null, 2));

const run = (cmd, env = {}) => execSync(cmd, { cwd: work, stdio: 'inherit', env: { ...process.env, ...env } });
console.log(`Making the Android project for ${origin} …`);
run('npx bubblewrap update --skipVersionUpgrade');

const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const signed = existsSync(twa.signingKey.path) && process.env.BUBBLEWRAP_KEYSTORE_PASSWORD && process.env.BUBBLEWRAP_KEY_PASSWORD;
if (signed) {
  run('npx bubblewrap build --skipPwaValidation');
  copyFileSync(join(work, 'app-release-signed.apk'), join(out, 'companion.apk'));
  copyFileSync(join(work, 'app-release-bundle.aab'), join(out, 'companion.aab'));
  console.log('\nDone: android/out/companion.apk (to install) and android/out/companion.aab (for Google Play).');
} else {
  // Android Studio's own Java, unless JAVA_HOME says otherwise.
  const studioJava = process.platform === 'win32' ? 'C:\\Program Files\\Android\\Android Studio\\jbr' : '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
  run(process.platform === 'win32' ? 'gradlew.bat assembleDebug' : './gradlew assembleDebug', { JAVA_HOME: process.env.JAVA_HOME || studioJava });
  copyFileSync(join(work, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'), join(out, 'companion-debug.apk'));
  console.log('\nDone: android/out/companion-debug.apk. Copy it to your phone and open it to install (allow installs from this source when asked).');
}
