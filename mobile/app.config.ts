import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Adds the Google Maps keys to `app.json`. They are read when the app is built, so after a change
 * the app has to be built again. Every key is limited in Google Cloud to this app.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_ANDROID_KEY;
  const iosGoogleMapsApiKey = process.env.GOOGLE_MAPS_IOS_KEY;
  return {
    ...(config as ExpoConfig),
    plugins: [
      ...(config.plugins ?? []),
      ['react-native-maps', { androidGoogleMapsApiKey, iosGoogleMapsApiKey }],
    ],
    extra: {
      ...config.extra,
      googleMaps: { android: Boolean(androidGoogleMapsApiKey), ios: Boolean(iosGoogleMapsApiKey) },
    },
  };
};
