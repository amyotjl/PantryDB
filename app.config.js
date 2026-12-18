module.exports = {
  expo: {
    name: 'Pantry',
    slug: 'pantry',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    newArchEnabled: true,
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
      edgeToEdgeEnabled: true,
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
      'expo-build-properties',
      '@react-native-community/datetimepicker',
      './plugins/withOfflineOnly',
    ],
  },
};
