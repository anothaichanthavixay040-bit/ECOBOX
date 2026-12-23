"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import StationMap from "@/app/station-map";
import SiteHeader from "@/app/site-header";
import { apiRequest } from "@/lib/api-request";
import { distanceToStationKm } from "@/lib/geo";
import { MATERIALS, type Machine } from "@/lib/materials";
import { useLocationTracking } from "@/lib/use-location";

type Profile = {
  email: string;
  role: "user" | "collector";
  card_code: string;
  points: number;
  sessions: number;
  kg: Record<(typeof MATERIALS)[number]["key"], number>;
};

export default function AccountPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stations, setStations] = useState<Machine[]>([]);
  const [error, setError] = useState("");
  const { position, status, start, stop } = useLocationTracking();

  useEffect(() => {
    Promise.all([
      apiRequest<Profile>("/api/auth/me"),
      apiRequest<Machine[]>("/api/machines"),
    ]).then(([account, list]) => {
      if (account.role === "collector") {
        router.replace("/collector");
        return;
      }
      setProfile(account);
      setStations(list);
    })
      .catch((reason: Error) => {
        if (/sign in/i.test(reason.message)) router.replace("/login");
        else setError(reason.message);
      });
  }, [router]);

  async function logout() {
    try {
      await apiRequest<{ ok: boolean }>("/api/auth/logout", "POST");
      router.replace("/login");
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  const nearest = useMemo(() => [...stations].sort((a, b) =>
    position ? distanceToStationKm(position, a) - distanceToStationKm(position, b) : 0), [stations, position]);

  if (!profile) return (
    <>
      <SiteHeader audience="account" />
      <main className="account-shell"><p className="account-message">{error || "Loading your ECOBOX account…"}</p></main>
    </>
  );
  const cardUrl = `/card/${profile.card_code}`;

  return (
    <>
      <SiteHeader audience="account" />
      <main className="account-shell">
      <header className="account-header">
        <div><p>Hi there, {profile.email}</p></div>
        <button className="soft-button" onClick={logout}>Sign out</button>
      </header>
      <section className="account-hero account-overview-hero">
        <div><p className="eyebrow">YOUR ECOBOX ACCOUNT</p><h1>Small actions, real impact.</h1>
          <p>Find a nearby station, check whether it has space, and keep an eye on your points.</p></div>
        <div className="points-tile"><span>Points balance</span><strong>{profile.points.toLocaleString()}</strong><Link href={cardUrl}>View your points card</Link></div>
      </section>

      {error && <p className="account-message" role="alert">{error}</p>}
      <section className="account-section">
        <div className="section-heading">
          <div><p className="eyebrow">FIND A DROP-OFF</p><h2>Stations near you</h2></div>
          <button className="soft-button" onClick={position ? stop : start}>
            {position ? "Stop location sharing" : "Find near me"}
          </button>
        </div>
        <p className="field-hint">
          {status === "waiting" ? "Waiting for your location permission…" :
            status === "ready" ? "Your location is used only on this page to sort nearby stations." :
              status === "denied" ? "Location access was denied. You can still browse all stations." :
                status === "unavailable" ? "Location is unavailable. You can still browse all stations." :
                  "Allow location access to sort stations by distance. Your location is not saved."}
        </p>
        <StationMap machines={stations} userPosition={position} />
        <div className="station-cards">
          {nearest.map((station) => {
            const km = position ? distanceToStationKm(position, station) : Infinity;
            const levels = MATERIALS.map((material) => station.compartments[material.key].fill);
            const freeSlots = levels.filter((fill) => fill !== null && fill < 95).length;
            return (
              <article className="station-summary" key={station.code}>
                <div><span className={`station-dot ${station.online ? "is-online" : ""}`} />
                  <strong>{station.location}</strong></div>
                <p>{station.online ? `${freeSlots} of ${MATERIALS.length} slots currently accepting items` : "Status is offline; check before travelling."}</p>
                <p className="field-hint">{Number.isFinite(km) ? `${km.toFixed(1)} km away` : station.code} · marker is approximate</p>
                <div className="slot-statuses">
                  {MATERIALS.map((material) => {
                    const fill = station.compartments[material.key].fill;
                    return <span key={material.key}>{material.name}: {fill === null ? "No reading" : `${fill}% full`}</span>;
                  })}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="account-section howto-section">
        <p className="eyebrow">HOW TO USE A BOX</p><h2>Three easy steps</h2>
        <ol className="howto-list">
          <li><b>Check the station</b><span>Choose an online box with room in the right slot.</span></li>
          <li><b>Scan your points card</b><span>Show the QR code on your points card at the station scanner.</span></li>
          <li><b>Sort and deposit</b><span>Empty and rinse aluminium cans and plastic bottles, then use the matching slot.</span></li>
        </ol>
      </section>
      <footer className="account-footer"><Link href="/">Public station guide</Link><Link href={cardUrl}>Points card</Link></footer>
      </main>
    </>
  );
}
