import { MATERIALS } from "@/lib/materials";
import GetCard from "./get-card";
import Machines from "./machines";

export const metadata = { title: "ECOBOX — ຈຸດຮັບບັນຈຸພັນ / Packaging collection points" };

const RULES = {
  cardboard: ["ສະອາດ ແລະ ແຫ້ງ. ກ່ອງທີ່ຍັງດີ ບໍ່ຕ້ອງພັບ, ອາດນຳໃຊ້ຄືນໄດ້.", "Clean and dry. Keep good boxes whole, they may be reused."],
  plastic: ["ສະອາດ, ແຫ້ງ, ບໍ່ມີເສດອາຫານ.", "Clean, dry, no food left on it."],
  tape: ["ແກະອອກຈາກກ່ອງ ແລ້ວໃສ່ແຍກຕ່າງຫາກ.", "Peel it off the box and put it in on its own."],
};

const STEPS = [
  ["ເລືອກວັດສະດຸຢູ່ໜ້າຈໍ", "Pick the material on the screen"],
  ["ໃສ່ໃນຊ່ອງທີ່ມີສີດຽວກັນ", "Drop it in the slot with the same colour"],
  ["ລໍຖ້າໜ້າຈໍບອກນ້ຳໜັກ", "Wait for the screen to show the weight"],
];

// Public: what to bring, how, and which station has room (handover Phase 3). No login.
export default function Home() {
  return (
    <div className="kraft">
      <main className="public">
        <header className="masthead">
          <h1 className="wordmark">ECOBOX</h1>
          <p className="tagline">
            ບໍ່ຖິ້ມບັນຈຸພັນ ເມື່ອມັນຍັງມີຊີວິດທີສອງໄດ້
            <span className="en">Don&apos;t throw packaging away when it can have a second life.</span>
          </p>
        </header>

        {/* The station's front panel: one slot per stream, sized like the real openings (cardboard widest). */}
        <section className="panel" aria-label="What goes in each slot">
          {MATERIALS.map((m) => (
            <div key={m.key} className={`slot slot-${m.key}`} style={{ "--c": m.color } as React.CSSProperties}>
              <div className="opening" aria-hidden="true" />
              <div className="sticker">
                <h2>{m.lo}<span className="en">{m.en}</span></h2>
                <p>{RULES[m.key][0]}<span className="en">{RULES[m.key][1]}</span></p>
              </div>
            </div>
          ))}
        </section>

        <ol className="steps" aria-label="How to use">
          {STEPS.map(([lo, en]) => <li key={en}>{lo}<span className="en">{en}</span></li>)}
        </ol>

        <section className="earn">
          <div>
            <h2>ສະສົມຄະແນນ<span className="en">Earn points</span></h2>
            <p>
              ສະແກນບັດ QR ທີ່ເຄື່ອງກ່ອນໃສ່ຂອງ ແລ້ວໄດ້ຄະແນນທຸກກິໂລ. ບໍ່ມີບັດກໍໃສ່ໄດ້ຄືເກົ່າ.
              <span className="en">Scan your QR card at the station before you drop things in and earn points for every kilo. No card? You can still drop off.</span>
            </p>
            <p className="muted-kraft">
              ບໍ່ຖາມຊື່ ຫຼື ເບີໂທ, ບັດຢູ່ໃນມືຖືຂອງເຈົ້າ.
              <span className="en">No name or phone number asked. The card lives on your phone.</span>
            </p>
          </div>
          <GetCard />
        </section>

        <section className="stations">
          <h2>ຈຸດຕັ້ງເຄື່ອງ<span className="en">Where to find a station</span></h2>
          <Machines />
        </section>

        <footer>
          <p>
            ເງື່ອນໄຂການຮັບ ກຳລັງຕົກລົງກັບຄູ່ຮ່ວມງານຣີໄຊເຄິນໃນທ້ອງຖິ່ນ.
            <span className="en">What we accept is still being agreed with local recycling partners.</span>
          </p>
          <a href="/dashboard">Staff sign-in</a>
        </footer>
      </main>
    </div>
  );
}
