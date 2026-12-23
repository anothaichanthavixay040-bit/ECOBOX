"use client";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import SiteHeader from "@/app/site-header";
import { MATERIALS, type MaterialKey } from "@/lib/materials";

type Card = {
  since: string; points: number; points_per_kg: number; sessions: number;
  kg: Record<MaterialKey, number>;
  history: { at: string; location: string; points: number; items: { material: MaterialKey; kg: number }[] }[];
};

const kg = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });
const lo = (k: MaterialKey) => MATERIALS.find((m) => m.key === k)!.lo;

// The card itself: open this page at the station and hold the QR to the scanner.
export default function CardView() {
  const { code } = useParams<{ code: string }>();
  const [card, setCard] = useState<Card | "missing" | "error" | null>(null);
  const [qr, setQr] = useState("");

  useEffect(() => {
    fetch(`/api/users/${encodeURIComponent(code)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setCard, (s) => setCard(s === 404 ? "missing" : "error"));
    // The QR holds this page's URL: a phone camera opens the card, the station scanner reads the code from it.
    const palette = getComputedStyle(document.documentElement);
    QRCode.toString(location.href, {
      type: "svg",
      margin: 1,
      color: {
        dark: palette.getPropertyValue("--forest").trim(),
        light: palette.getPropertyValue("--ivory").trim(),
      },
    }).then(setQr);
  }, [code]);

  return (
    <div className="kraft">
      <SiteHeader />
      <main className="public cardpage">
        {card === null && <p className="note" aria-live="polite">ກຳລັງໂຫຼດ…<span className="en">Loading your card…</span></p>}
        {card === "missing" && (
          <p className="note">ບໍ່ພົບບັດນີ້. ກວດລິ້ງອີກຄັ້ງ ຫຼື ຮັບບັດໃໝ່ຢູ່ໜ້າຫຼັກ.
            <span className="en">There is no card with this link. Check the link, or get a new card on the home page.</span></p>
        )}
        {card === "error" && <p className="note">ໂຫຼດບໍ່ໄດ້ ລອງໃໝ່ພາຍຫຼັງ<span className="en">Your card is unavailable right now. Try again in a minute.</span></p>}

        {typeof card === "object" && card && (
          <>
            <section className="points-card" aria-label="Your points card">
              <div className="qr" role="img" aria-label="QR code of this card" dangerouslySetInnerHTML={{ __html: qr }} />
              <div className="balance">
                <span className="big">{card.points.toLocaleString()}</span>
                <span>ຄະແນນ<span className="en">points</span></span>
              </div>
              <p className="rule">{card.points_per_kg} ຄະແນນ ຕໍ່ 1 kg<span className="en">{card.points_per_kg} points per kg dropped off</span></p>
            </section>

            <ol className="steps card-steps" aria-label="How to use your card">
              <li>ບັນທຶກໜ້ານີ້ໄວ້ (bookmark)<span className="en">Bookmark this page, it is your card</span></li>
              <li>ສະແກນ QR ທີ່ເຄື່ອງ ກ່ອນໃສ່ຂອງ<span className="en">Hold the QR to the station scanner before you drop things in</span></li>
              <li>ຄະແນນເຂົ້າບັດເອງ<span className="en">Points land on your card by themselves</span></li>
            </ol>
            <p className="privacy">ໃຜມີລິ້ງນີ້ກໍເບິ່ງຄະແນນໄດ້ ຢ່າແບ່ງປັນ.<span className="en">Anyone with this link can see your points, so keep it to yourself.</span></p>

            <section className="tally" aria-label="What you brought">
              {MATERIALS.map((m) => (
                <div key={m.key} style={{ "--c": m.color } as React.CSSProperties}>
                  <b>{kg(card.kg[m.key])} kg</b>{m.lo}<span className="en">{m.en}</span>
                </div>
              ))}
            </section>

            <section className="history">
              <h2>ປະຫວັດ<span className="en">Drop-offs</span></h2>
              {card.history.length ? (
                <ul>
                  {card.history.map((h, i) => (
                    <li key={i}>
                      <span>
                        <time dateTime={h.at}>{new Date(h.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>
                        <span className="where">{h.location}</span>
                      </span>
                      <span>{h.items.map((i) => `${lo(i.material)} ${kg(i.kg)} kg`).join(", ")}</span>
                      <b>+{h.points}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="note">ຍັງບໍ່ມີ. ສະແກນບັດທີ່ເຄື່ອງ ECOBOX ເພື່ອເລີ່ມສະສົມ.
                  <span className="en">Nothing yet. Scan this card at any ECOBOX station to start earning.</span></p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
