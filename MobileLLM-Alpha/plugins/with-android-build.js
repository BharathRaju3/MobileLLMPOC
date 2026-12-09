/**
 * Android build settings that `expo prebuild` should always apply, so a local
 * Docker build and an EAS cloud build produce the same app:
 *
 * - arm64-v8a only: LiteRT-LM ships arm64 libraries only, and one ABI keeps
 *   the APK small (NFR #47).
 * - A 4 GB Gradle heap: the release build with R8 runs out of memory below that.
 * - No automatic JDK downloads: the foojay resolver breaks on Gradle 9
 *   ("JvmVendorSpec IBM_SEMERU"); the build machines already have JDK 17.
 * - Patient Maven downloads: flaky networks drop connections mid-handshake.
 */
const { withGradleProperties } = require('expo/config-plugins');

const PROPERTIES = {
  reactNativeArchitectures: 'arm64-v8a',
  'org.gradle.jvmargs': '-Xmx4g -XX:MaxMetaspaceSize=1g',
  'org.gradle.java.installations.auto-download': 'false',
  'systemProp.org.gradle.internal.repository.max.retries': '8',
  'systemProp.org.gradle.internal.repository.initial.backoff': '2000',
  'systemProp.org.gradle.internal.http.connectionTimeout': '120000',
  'systemProp.org.gradle.internal.http.socketTimeout': '120000',
};

module.exports = function withAndroidBuild(config) {
  return withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(PROPERTIES)) {
      const existing = cfg.modResults.find((item) => item.type === 'property' && item.key === key);
      if (existing) existing.value = value;
      else cfg.modResults.push({ type: 'property', key, value });
    }
    return cfg;
  });
};
