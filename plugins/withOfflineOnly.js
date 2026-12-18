// Removes Google's telemetry transport (pulled in by ML Kit) from the Android
// manifest. With no transport backend registered, ML Kit's usage logs are
// dropped on the device instead of being queued for upload.
const { withAndroidManifest } = require('expo/config-plugins');

const REMOVED_SERVICES = [
  'com.google.android.datatransport.runtime.backends.TransportBackendDiscovery',
  'com.google.android.datatransport.runtime.scheduling.jobscheduling.JobInfoSchedulerService',
];
const REMOVED_RECEIVERS = [
  'com.google.android.datatransport.runtime.scheduling.jobscheduling.AlarmManagerSchedulerBroadcastReceiver',
];

function addRemovals(list, names) {
  const out = Array.isArray(list) ? list : [];
  for (const name of names) {
    if (!out.some((entry) => entry.$ && entry.$['android:name'] === name)) {
      out.push({ $: { 'android:name': name, 'tools:node': 'remove' } });
    }
  }
  return out;
}

module.exports = function withOfflineOnly(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const app = manifest.application[0];
    app.service = addRemovals(app.service, REMOVED_SERVICES);
    app.receiver = addRemovals(app.receiver, REMOVED_RECEIVERS);
    return mod;
  });
};
