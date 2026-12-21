"use client";
import { useEffect, useState } from "react";
import { level, MATERIALS, type Machine } from "@/lib/materials";

const ROOM = { closed: ["ປິດຊ່ອງນີ້", "slot closed"], grid: ["ບໍ່ມີຂໍ້ມູນ", "no data"], critical: ["ເຕັມ", "full"], warning: ["ໃກ້ເຕັມ", "almost full"], good: ["ຫວ່າງ", "has room"] };

export default function Machines() {
  const [list, setList] = useState<Machine[] | null | "error">(null);
  useEffect(() => {
    fetch("/api/machines").then((r) => (r.ok ? r.json() : Promise.reject())).then(setList, () => setList("error"));
  }, []);

  if (list === null) return <p className="note" aria-live="polite">ກຳລັງໂຫຼດ…<span className="en">Loading stations…</span></p>;
  if (list === "error") return <p className="note">ໂຫຼດບໍ່ໄດ້ ລອງໃໝ່ພາຍຫຼັງ<span className="en">Station status is unavailable. Try again in a minute.</span></p>;
  if (!list.length) return <p className="note">ຍັງບໍ່ມີເຄື່ອງ<span className="en">No stations installed yet.</span></p>;

  // Open stations first: that's where someone can go right now.
  const sorted = [...list].sort((a, b) => +b.online - +a.online);
  return (
    <ul className="station-list">
      {sorted.map((m) => (
        <li key={m.code} className={m.online ? "station" : "station closed"}>
          <div className="where">
            <h3>{m.location}</h3>
            <span className="code">{m.code}</span>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(m.location)}`} target="_blank" rel="noopener">
              ເບິ່ງແຜນທີ່<span className="en">Open map</span>
            </a>
          </div>
          {m.online ? (
            <div className="gauges">
              {MATERIALS.map((mat) => {
                const { fill, closed } = m.compartments[mat.key], l = closed ? "closed" : level(fill);
                return (
                  <div key={mat.key} className={l === "closed" ? "gauge off" : "gauge"} style={{ "--c": mat.color } as React.CSSProperties}>
                    <div className="tube" role="img" aria-label={`${mat.en}: ${fill == null ? "no data" : `${fill}% full`}`}>
                      <span style={{ height: `${fill ?? 0}%` }} />
                    </div>
                    <b>{mat.lo}</b>
                    <span className={`room ${l}`}>{ROOM[l][0]}<span className="en">{ROOM[l][1]}</span></span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="closed-note">ປິດຊົ່ວຄາວ<span className="en">Closed for now, try another station</span></p>
          )}
        </li>
      ))}
    </ul>
  );
}
