"use client";

import { useEffect, useRef, useState } from "react";
import type { LatLngExpression, Map as LeafletMap } from "leaflet";
import type { Machine } from "@/lib/materials";
import type { UserPosition } from "@/lib/use-location";

export default function StationMap({
  machines,
  userPosition,
}: {
  machines: Machine[];
  userPosition: UserPosition | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let map: LeafletMap | undefined;
    let cancelled = false;

    import("leaflet").then((L) => {
      if (cancelled || !container.current) return;
      setError("");
      const mappable = machines.filter((machine): machine is Machine & { latitude: number; longitude: number } =>
        typeof machine.latitude === "number" && Number.isFinite(machine.latitude) &&
        typeof machine.longitude === "number" && Number.isFinite(machine.longitude));
      const points: LatLngExpression[] = mappable.map((machine) => [machine.latitude, machine.longitude]);
      if (userPosition) points.push([userPosition.lat, userPosition.lng]);
      if (!points.length) {
        setError("Station coordinates are not available yet.");
        return;
      }

      map = L.map(container.current, { scrollWheelZoom: false }).setView(points[0], 7);
      const palette = getComputedStyle(document.documentElement);
      const ivory = palette.getPropertyValue("--ivory").trim();
      const forest = palette.getPropertyValue("--forest").trim();
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);

      for (const machine of mappable) {
        const marker = L.marker([machine.latitude, machine.longitude], {
          icon: L.divIcon({
            className: "station-pin-wrap",
            html: `<span class="station-pin ${machine.online ? "online" : "offline"}" aria-hidden="true"></span>`,
            iconSize: [28, 28],
            iconAnchor: [14, 14],
          }),
        }).addTo(map);
        const popup = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = machine.location;
        const details = document.createElement("p");
        details.textContent = `${machine.code} · ${machine.online ? "Online" : "Offline"}`;
        popup.append(title, details);
        marker.bindPopup(popup);
      }

      if (userPosition) {
        L.circleMarker([userPosition.lat, userPosition.lng], {
          radius: 8,
          color: ivory,
          weight: 3,
          fillColor: forest,
          fillOpacity: 1,
        }).addTo(map).bindTooltip("Your location");
      }
      if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 12 });
      window.setTimeout(() => map?.invalidateSize(), 50);
    }).catch(() => {
      if (!cancelled) setError("The map could not load. Check your internet connection and try again.");
    });

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [machines, userPosition]);

  return (
    <div className="map-frame">
      {error && <p className="map-error" role="status">{error}</p>}
      <div className="map-canvas" ref={container} role="region" aria-label="Map of ECOBOX stations" />
      <p className="map-attribution">Markers are approximate. Confirm the venue before travelling.</p>
    </div>
  );
}
