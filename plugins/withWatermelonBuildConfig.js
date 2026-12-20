// WatermelonDB 0.28 reads BuildConfig.DEBUG in its Android code. The Android
// Gradle plugin 9 (React Native 0.87+) no longer generates BuildConfig for
// libraries unless asked, so the library fails to compile. This turns the
// feature back on for that one library.
const { withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '// watermelondb-buildconfig';
const SNIPPET = `
${MARKER}
subprojects { sub ->
    if (sub.name == 'nozbe_watermelondb') {
        sub.plugins.withId('com.android.library') {
            sub.android.buildFeatures.buildConfig = true
        }
    }
}
`;

module.exports = function withWatermelonBuildConfig(config) {
  return withProjectBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withWatermelonBuildConfig: android/build.gradle is not Groovy');
    }
    if (!mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents += SNIPPET;
    }
    return mod;
  });
};
