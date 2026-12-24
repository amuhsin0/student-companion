// Builds the Android app: a Trusted Web Activity that opens the website full screen, through Chrome
// (Google sign-in is blocked in plain app web views, but works here).
//
//   npm run build -- --url https://your-site.vercel.app
//
// Without a signing key it makes a debug APK you can install on your own phone (android/out/companion-debug.apk).
// With companion-release.keystore and BUBBLEWRAP_KEYSTORE_PASSWORD + BUBBLEWRAP_KEY_PASSWORD set, it makes the signed
// APK and the .aab for Google Play. See README › Android app.
import { execSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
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

// Bubblewrap's Android project uses Gradle 8.11, which runs only on Java 17 to 23, and Android Studio now comes with
// Java 25. So find a Java in that range: JAVA_HOME, Bubblewrap's jdkPath, Android Studio's own, or one that Gradle or
// Android Studio downloaded (~/.gradle/jdks, ~/.jdks). On macOS a JDK keeps its files in Contents/Home.
const win = process.platform === 'win32';
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
};
const folders = (dir) => (existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : []);
const javaVersion = (home) => {
  const release = join(home, 'release');
  const match = existsSync(release) && readFileSync(release, 'utf8').match(/JAVA_VERSION="(\d+)/);
  return match ? Number(match[1]) : 0;
};
const fitsGradle = (home) => javaVersion(home) >= 17 && javaVersion(home) <= 23;
const withMacHome = (home) => [home, join(home, 'Contents', 'Home')];
const bubblewrap = readJson(join(homedir(), '.bubblewrap', 'config.json'));
const javaHome = [
  process.env.JAVA_HOME,
  bubblewrap.jdkPath,
  win ? 'C:\\Program Files\\Android\\Android Studio\\jbr' : '/Applications/Android Studio.app/Contents/jbr',
  ...folders(join(homedir(), '.gradle', 'jdks')),
  ...folders(join(homedir(), '.jdks')),
]
  .filter(Boolean)
  .flatMap(withMacHome)
  .find(fitsGradle);
const tooNew = 'Gradle 8.11, which this Android project uses, runs only on Java 17 to 23 (Android Studio now comes with Java 25).';

const signed = existsSync(twa.signingKey.path) && process.env.BUBBLEWRAP_KEYSTORE_PASSWORD && process.env.BUBBLEWRAP_KEY_PASSWORD;
// The signed build goes through Bubblewrap, which runs Gradle with its own jdkPath setting.
if (signed && !(bubblewrap.jdkPath && withMacHome(bubblewrap.jdkPath).some(fitsGradle))) {
  const example = javaHome ? `, such as ${javaHome.replace(/[\\/]Contents[\\/]Home$/, '')}` : ' (for example Eclipse Temurin 21)';
  console.error(`${tooNew} Set jdkPath in ~/.bubblewrap/config.json to a JDK 21${example}.`);
  process.exit(1);
}
if (!signed && !javaHome) {
  console.error(`${tooNew} Install a JDK 21, for example Eclipse Temurin 21, and set JAVA_HOME to it.`);
  process.exit(1);
}

console.log(`Making the Android project for ${origin} …`);
run('npx bubblewrap update --skipVersionUpgrade');
addAlarms(join(work, 'app', 'src', 'main'));

/**
 * Adds the alarm clock and the app's own notifications (native/) to the project Bubblewrap has just made: their classes and
 * pictures, what they need in the Android manifest, and the line in the launcher that lets the website know what this app
 * can do. Bubblewrap makes these files anew each time.
 */
function addAlarms(main) {
  const change = (file, from, to) => {
    const text = readFileSync(file, 'utf8');
    if (text.split(from).length !== 2) throw new Error(`Bubblewrap's ${file} has changed: the alarm could not be added at "${from}". Update addAlarms in build.mjs.`);
    writeFileSync(file, text.replace(from, () => to));
  };
  const code = join(main, 'java', ...twa.packageId.split('.'));
  for (const name of readdirSync(join(here, 'native')).filter((n) => n.endsWith('.java'))) {
    writeFileSync(join(code, name), readFileSync(join(here, 'native', name), 'utf8').replaceAll('com.aistudentcompanion.app', twa.packageId));
  }
  // The look of the app's own notifications.
  cpSync(join(here, 'native', 'res'), join(main, 'res'), { recursive: true });
  const launcher = join(code, 'LauncherActivity.java');
  change(launcher, 'return uri;', 'return Alarms.tellPage(this, uri);');
  // Not in Samsung Internet, which changes the colours of every website (native/Browser.java).
  const opens = '    @Override\n    protected Uri getLaunchingUrl() {';
  change(launcher, opens, `    @Override
    protected com.google.androidbrowserhelper.trusted.TwaLauncher createTwaLauncher() {
        return Browser.launcher(this);
    }

${opens}`);
  const manifest = join(main, 'AndroidManifest.xml');
  change(manifest, '<application\n', `${readFileSync(join(here, 'native', 'permissions.xml'), 'utf8').trim()}\n\n    <application\n`);
  change(manifest, '</application>', `${readFileSync(join(here, 'native', 'components.xml'), 'utf8').trim()}\n    </application>`);
}

const out = join(here, 'out');
mkdirSync(out, { recursive: true });
if (signed) {
  run('npx bubblewrap build --skipPwaValidation');
  copyFileSync(join(work, 'app-release-signed.apk'), join(out, 'companion.apk'));
  copyFileSync(join(work, 'app-release-bundle.aab'), join(out, 'companion.aab'));
  console.log('\nDone: android/out/companion.apk (to install) and android/out/companion.aab (for Google Play).');
} else {
  // Gradle runs here without Bubblewrap, so it is also told where the Android SDK is: ANDROID_HOME, Bubblewrap's
  // androidSdkPath, or Android Studio's.
  const sdk = process.env.ANDROID_HOME || bubblewrap.androidSdkPath || (win ? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk') : join(homedir(), 'Library', 'Android', 'sdk'));
  console.log(`Building with Java ${javaVersion(javaHome)} from ${javaHome} …`);
  // ".\" so it also runs where Windows is set (NoDefaultCurrentDirectoryInExePath) not to start programs from the current folder by name.
  run(win ? '.\\gradlew.bat assembleDebug' : './gradlew assembleDebug', { JAVA_HOME: javaHome, ANDROID_HOME: sdk });
  copyFileSync(join(work, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'), join(out, 'companion-debug.apk'));
  console.log('\nDone: android/out/companion-debug.apk. Copy it to your phone and open it to install (allow installs from this source when asked).');
}
