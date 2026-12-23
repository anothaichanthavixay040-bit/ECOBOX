"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type UserPosition = { lat: number; lng: number };
type LocationStatus = "idle" | "waiting" | "ready" | "unavailable" | "denied";

export function useLocationTracking() {
  const [position, setPosition] = useState<UserPosition | null>(null);
  const [status, setStatus] = useState<LocationStatus>("idle");
  const watchId = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
  }, []);

  const start = useCallback(() => {
    if (!navigator.geolocation) {
      setStatus("unavailable");
      return;
    }
    stop();
    setStatus("waiting");
    watchId.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setPosition({ lat: coords.latitude, lng: coords.longitude });
        setStatus("ready");
      },
      (error) => setStatus(error.code === error.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 15_000 },
    );
  }, [stop]);

  useEffect(() => stop, [stop]);
  return { position, status, start, stop };
}
