import Machines from "@/app/machines";
import SiteHeader from "@/app/site-header";

export const metadata = { title: "ECOBOX — Find a station" };

export default function StationsPage() {
  return (
    <div className="kraft">
      <SiteHeader />
      <main className="public function-page">
        <header className="page-heading">
          <p className="eyebrow">STATION LOCATIONS</p>
          <h1>Find a nearby box.</h1>
          <p>Check the latest station connection and recycling-slot status before you go.</p>
        </header>
        <section className="stations station-page">
          <Machines />
        </section>
      </main>
    </div>
  );
}
