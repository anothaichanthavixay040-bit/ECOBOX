"use client";
import { Chart, registerables } from "chart.js";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import SiteHeader from "@/app/site-header";
import { level, MATERIALS, type Machine, type MaterialKey } from "@/lib/materials";

Chart.register(...registerables);

type Summary = {
  synced_at: string | null;
  daily: { dates: string[] } & Record<MaterialKey, number[]>;
  sessions: number;
  card_sessions: number;
  failed_attempts: Record<"full" | "closed" | "nothing" | "lost", number>;
  boxes: { inspected: number; reused: number };
  transfer_totals: { transferred_kg: number; confirmed_kg: number };
  machines: (Machine & { id: number })[];
  transfers: { id: number; date: string; machine: string; partner: string; material: MaterialKey; kg: number; confirmed_kg: number | null; status: string }[];
  partners: { id: number; name: string }[];
};

const kg = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 3 }); // DB precision; 2 showed 0.001 kg as "0"
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + "%" : "—");
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - +new Date(iso)) / 60e3);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};
const today = () => new Date().toLocaleDateString("sv"); // YYYY-MM-DD in local time
const nameOf = (k: MaterialKey) => MATERIALS.find((m) => m.key === k)!.name;

async function api(method: string, url: string, body?: object) {
  // location.origin, not a relative URL: Chromium rejects relative fetches on a page opened as http://user:pass@host.
  const r = await fetch(new URL(url, location.origin), {
    method, body: body && JSON.stringify(body),
    headers: { Accept: "application/json", "Content-Type": "application/json" },
  });
  if (r.ok) return r.json();
  if (r.status === 401) throw new Error("Your sign-in expired. Reload the page to sign in again.");
  const msg = (await r.json().catch(() => ({}))).message;
  throw new Error([msg].flat().join("; ") || `API error ${r.status}`); // Nest sends validation errors as a list
}

/** Push alerts on this phone/computer (PWA). The API sends them when a bin fills or a station goes offline. */
function AlertsToggle() {
  const [state, setState] = useState<"loading" | "off" | "on" | "blocked" | "iphone" | "unsupported">("loading");
  const [error, setError] = useState("");
  useEffect(() => {
    (async () => {
      // iPhone only allows push for apps added to the Home Screen.
      if (!("serviceWorker" in navigator && "PushManager" in window)) throw /iPhone|iPad/.test(navigator.userAgent) ? "iphone" : "unsupported";
      const sub = await (await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })).pushManager.getSubscription();
      return Notification.permission === "denied" ? "blocked" : sub ? "on" : "off";
    })().catch((e) => (e === "iphone" ? e : "unsupported")).then(setState);
  }, []);

  async function toggle() {
    setError("");
    try {
      const reg = await navigator.serviceWorker.ready;
      if (state === "on") {
        await (await reg.pushManager.getSubscription())?.unsubscribe(); // the API drops it on its next send (410)
        return setState("off");
      }
      const { key } = await api("GET", "/api/push/key");
      if (!key) throw new Error("Push is not set up on the server (VAPID keys).");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api("POST", "/api/push", sub.toJSON());
      setState("on");
    } catch (e) {
      if (Notification.permission === "denied") return setState("blocked");
      setError((e as Error).name === "AbortError" // the browser couldn't reach its own push service
        ? "Alerts not turned on: this browser can't reach its push service. Use a normal (not private) window, or restart the browser and try again."
        : `Alerts not turned on: ${(e as Error).message}`);
    }
  }

  if (state === "loading" || state === "unsupported") return null;
  if (state === "iphone") return <span className="alerts-hint">For alerts: Share, then Add to Home Screen, then open ECOBOX from there.</span>;
  if (state === "blocked") return <span className="alerts-hint">Alerts are blocked. Allow notifications for this site in the browser settings.</span>;
  return (
    <>
      <button type="button" className="alerts-toggle" aria-pressed={state === "on"} onClick={toggle}>
        {state === "on" ? "Alerts on" : "Turn on alerts"}
      </button>
      {error && <span className="alerts-hint" role="alert">{error}</span>}
    </>
  );
}

