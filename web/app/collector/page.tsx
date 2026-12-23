"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import StationMap from "@/app/station-map";
import SiteHeader from "@/app/site-header";
import { apiRequest } from "@/lib/api-request";
import { MATERIALS, type Machine } from "@/lib/materials";
import { useLocationTracking } from "@/lib/use-location";

type Pickup = { collected_at: string; collected_kg: number | null; collector_email: string } | null;
type CollectorStation = Machine & { id: number; last_pickup: Pickup };
type Profile = { email: string; role: "user" | "collector" };

const distance = (a: { lat: number; lng: number }, b: Machine) => {
  if (typeof b.latitude !== "number" || typeof b.longitude !== "number") return Infinity;
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(b.latitude - a.lat), dLng = radians(b.longitude - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

export default function CollectorPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stations, setStations] = useState<CollectorStation[]>([]);
  const [weights, setWeights] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { position, status, start, stop } = useLocationTracking();

  const load = useCallback(async () => {
    try {
      const account = await apiRequest<Profile>("/api/auth/me");
      if (account.role !== "collector") {
        window.location.replace("/account");
        return;
      }
      const list = await apiRequest<CollectorStation[]>("/api/collector/stations");
      setProfile(account);
      setStations(list);
      setError("");
    } catch (reason) {
      if (/sign in/i.test((reason as Error).message)) window.location.replace("/login");
      else setError((reason as Error).message);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const account = await apiRequest<Profile>("/api/auth/me");
        if (!active) return;
        if (account.role !== "collector") {
          router.replace("/account");
          return;
        }
        const list = await apiRequest<CollectorStation[]>("/api/collector/stations");
        if (active) {
          setProfile(account);
          setStations(list);
          setError("");
        }
      } catch (reason) {
        if (active) {
          if (/sign in/i.test((reason as Error).message)) router.replace("/login");
          else setError((reason as Error).message);
        }
      }
    })();
    return () => { active = false; };
  }, [router]);
  useEffect(() => stop, [stop]);

  const ordered = useMemo(() => [...stations].sort((a, b) => {
    const fill = (machine: CollectorStation) => Math.max(...MATERIALS.map((material) => machine.compartments[material.key].fill ?? -1));
    if (!position) return fill(b) - fill(a);
    return distance(position, a) - distance(position, b);
  }), [stations, position]);

  async function recordPickup(station: CollectorStation) {
    setBusyId(station.id);
    setMessage("");
    setError("");
    try {
      const value = weights[station.id];
      const result = await apiRequest<{ message: string }>("/api/collector/pickups", "POST", {
        machine_id: station.id,
        ...(value ? { collected_kg: Number(value) } : {}),
      });
      setMessage(`${station.location}: ${result.message}`);
      setWeights((current) => ({ ...current, [station.id]: "" }));
      await load();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function logout() {
    await apiRequest<{ ok: boolean }>("/api/auth/logout", "POST");
    router.replace("/login");
  }

  return (
    <>
      <SiteHeader audience="collector" />
      <main className="account-shell">
      <header className="account-header">
        <div><p>{profile ? `Signed in as ${profile.email}` : "Collector account"}</p></div>
        <button className="soft-button" onClick={logout}>Sign out</button>
      </header>
      <section className="account-hero collector-hero">
        <div><p className="eyebrow">WASTE COLLECTOR</p><h1>Plan a pickup.</h1>
          <p>Check live fill levels, choose a station, then record the waste you collected.</p></div>
        <div className="collector-callout"><strong>Pickup access is recorded here.</strong><span>This version does not remotely unlock box doors. Use your authorised physical access method.</span></div>
      </section>
      {error && <p className="account-message error-message" role="alert">{error}</p>}
      {message && <p className="account-message" role="status">{message}</p>}
      <section className="account-section">
        <div className="section-heading">
          <div><p className="eyebrow">LIVE STATION STATUS</p><h2>Boxes ready for service</h2></div>
          <button className="soft-button" onClick={position ? stop : start}>{position ? "Stop location sharing" : "Find nearby"}</button>
        </div>
        <p className="field-hint">
          {status === "waiting" ? "Waiting for location permission…" :
            position ? "Sorted by distance. Your current location is not stored." :
              "Use your location to sort stations nearby, or review fill levels below."}
        </p>
        <StationMap machines={stations} userPosition={position} />
        <div className="collector-stations">
          {ordered.map((station) => {
            const fill = Math.max(...MATERIALS.map((material) => station.compartments[material.key].fill ?? -1));
            const km = position ? distance(position, station) : Infinity;
            return (
              <article className="collector-station" key={station.id}>
                <div className="collector-station-heading">
                  <div><p className="eyebrow">{station.code} · {station.online ? "ONLINE" : "OFFLINE"}</p><h3>{station.location}</h3></div>
                  <strong className={fill >= 80 ? "fill-alert" : ""}>{fill < 0 ? "No reading" : `${fill}% max fill`}</strong>
                </div>
                <div className="slot-statuses">
                  {MATERIALS.map((material) => {
                    const compartment = station.compartments[material.key];
                    return <span key={material.key}>{material.name}: {compartment.fill === null ? "No reading" : `${compartment.fill}% full`}</span>;
                  })}
                </div>
                <p className="field-hint">
                  {Number.isFinite(km) ? `${km.toFixed(1)} km away` : "Distance unavailable"} · approximate map marker
                </p>
                {station.last_pickup && (
                  <p className="field-hint">Last pickup: {new Date(station.last_pickup.collected_at).toLocaleString()}
                    {station.last_pickup.collected_kg != null ? ` · ${station.last_pickup.collected_kg} kg recorded` : ""}
                  </p>
                )}
                <div className="pickup-form">
                  <label htmlFor={`kg-${station.id}`}>Collected weight (kg, optional)</label>
                  <input id={`kg-${station.id}`} type="number" min="0" max="500" step="0.001"
                    value={weights[station.id] ?? ""} onChange={(event) => setWeights((current) => ({ ...current, [station.id]: event.target.value }))} />
                  <button disabled={busyId === station.id || !station.online} onClick={() => recordPickup(station)}>
                    {busyId === station.id ? "Saving…" : "Record completed pickup"}
                  </button>
                </div>
                {!station.online && <p className="field-hint">Station is offline; wait for its connection before recording a pickup.</p>}
              </article>
            );
          })}
        </div>
      </section>
      <footer className="account-footer"><Link href="/">Public station guide</Link><Link href="/account">User view</Link></footer>
      </main>
    </>
  );
}
