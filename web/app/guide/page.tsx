import Image from "next/image";
import SiteHeader from "@/app/site-header";
import { MATERIALS, type MaterialKey } from "@/lib/materials";

export const metadata = { title: "ECOBOX — Sorting guide" };

const RULES = {
  aluminium_can: ["ລ້າງໃຫ້ສະອາດ ແລະ ເທນ້ຳອອກໃຫ້ໝົດ.", "Empty and rinse the can before recycling."],
  plastic_bottle: ["ລ້າງໃຫ້ສະອາດ ແລະ ເທນ້ຳອອກໃຫ້ໝົດ.", "Empty and rinse the bottle before recycling."],
} satisfies Record<MaterialKey, [string, string]>;

const STEPS = [
  {
    lo: "ໃສ່ຂວດ ຫຼື ກະປ໋ອງທີ່ສະອາດໃນຊ່ອງສີດຽວກັນ",
    en: "Insert a clean bottle or can into the matching slot",
    alt: "Illustration of inserting a bottle or can",
  },
  {
    lo: "ລໍຖ້າໃຫ້ເຄື່ອງສະແກນ ແລະ ນັບຈຳນວນ",
    en: "Wait for the box to scan and count your item",
    alt: "Illustration of a phone screen scanning an item",
  },
  {
    lo: "ແຕະ ຫຼື ສະແກນບັດຄະແນນ ຫຼື ໂທລະສັບຂອງທ່ານ",
    en: "Tap or scan your points card or phone",
    alt: "Illustration of tapping a points card or phone",
  },
  {
    lo: "ກວດເບິ່ງຈຳນວນທີ່ໜ້າຈໍ ແລະ ຮັບຄະແນນລາງວັນ",
    en: "Check the screen for your item count and points reward",
    alt: "Illustration of a recycling reward",
  },
];

export default function GuidePage() {
  return (
    <div className="kraft">
      <SiteHeader />
      <main className="public function-page">
        <header className="page-heading">
          <p className="eyebrow">SORTING GUIDE</p>
          <h1>What can I recycle?</h1>
          <p>Bring clean aluminium cans and plastic bottles. Use the matching slot.</p>
        </header>
        <section className="panel guide-panel" aria-label="Accepted materials">
          {MATERIALS.map((material) => (
            <article key={material.key} className={`slot slot-${material.key}`}
              style={{ "--c": material.key === "plastic_bottle" ? "var(--forest)" : material.color } as React.CSSProperties}>
              <div className="sticker">
                <h2>{material.lo}<span className="en">{material.en}</span></h2>
                <p>{RULES[material.key][0]}<span className="en">{RULES[material.key][1]}</span></p>
              </div>
            </article>
          ))}
        </section>
        <section className="guide-steps">
          <h2>How to use a box</h2>
          <ol className="steps" aria-label="How to use">
            {STEPS.map(({ lo, en, alt }, index) => (
              <li key={en}>
                <Image
                  className="step-illustration"
                  src={`/ecobox-howto-${index + 1}.webp`}
                  alt={alt}
                  width={160}
                  height={160}
                />
                <span className="step-copy">{lo}<span className="en">{en}</span></span>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