function CollectorApprovals() {
  const [accounts, setAccounts] = useState<{ id: number; email: string; created_at: string }[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const load = useCallback(() => api("GET", "/api/admin/collectors/pending")
    .then((rows) => { setAccounts(rows); setError(""); }, (e) => setError(`Could not load collector requests: ${e.message}`)), []);
  useEffect(() => { load(); }, [load]);

  async function approve(id: number) {
    setBusyId(id);
    setError("");
    try {
      await api("PATCH", `/api/admin/collectors/${id}/approve`);
      await load();
    } catch (e) {
      setError(`Approval was not saved: ${(e as Error).message}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="card">
      <h2>Collector access requests <small>Email-verified collectors need staff approval before pickup access.</small></h2>
      {error && <p role="alert">{error}</p>}
      {!accounts.length && !error ? <p className="muted">No verified collector requests are waiting.</p> : (
        <ul className="approval-list">
          {accounts.map((account) => (
            <li key={account.id}>
              <span><strong>{account.email}</strong><small>Requested {new Date(account.created_at).toLocaleDateString()}</small></span>
              <button type="button" disabled={busyId === account.id} onClick={() => approve(account.id)}>
                {busyId === account.id ? "Approving…" : "Approve collector"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const Status = ({ lvl, children }: { lvl: string; children: ReactNode }) => (
  <span className="status"><span className="dot" style={{ background: `var(--${lvl})` }} />{children}</span>
);

/** Every staff form: fields sent as JSON, then the dashboard reloads. Message shows beside the form. */
function ApiForm({ action, onSaved, children, style }: { action: string; onSaved: () => void; children: ReactNode; style?: React.CSSProperties }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const [method, url] = action.split(" ");
    setBusy(true); // no double submit
    try {
      await api(method, url, Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== "")));
      form.reset();
      setMsg(`Saved ${new Date().toLocaleTimeString()}.`);
      onSaved();
    } catch (err) {
      setMsg(`Not saved: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="inline" onSubmit={submit} style={style}>
      <fieldset disabled={busy} style={{ display: "contents" }}>{children}</fieldset>
      {msg && <span role="status" className="muted">{msg}</span>}
    </form>
  );
}

function DailyChart({ daily }: { daily: Summary["daily"] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const chart = useRef<Chart<"bar"> | null>(null);
  const [theme, setTheme] = useState(0);
  useEffect(() => { // colours are read once per chart, so redraw it when light/dark mode changes
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const redraw = () => { chart.current?.destroy(); chart.current = null; setTheme((t) => t + 1); };
    mq.addEventListener("change", redraw);
    return () => mq.removeEventListener("change", redraw);
  }, []);
  useEffect(() => {
    const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    const labels = daily.dates.map((s) => new Date(s + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    const datasets = MATERIALS.map((m) => ({
      label: m.name, data: daily[m.key], backgroundColor: css(`--s-${m.key.replaceAll("_", "-")}`),
      borderColor: css("--surface"), borderWidth: { top: 2 }, borderRadius: 4, borderSkipped: "bottom" as const,
    }));
    if (chart.current) { // live refresh: update in place, no re-animation
      chart.current.data.labels = labels;
      chart.current.data.datasets.forEach((d, i) => (d.data = datasets[i].data));
      chart.current.update("none");
      return;
    }
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; // same face as the page
    const tick = { color: css("--ink-2") };
    chart.current = new Chart(canvas.current!, {
      type: "bar",
      data: { labels, datasets },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "start", labels: { ...tick, boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 3 } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${kg(c.parsed.y ?? 0)} kg`, footer: (items) => `Total: ${kg(sum(items.map((i) => i.parsed.y ?? 0)))} kg` } },
        },
        scales: {
          x: { stacked: true, grid: { display: false }, border: { color: css("--axis") }, ticks: tick },
          y: { stacked: true, grid: { color: css("--grid") }, border: { display: false }, ticks: tick, title: { display: true, text: "kg", ...tick } },
        },
      },
    });
  }, [daily, theme]);
  useEffect(() => () => { chart.current?.destroy(); chart.current = null; }, []);
  return <div className="chart-box"><canvas ref={canvas} aria-label="Daily collected weight by material" /></div>;
}

export default function Dashboard() {
  const [d, setD] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api("GET", "/api/dashboard/summary").then((s) => { setD(s); setError(""); }, (e) => setError(`Refresh failed: ${e.message}`)), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 10e3); // ponytail: 10 s polling, switch to SSE if many dashboards stay open
    return () => clearInterval(t);
  }, [load]);

  if (!d) return <main lang="en" className="dash"><p className="card" style={{ margin: 24 }}>{error ? `Could not load data: ${error}` : "Loading…"}</p></main>;

  const { transferred_kg: transferred, confirmed_kg: confirmed } = d.transfer_totals;
  // Collection reliability (handover §13): deposits that went in / every time someone tried.
  const failedTotal = sum(Object.values(d.failed_attempts));
  const why = ([["full", "slot full"], ["closed", "slot closed"], ["nothing", "nothing put in"], ["lost", "not saved, queue full"]] as const)
    .filter(([k]) => d.failed_attempts[k]).map(([k, label]) => `${d.failed_attempts[k]} ${label}`).join(", ");
  const machineOptions = [<option key="" value="">Choose…</option>, ...d.machines.map((m) => <option key={m.id} value={m.id}>{m.code}, {m.location}</option>)];

  // What staff should do at each station, worst first. This replaces a separate alerts list.
  const rank = { critical: 0, warning: 1 } as Record<string, number>;
  const stations = d.machines.map((mc) => {
    const tasks: [string, string][] = mc.online ? [] : [["critical", `Offline, last seen ${ago(mc.last_seen)}. Check power and Wi-Fi.`]];
    for (const m of MATERIALS) {
      if (mc.compartments[m.key].closed) tasks.push(["grid", `${m.name} slot is closed. Reopen it once it's fixed.`]);
      const l = level(mc.compartments[m.key].fill);
      if (l === "critical") tasks.push(["critical", `Empty the ${m.name.toLowerCase()} bin now.`]);
      if (l === "warning") tasks.push(["warning", `Schedule a ${m.name.toLowerCase()} pickup.`]);
    }
    const worst = tasks.some((t) => t[0] === "critical") ? "critical" : tasks.some((t) => t[0] === "warning") ? "warning" : "good";
    return { mc, tasks, worst };
  }).sort((a, b) => (rank[a.worst] ?? 2) - (rank[b.worst] ?? 2) || a.mc.code.localeCompare(b.mc.code));
  const busy = stations.filter((s) => s.worst !== "good").length;

  // Close or reopen one slot; the station hears about it within a minute (its readings reply).
  async function toggleSlot(mc: Summary["machines"][number], key: MaterialKey) {
    const closed = MATERIALS.map((m) => m.key).filter((k) => mc.compartments[k].closed !== (k === key));
    try {
      await api("PATCH", `/api/machines/${mc.id}/closed`, { closed });
      load();
    } catch (e) {
      setError(`${mc.code} not updated: ${(e as Error).message}`);
    }
  }

  return (
    <>
      <SiteHeader audience="staff" />
      <div lang="en" className="dash">
      <header>
        <h1>Staff dashboard</h1>
        <span className="sub">Stations and activity, last 14 days</span>
        <span className="sync" role="status">{error || `Last sync ${ago(d.synced_at)}`}</span>
        <AlertsToggle />
      </header>
      <main>
        <CollectorApprovals />
        <section aria-labelledby="stations-h">
          <h2 id="stations-h" className="section-title">Stations <small>{busy ? `${busy} of ${stations.length} need a visit` : "All stations OK"}</small></h2>
          <ul className="boards">
            {stations.map(({ mc, tasks, worst }) => (
              <li key={mc.id} className={`board ${worst}`}>
                <div className="board-head">
                  <span className="code">{mc.code}</span>
                  <Status lvl={mc.online ? "good" : "critical"}>{mc.online ? "Online" : "Offline"}</Status>
                </div>
                <p className="loc">{mc.location}</p>
                <div className={mc.online ? "bins" : "bins stale"}>
                  {MATERIALS.map((m) => {
                    const c = mc.compartments[m.key];
                    return (
                      <div key={m.key} className={c.closed ? "bin closed" : "bin"}>
                        <div className="tube" role="img" aria-label={`${m.name}: ${c.fill == null ? "no data" : `${c.fill}% full`}`}>
                          <span style={{ height: `${c.fill ?? 0}%`, background: `var(--${level(c.fill)})` }} />
                        </div>
                        <b>{c.closed ? "Closed" : c.fill == null ? "—" : `${c.fill}%`}</b>
                        <span><i className="swatch" style={{ background: m.color }} /> {m.name}</span>
                        <span className="kg">{c.kg == null ? "—" : `${kg(c.kg)} kg`}</span>
                        <button type="button" className="slot-toggle" onClick={() => toggleSlot(mc, m.key)}
                          aria-label={`${c.closed ? "Reopen" : "Close"} the ${m.name.toLowerCase()} slot on ${mc.code}`}>
                          {c.closed ? "Reopen" : "Close"}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <ul className="tasks">
                  {tasks.length ? tasks.map(([l, t]) => <li key={t}><span className="dot" style={{ background: `var(--${l})` }} />{t}</li>)
                    : <li><span className="dot" style={{ background: "var(--good)" }} />Nothing to do.</li>}
                </ul>
              </li>
            ))}
          </ul>
        </section>

        {/* KPIs: measured vs verified kept separate (handover §10) */}
        <section className="card ledger" aria-label="Key indicators">
          {MATERIALS.map((m) => (
            <div key={m.key} className="kpi">
              <div className="label"><span className="swatch" style={{ background: m.color }} />{m.name} collected</div>
              <div className="value">{kg(sum(d.daily[m.key]))} <small>kg</small></div>
            </div>
          ))}
          <div className="kpi">
            <div className="label">Collection sessions</div>
            <div className="value">{d.sessions}</div>
            <div className="note">{d.card_sessions} with a points card ({pct(d.card_sessions, d.sessions)})</div>
            <div className="note">
              {pct(d.sessions, d.sessions + failedTotal)} of attempts went in{why && `. Missed: ${why}`}
            </div>
          </div>
          <div className="kpi">
            <div className="label">Boxes reused</div>
            <div className="value">{d.boxes.reused}</div>
            <div className="note">of {d.boxes.inspected} inspected, reuse rate {pct(d.boxes.reused, d.boxes.inspected)}</div>
          </div>
          <div className="kpi">
            <div className="label">Transferred to partners</div>
            <div className="value">{kg(transferred)} <small>kg</small></div>
            <div className="note">Verified recycled {kg(confirmed)} kg ({pct(confirmed, transferred)})</div>
          </div>
        </section>

        <div className="row">
          <section className="card">
            <h2>Collected per day <small>Kilograms weighed at the machines</small></h2>
            <DailyChart daily={d.daily} />
            <details><summary>Table view</summary>
              <table>
                <thead><tr><th>Date</th>{MATERIALS.map((m) => <th key={m.key} className="num">{m.name} (kg)</th>)}</tr></thead>
                <tbody>{d.daily.dates.map((s, i) => <tr key={s}><td>{s}</td>{MATERIALS.map((m) => <td key={m.key} className="num">{kg(d.daily[m.key][i])}</td>)}</tr>)}</tbody>
              </table>
            </details>
          </section>
          <section className="card">
            <h2>Box inspection <small>Count the boxes taken out of a station and how many were good enough to reuse.</small></h2>
            <ApiForm action="POST /api/inspections" onSaved={load}>
              <label>Machine <select name="machine_id" required>{machineOptions}</select></label>
              <label>Boxes inspected <input name="boxes_inspected" type="number" min="0" step="1" required /></label>
              <label>Actually reused <input name="boxes_reused" type="number" min="0" step="1" required /></label>
              <button>Record inspection</button>
            </ApiForm>
          </section>
        </div>

        <section className="card">
          <h2>Partner transfers <small>Material only counts as recycled once the partner confirms the weight.</small></h2>
          <ApiForm action="POST /api/transfers" onSaved={load}>
            <label>Machine <select name="machine_id" required>{machineOptions}</select></label>
            <label>Material <select name="material" required>
              <option value="">Choose…</option>
              {MATERIALS.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
            </select></label>
            <label>Partner <select name="partner_id" required>
              <option value="">Choose…</option>
              {d.partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label>Weight (kg) <input name="weight_kg" type="number" step="0.001" min="0.001" required /></label>
            <label>Date <input name="transferred_at" type="date" defaultValue={today()} max={today()} required /></label>
            <button>Record transfer</button>
          </ApiForm>
          <details><summary>Partner not in the list? Add one</summary>
            <ApiForm action="POST /api/partners" onSaved={load}>
              <label>Partner name <input name="name" required maxLength={255} /></label>
              <label>Contact <input name="contact" maxLength={255} /></label>
              <label>Accepts / notes <input name="acceptance_notes" /></label>
              <button>Add partner</button>
            </ApiForm>
          </details>
          <table className="stack transfers">
            <thead><tr><th>Date</th><th>Machine</th><th>Partner</th><th>Material</th><th className="num">Weight</th><th>Status</th></tr></thead>
            <tbody>
              {d.transfers.map((t) => (
                <tr key={t.id}>
                  <td>{t.date}</td><td>{t.machine}</td><td>{t.partner}</td><td>{nameOf(t.material)}</td>
                  <td className="num">{kg(t.kg)} kg{t.confirmed_kg != null && <div className="muted">{kg(t.confirmed_kg)} kg confirmed</div>}</td>
                  <td>{t.status === "confirmed" ? <Status lvl="good">Confirmed by partner</Status> : <>
                    <Status lvl="warning">Awaiting confirmation</Status>
                    <ApiForm action={`PATCH /api/transfers/${t.id}/confirm`} onSaved={load} style={{ margin: "6px 0 0" }}>
                      <input name="confirmed_kg" type="number" step="0.001" min="0" required placeholder="kg on receipt" aria-label={`Confirmed kg for transfer ${t.id}`} />
                      <button>Confirm</button>
                    </ApiForm>
                  </>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
      </div>
    </>
  );
}
