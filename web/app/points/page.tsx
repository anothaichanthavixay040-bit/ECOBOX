import GetCard from "@/app/get-card";
import SiteHeader from "@/app/site-header";

export const metadata = { title: "ECOBOX — Points card" };

export default function PointsPage() {
  return (
    <div className="kraft">
      <SiteHeader />
      <main className="public function-page">
        <header className="page-heading">
          <p className="eyebrow">POINTS CARD</p>
          <h1>Keep your rewards in one place.</h1>
          <p>Scan your card at an ECOBOX station to collect points for every kilogram recycled.</p>
        </header>
        <section className="points-promo">
          <div>
            <h2>Start with a free card.</h2>
            <p>No name or phone number is required. Save your card link and show its QR code at the station.</p>
          </div>
          <GetCard />
        </section>
        <p className="privacy points-privacy">
          ໃຜມີລິ້ງນີ້ກໍເບິ່ງຄະແນນໄດ້ ຢ່າແບ່ງປັນ.
          <span className="en">Anyone with your card link can see your points, so keep it private.</span>
        </p>
      </main>
    </div>
  );
}
