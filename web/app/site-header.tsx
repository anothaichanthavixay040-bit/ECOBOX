import Link from "next/link";

type Audience = "public" | "account" | "collector" | "staff";

const publicLinks = [
  { href: "/", label: "Home" },
  { href: "/guide", label: "Sorting guide" },
  { href: "/stations", label: "Stations" },
  { href: "/points", label: "Points" },
];

const audienceLinks: Record<Audience, { href: string; label: string }[]> = {
  public: [{ href: "/login", label: "Log in" }, { href: "/dashboard", label: "Staff" }],
  account: [{ href: "/account", label: "My account" }, { href: "/dashboard", label: "Staff" }],
  collector: [{ href: "/collector", label: "My workspace" }, { href: "/dashboard", label: "Staff" }],
  staff: [{ href: "/dashboard", label: "Staff dashboard" }],
};

export default function SiteHeader({ audience = "public" }: { audience?: Audience }) {
  const links = process.env.ECOBOX_PUBLIC_SHARE_MODE === "1"
    ? publicLinks
    : [...publicLinks, ...audienceLinks[audience]];

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="header-brand" href="/" aria-label="ECOBOX home">
          <span className="header-mark" aria-hidden="true">E</span>
          <span><strong>ECOBOX</strong><small>Recycle. Reuse. Earn.</small></span>
        </Link>
        <nav className="header-nav" aria-label="Main navigation">
          {links.map(({ href, label }) => <Link key={href} href={href}>{label}</Link>)}
        </nav>
      </div>
    </header>
  );
}
