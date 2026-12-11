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
 * - One NDK and one Build-Tools version for every module. A module that names
 *   none (expo-sqlite, for one) gets the Android Gradle Plugin's defaults, and
 *   Gradle then downloads those as well: 2.3 GB more in every Docker build.
 */
const { withGradleProperties, withProjectBuildGradle } = require('expo/config-plugins');

const PROPERTIES = {
  reactNativeArchitectures: 'arm64-v8a',
  'org.gradle.jvmargs': '-Xmx4g -XX:MaxMetaspaceSize=1g',
  'org.gradle.java.installations.auto-download': 'false',
  'systemProp.org.gradle.internal.repository.max.retries': '8',
  'systemProp.org.gradle.internal.repository.initial.backoff': '2000',
  'systemProp.org.gradle.internal.http.connectionTimeout': '120000',
  'systemProp.org.gradle.internal.http.socketTimeout': '120000',
};

// Runs as each module applies its Android plugin, so a module that does name a
// version still gets its own. rootProject.ext is filled by expo-root-project.
const ONE_TOOLCHAIN = `
// One NDK and Build-Tools version for every module (plugins/with-android-build.js)
subprojects { module ->
  ['com.android.library', 'com.android.application'].each { id ->
    module.plugins.withId(id) {
      module.android.ndkVersion = rootProject.ext.ndkVersion
      module.android.buildToolsVersion = rootProject.ext.buildToolsVersion
    }
  }
}
`;

module.exports = function withAndroidBuild(config) {
  config = withProjectBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('with-android-build: expected a Groovy android/build.gradle');
    }
    if (!cfg.modResults.contents.includes(ONE_TOOLCHAIN)) cfg.modResults.contents += ONE_TOOLCHAIN;
    return cfg;
  });
  return withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(PROPERTIES)) {
      const existing = cfg.modResults.find((item) => item.type === 'property' && item.key === key);
      if (existing) existing.value = value;
      else cfg.modResults.push({ type: 'property', key, value });
    }
    return cfg;
  });
};
