import Image from "next/image";
import Link from "next/link";
import SiteHeader from "./site-header";

export const metadata = { title: "ECOBOX — ຈຸດຮັບບັນຈຸພັນ / Packaging collection points" };

export default function Home() {
  return (
    <div className="kraft">
      <SiteHeader />
      <main className="public home-page">
        <section className="masthead-copy home-brand-card">
          <div className="home-machine-photo">
            <Image
              src="/ecobox-recycling-machine.webp"
              alt="A person inserting a plastic bottle into an ECOBOX recycling machine"
              fill
              priority
              sizes="(max-width: 720px) 80vw, 36vw"
            />
          </div>
          <div className="home-brand-copy">
            <p className="eyebrow">SMART RECYCLING, MADE SIMPLE</p>
            <h1 className="wordmark">ECOBOX</h1>
            <p className="tagline">
              ບໍ່ຖິ້ມບັນຈຸພັນ ເມື່ອມັນຍັງມີຊີວິດທີສອງໄດ້
              <span className="en">Don&apos;t throw packaging away when it can have a second life.</span>
            </p>
            <div className="home-explainer">
              <section>
                <h2>What is ECOBOX?</h2>
                <p>A smart collection point for recycling plastic bottles and aluminium cans.</p>
              </section>
              <section>
                <h2>How does it work?</h2>
                <p>Choose the item, use the matching slot, then scan or tap your points card to collect rewards.</p>
              </section>
            </div>
          </div>
        </section>

        <section className="home-intro">
          <p className="eyebrow">ECOBOX, MADE SIMPLE</p>
          <h2>Choose what you need.</h2>
          <p>Find a station, check what to recycle, or start earning points.</p>
        </section>

        <nav className="feature-grid" aria-label="Explore ECOBOX">
          <Link className="feature-card" href="/guide">
            <span className="feature-index">01</span>
            <h3>Sorting guide</h3>
            <p>See what belongs in each slot and how to use a box.</p>
            <span className="feature-link">View the guide <span aria-hidden="true">→</span></span>
          </Link>
          <Link className="feature-card" href="/stations">
            <span className="feature-index">02</span>
            <h3>Find a station</h3>
            <p>Check station locations and the latest box status.</p>
            <span className="feature-link">Browse stations <span aria-hidden="true">→</span></span>
          </Link>
          <Link className="feature-card" href="/points">
            <span className="feature-index">03</span>
            <h3>Get points</h3>
            <p>Create a points card and keep your recycling rewards together.</p>
            <span className="feature-link">Get a points card <span aria-hidden="true">→</span></span>
          </Link>
        </nav>
      </main>
    </div>
  );
}
