import {
  AREA_COLOR,
  MARKER_SIZE,
  MARKER_STYLE,
  TRACK_COLOR,
  type MarkerStyle,
} from '@pet-tracker/web-map/marker';
import { NOVI_SAD, type LatLon, type MapMarker } from '@pet-tracker/web-map/types';
import { light } from '@pet-tracker/design-tokens';
import Constants from 'expo-constants';
import {
  CircleQuestionMark,
  Clock,
  Footprints,
  House,
  LinkBroken,
  MapPin,
  MapPinOff,
  PawPrint,
  Satellite,
  Search,
  Siren,
  TriangleAlert,
  type LucideIcon,
  User,
  WifiOff,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import NativeMap, { Circle, Marker, Polygon, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { useReducedMotion } from 'react-native-reanimated';
import { MapButton } from './MapButton';
import type { MapViewProps } from './mapTypes';
import { EmptyState } from './page';
import { regionOf } from './region';
import { font, space } from './theme';

const ICONS: Record<MarkerStyle['icon'], LucideIcon> = {
  paw: PawPrint,
  clock: Clock,
  wifiOff: WifiOff,
  question: CircleQuestionMark,
  house: House,
  pin: MapPin,
  user: User,
  alert: TriangleAlert,
  search: Search,
  siren: Siren,
  linkBroken: LinkBroken,
  footprints: Footprints,
};

const keys = Constants.expoConfig?.extra?.googleMaps as
  { android: boolean; ios: boolean } | undefined;
const hasGoogle = Platform.OS === 'ios' ? keys?.ios : keys?.android;

/** Google Maps. On an iPhone without a key, Apple's map. */
export function MapView(props: MapViewProps) {
  // Without a key Android closes the whole app when a map is opened.
  if (Platform.OS === 'android' && !hasGoogle) {
    return (
      <View accessibilityLabel={props.label} style={styles.fill}>
        <EmptyState icon={MapPinOff}>
          Mapa nije podešena: aplikacija je napravljena bez ključa za Google mape.
        </EmptyState>
      </View>
    );
  }
  return <LoadedMap {...props} />;
}

function LoadedMap({ label, content, focus, focusKey, onSelect, children }: MapViewProps) {
  const map = useRef<NativeMap>(null);
  const [ready, setReady] = useState(false);
  const [satellite, setSatellite] = useState(false);
  const still = useReducedMotion();
  const moved = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || moved.current === focusKey) return;
    const animated = moved.current !== null && !still;
    moved.current = focusKey;
    if (focus.length > 0) map.current?.animateToRegion(regionOf(focus), animated ? 400 : 0);
  }, [ready, focus, focusKey, still]);

  return (
    <View style={styles.fill}>
      <NativeMap
        ref={map}
        accessibilityLabel={label}
        style={StyleSheet.absoluteFill}
        provider={hasGoogle ? PROVIDER_GOOGLE : undefined}
        mapType={satellite ? 'hybrid' : 'standard'}
        // The markers are made for a light map.
        userInterfaceStyle="light"
        initialRegion={regionOf([NOVI_SAD])}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        moveOnMarkerPress={false}
        onMapReady={() => setReady(true)}
      >
        {content.areas?.map((area) => {
          // A light line under the dark one, so that it is visible on every ground.
          const lines = [
            { strokeColor: light.surface, strokeWidth: 6, fillColor: 'transparent' },
            { strokeColor: AREA_COLOR, strokeWidth: 2.5, fillColor: `${AREA_COLOR}14`, zIndex: 1 },
          ];
          return lines.map((line, index) => {
            const key = `${JSON.stringify(area)}-${index}`;
            return 'center' in area ? (
              <Circle
                key={key}
                center={toCoordinate(area.center)}
                radius={area.radiusM}
                {...line}
              />
            ) : (
              <Polygon key={key} coordinates={area.points.map(toCoordinate)} {...line} />
            );
          });
        })}
        {content.track?.map((part) => {
          const coordinates = part.map(toCoordinate);
          const key = `${coordinates.length}-${coordinates[0]?.latitude}-${coordinates[0]?.longitude}`;
          return [
            <Polyline
              key={`${key}-edge`}
              coordinates={coordinates}
              strokeColor={light.surface}
              strokeWidth={8}
            />,
            <Polyline
              key={key}
              coordinates={coordinates}
              strokeColor={TRACK_COLOR}
              strokeWidth={4}
              zIndex={1}
            />,
          ];
        })}
        {content.markers.map(
          (marker) =>
            marker.accuracyM && (
              <Circle
                key={`${marker.id}-accuracy`}
                center={toCoordinate(marker)}
                radius={marker.accuracyM}
                strokeColor={TRACK_COLOR}
                strokeWidth={1.5}
                fillColor={`${TRACK_COLOR}1A`}
              />
            ),
        )}
        {content.markers.map((marker) => (
          <MapPoint
            // A new look is a new marker: the picture of the old one is not drawn again.
            key={[marker.id, marker.kind, marker.name, marker.selected, marker.isOld].join()}
            marker={marker}
            onPress={onSelect && (() => onSelect(marker.id))}
          />
        ))}
      </NativeMap>
      <View pointerEvents="box-none" style={styles.buttons}>
        <MapButton
          icon={Satellite}
          label="Satelitski prikaz"
          active={satellite}
          onPress={() => setSatellite(!satellite)}
        />
        {children}
      </View>
    </View>
  );
}

function toCoordinate({ lat, lon }: LatLon) {
  return { latitude: lat, longitude: lon };
}

function MapPoint({ marker, onPress }: { marker: MapMarker; onPress?: () => void }) {
  const { kind, name, label, selected, isOld } = marker;
  const { color, icon, filled: isFilled } = MARKER_STYLE[kind];
  const filled = isFilled && !isOld;
  const Icon = ICONS[icon];
  // The phone draws a marker as a picture. Drawing it all the time would slow the map down.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDrawn(true), 500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Marker
      coordinate={toCoordinate(marker)}
      anchor={{ x: 0.5, y: 0.5 }}
      accessibilityLabel={label}
      tracksViewChanges={!drawn}
      zIndex={selected ? 1000 : kind === 'HOME' ? 0 : 10}
      onPress={onPress}
    >
      <View style={styles.marker}>
        {/* As high as the name, so that the middle of the marker is the place. */}
        <View style={styles.name} />
        <View style={[styles.ring, selected && { borderColor: light.primary }]}>
          <View
            style={[
              styles.circle,
              {
                backgroundColor: filled ? color : light.surface,
                borderColor: filled ? light.surface : color,
                borderStyle: kind === 'APPROXIMATE' ? 'dashed' : 'solid',
              },
            ]}
          >
            <Icon size={22} strokeWidth={2.25} color={filled ? light.surface : color} />
          </View>
        </View>
        <View style={styles.name}>
          {name && (
            <Text allowFontScaling={false} numberOfLines={1} style={styles.nameText}>
              {name}
            </Text>
          )}
        </View>
      </View>
    </Marker>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, overflow: 'hidden' },
  buttons: { position: 'absolute', top: space.md, right: space.md, gap: space.sm },
  marker: { width: 140, alignItems: 'center' },
  ring: { padding: 1, borderWidth: 4, borderColor: 'transparent', borderRadius: 25 },
  circle: {
    width: MARKER_SIZE,
    height: MARKER_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderRadius: MARKER_SIZE / 2,
  },
  name: { height: 22, justifyContent: 'center' },
  nameText: {
    paddingHorizontal: 6,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: light.surface,
    color: light.text,
    fontFamily: font.semibold,
    fontSize: 13,
    lineHeight: 20,
  },
});
