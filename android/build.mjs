// Builds the phone app without Gradle or Android Studio: node android/build.mjs
// Result: data/mobile/veniceweb-mobile-control.apk (+ app.json), which the server offers at /api/mobile/app.apk.
// The signing key lives in .secrets/ and must be kept: Android only installs an update signed with the same key.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const here = import.meta.dirname, root = path.dirname(here);
const app = path.join(here, 'app'), sdk = path.join(here, '.tools', 'sdk'), bin = path.join(here, '.tools', 'jre', 'bin');
const out = path.join(root, 'data', 'mobile'), secrets = path.join(root, '.secrets');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'venice-mobile-'));
const run = (file, args) => execFileSync(file, args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', windowsHide: true });
const java = (...args) => run(path.join(bin, 'java.exe'), args);
const walk = (dir, ext) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f));
const androidJar = path.join(sdk, 'android.jar');
try {
  // Icons: the studio's own, copied at build time
  const res = path.join(work, 'res');
  fs.cpSync(path.join(app, 'res'), res, { recursive: true });
  const put = (name, from) => { const f = path.join(res, name); fs.mkdirSync(path.dirname(f), { recursive: true }); if (from) fs.copyFileSync(path.join(root, 'public', from), f); return f; };
  put('mipmap-xxxhdpi/icon.png', 'icon-192.png');
  put('drawable-nodpi/icon_full.png', 'icon-maskable-512.png');
  fs.writeFileSync(put('mipmap-anydpi-v26/icon.xml'), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/canvas"/><foreground><inset android:drawable="@drawable/icon_full" android:inset="14%"/></foreground></adaptive-icon>`);

  const infoFile = path.join(out, 'app.json');
  let version = 1;
  try { version = JSON.parse(fs.readFileSync(infoFile, 'utf8')).version + 1; } catch {}
  const name = `1.${version}`;
  const aapt = path.join(sdk, 'aapt2.exe'), base = path.join(work, 'base.apk'), gen = path.join(work, 'gen');
  run(aapt, ['compile', '--dir', res, '-o', path.join(work, 'res.zip')]);
  run(aapt, ['link', '-o', base, '-I', androidJar, '--manifest', path.join(app, 'AndroidManifest.xml'), '--java', gen, '--min-sdk-version', '24', '--target-sdk-version', '36',
    '--version-code', String(version), '--version-name', name, path.join(work, 'res.zip')]);

  const classes = path.join(work, 'classes');
  // android.jar leaves out the method that javac needs to see for lambdas (d8 rewrites them): a stub for the compiler only
  const stubs = path.join(work, 'stubs'), stub = path.join(stubs, 'java', 'lang', 'invoke', 'LambdaMetafactory.java');
  fs.mkdirSync(path.dirname(stub), { recursive: true });
  fs.writeFileSync(stub, `package java.lang.invoke; public class LambdaMetafactory {
    public static CallSite metafactory(MethodHandles.Lookup a, String b, MethodType c, MethodType d, MethodHandle e, MethodType f) { return null; }
    public static CallSite altMetafactory(MethodHandles.Lookup a, String b, MethodType c, Object... d) { return null; } }`);
  const javac = (boot, to, files) => run(path.join(bin, 'javac.exe'), ['-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options', '-nowarn', '-bootclasspath', boot, '-d', to, ...files]);
  javac(androidJar, stubs, [stub]);
  javac(androidJar + path.delimiter + stubs, classes, [...walk(path.join(app, 'src'), '.java'), ...walk(gen, '.java')]);
  java('-cp', path.join(sdk, 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '24', '--lib', androidJar, '--output', work, ...walk(classes, '.class'));
  run(path.join(bin, 'jar.exe'), ['uf', base, '-C', work, 'classes.dex']);
  const aligned = path.join(work, 'aligned.apk'), signed = path.join(work, 'signed.apk');
  run(path.join(sdk, 'zipalign.exe'), ['-f', '-p', '4', base, aligned]);

  const store = path.join(secrets, 'mobile-control.p12'), pass = path.join(secrets, 'mobile-control.pass');
  if (!fs.existsSync(store)) {
    fs.mkdirSync(secrets, { recursive: true });
    fs.writeFileSync(pass, crypto.randomBytes(24).toString('hex'));
    run(path.join(bin, 'keytool.exe'), ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass:file', pass, '-alias', 'mobile', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '20000', '-dname', 'CN=VeniceWeb Mobile Control']);
  }
  java('-jar', path.join(sdk, 'apksigner.jar'), 'sign', '--ks', store, '--ks-pass', `file:${pass}`, '--ks-key-alias', 'mobile', '--min-sdk-version', '24', '--out', signed, aligned);
  java('-jar', path.join(sdk, 'apksigner.jar'), 'verify', '--min-sdk-version', '24', signed);

  fs.mkdirSync(out, { recursive: true });
  const apk = path.join(out, 'veniceweb-mobile-control.apk');
  fs.copyFileSync(signed, apk + '.tmp');
  fs.renameSync(apk + '.tmp', apk);
  fs.writeFileSync(infoFile, JSON.stringify({ version, name, builtAt: new Date().toISOString() }));
  console.log(`built ${name}: ${(fs.statSync(apk).size / 1024).toFixed(0)} KB`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
