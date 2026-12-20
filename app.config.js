module.exports = {
  expo: {
    name: 'Pantry',
    slug: 'pantry',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#14342B',
    },
    android: {
      package: 'com.jlba.pantry',
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#14342B',
      },
      predictiveBackGestureEnabled: false,
      permissions: ['android.permission.CAMERA'],
      blockedPermissions: [
        'android.permission.RECORD_AUDIO',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ],
    },
    plugins: [
      'expo-font',
      ['@morrowdigital/watermelondb-expo-plugin', { disableJsi: true }],
      [
        'expo-image-picker',
        {
          cameraPermission: 'Pantry uses the camera to photograph receipts. Photos stay on this phone.',
          photosPermission: 'Pantry reads receipt photos you pick. Photos stay on this phone.',
          microphonePermission: false,
        },
      ],
      // SDK 58 turns on R8 code shrinking for release builds. It stays off here, as it was
      // before, until the app has been tested with it on a phone.
      ['expo-build-properties', { android: { enableMinifyInReleaseBuilds: false } }],
      '@react-native-community/datetimepicker',
      // Pantry appears in Android's share sheet for text and links, so a post can
      // be shared from Instagram. Only receiving is turned on, not iOS.
      ['expo-sharing', { android: { enabled: true, singleShareMimeTypes: ['text/plain'] } }],
      './plugins/withOfflineOnly',
      './plugins/withWatermelonBuildConfig',
      './plugins/withNewerCmake',
    ],
  },
};
