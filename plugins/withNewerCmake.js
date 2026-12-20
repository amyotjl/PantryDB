// Builds the app's C++ code with a newer CMake than the Android default (3.22.1).
// On Windows, the Ninja that ships with 3.22.1 cannot create paths longer than
// 260 characters, and the generated code for react-native-gesture-handler 3
// goes past that. The Ninja that ships with CMake 3.31 can.
const { withAppBuildGradle } = require('expo/config-plugins');

const CMAKE_VERSION = '3.31.6';
const MARKER = '// newer-cmake';
const SNIPPET = `
${MARKER}
android {
    externalNativeBuild {
        cmake {
            version "${CMAKE_VERSION}"
        }
    }
}
`;

module.exports = function withNewerCmake(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withNewerCmake: android/app/build.gradle is not Groovy');
    }
    if (!mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents += SNIPPET;
    }
    return mod;
  });
};
