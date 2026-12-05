#!/usr/bin/env node
/**
 * Forward Metro's port to connected Android devices before `npm run android`.
 *
 * React Native dev builds load the JS bundle from the host on port 8081. That
 * only works over USB or when `adb reverse` has been set up. Wireless ADB
 * connections can drop the reverse mapping when the device reconnects, which
 * leaves the app stuck on a blank splash screen. This script re-establishes it
 * on every run and never blocks the build if adb is unavailable.
 */
const {execFileSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const ADB = process.platform === 'win32' ? 'adb.exe' : 'adb';
const root = path.join(__dirname, '..');

function unescapePropertiesValue(value) {
  return value.replace(/\\\\/g, '\\').replace(/\\:/g, ':');
}

function findAdb() {
  const candidates = [];

  if (process.env.ANDROID_HOME) {
    candidates.push(path.join(process.env.ANDROID_HOME, 'platform-tools', ADB));
  }
  if (process.env.ANDROID_SDK_ROOT) {
    candidates.push(path.join(process.env.ANDROID_SDK_ROOT, 'platform-tools', ADB));
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(
      path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', ADB),
    );
  }

  const localProperties = path.join(root, 'android', 'local.properties');
  if (fs.existsSync(localProperties)) {
    const sdkLine = fs
      .readFileSync(localProperties, 'utf8')
      .split(/\r?\n/)
      .find(line => line.startsWith('sdk.dir='));
    if (sdkLine) {
      const sdk = unescapePropertiesValue(sdkLine.slice('sdk.dir='.length).trim());
      candidates.push(path.join(sdk, 'platform-tools', ADB));
    }
  }

  candidates.push(ADB);

  return candidates.find(candidate => {
    if (candidate === ADB) {
      return true;
    }
    return fs.existsSync(candidate);
  });
}

function adbDevices(adb) {
  const output = execFileSync(adb, ['devices'], {encoding: 'utf8'});
  return output
    .split(/\r?\n/)
    .slice(1)
    .filter(line => /\tdevice\b/.test(line))
    .map(line => line.split('\t')[0].trim())
    .filter(Boolean);
}

const adb = findAdb();
let devices = [];

try {
  devices = adbDevices(adb);
} catch (error) {
  console.warn(`[android] Could not query adb devices: ${error.message}`);
  process.exit(0);
}

if (devices.length === 0) {
  console.warn('[android] No connected devices found; skipping Metro port forward.');
  process.exit(0);
}

for (const serial of devices) {
  try {
    execFileSync(adb, ['-s', serial, 'reverse', 'tcp:8081', 'tcp:8081'], {
      stdio: 'inherit',
    });
    console.log(`[android] Metro port 8081 forwarded to ${serial}`);
  } catch (error) {
    console.warn(
      `[android] Could not forward Metro port to ${serial}: ${error.message}`,
    );
  }
}
