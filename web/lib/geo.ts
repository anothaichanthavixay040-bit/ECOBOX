import type { Machine } from "./materials";

export function distanceToStationKm(position: { lat: number; lng: number }, station: Machine) {
  if (typeof station.latitude !== "number" || typeof station.longitude !== "number") return Infinity;
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(station.latitude - position.lat);
  const dLng = radians(station.longitude - position.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(position.lat)) * Math.cos(radians(station.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
