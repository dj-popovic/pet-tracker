import { expect, test } from 'vitest';
import { regionOf } from './region';

test('one place gets the streets around it, and several all fit', () => {
  expect(regionOf([{ lat: 44.8, lon: 20.4 }])).toEqual({
    latitude: 44.8,
    longitude: 20.4,
    latitudeDelta: 0.006,
    longitudeDelta: 0.006,
  });
  const { latitude, latitudeDelta, longitudeDelta } = regionOf([
    { lat: 44, lon: 20 },
    { lat: 46, lon: 21 },
  ]);
  expect([latitude, latitudeDelta, longitudeDelta]).toEqual([45, 3, 1.5]);
});
