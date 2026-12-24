/* ============================================================
   kernscan - internal admin
   Reads saved leads and scans from /api/admin. Protected by
   ADMIN_SECRET, which stays in memory for this page session.
   ============================================================ */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import "../../styles/admin.css";

try {
  // Remove credentials left behind by older builds that used sessionStorage.
  sessionStorage.removeItem("kv-admin-secret");
} catch {
  // Storage may be unavailable in locked-down browser contexts.
}

async function adminFetch(secret, path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { "x-admin-secret": secret, "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function when(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleString();
}

function Score({ score, grade }) {
  if (score === null || score === undefined) return <span className="admin-muted">-</span>;
  return (
    <span className="admin-score">
      {score} <span className="admin-grade">{grade}</span>
    </span>
  );
}

function ScanDetail({ scan, onClose }) {
  return (
    <div className="admin-detail">
      <div className="admin-detail-head">
        <div>
          <h2>{scan.host}</h2>
          <p className="admin-muted">
            {when(scan.created_at)} · <Score score={scan.score} grade={scan.grade} />
          </p>
        </div>
        <button className="admin-btn" type="button" onClick={onClose}>Close</button>
      </div>
      <ul className="admin-checks">
        {(scan.checks || []).map((c, i) => (
          <li key={i} className={`admin-check admin-check-${c.status}`}>
            <div className="admin-check-top">
              <span className={`admin-chip admin-chip-${c.status}`}>{c.status}</span>
              <strong>{c.title}</strong>
            </div>
            <p>{c.summary}</p>
            {c.fix && <p className="admin-fix">Fix: {c.fix}</p>}
            {c.evidence && c.evidence.length > 0 && (
              <details>
                <summary>Evidence</summary>
                <ul>
                  {c.evidence.map((e, j) => (
                    <li key={j}><b>{e.key}:</b> {e.value}</li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AdminPage() {
  const [secret, setSecret] = useState("");
  const [authed, setAuthed] = useState(false);
  const [tab, setTab] = useState("leads");
  const [leads, setLeads] = useState([]);
  const [scans, setScans] = useState([]);
  const [vitals, setVitals] = useState([]);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [rescanHost, setRescanHost] = useState("");
  const [rescanNote, setRescanNote] = useState("");
  // Latest-request-wins: a slow response from an old tab must not overwrite
  // the list the user is looking at now.
  const seq = useRef(0);
  // Sliding underline for the tab bar: measured from the active button so it
  // glides between tabs instead of blinking.
  const tabsRef = useRef(null);
  const [thumb, setThumb] = useState({ left: 0, width: 0 });

  useLayoutEffect(() => {
    const nav = tabsRef.current;
    if (!nav) return;
    const update = () => {
      const active = nav.querySelector('[aria-selected="true"]');
      if (active) setThumb({ left: active.offsetLeft, width: active.offsetWidth });
    };
    update();
    const ro = new ResizeObserver(update);
    nav.querySelectorAll("button").forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, [tab]);

  const load = useCallback(
    async (which = tab, givenSecret = secret, offset = 0) => {
      const run = ++seq.current;
      setLoading(true);
      setError("");
      try {
        const data = await adminFetch(givenSecret, `/api/admin?resource=${which}&limit=100&offset=${offset}`);
        if (run !== seq.current) return;
        if (which === "vitals") {
          setVitals(data.vitals || []);
        } else if (which === "leads") {
          setLeads((prev) => (offset ? [...prev, ...(data.leads || [])] : data.leads || []));
        } else {
          setScans((prev) => (offset ? [...prev, ...(data.scans || [])] : data.scans || []));
        }
        setAuthed(true);
      } catch (e) {
        if (run === seq.current) {
          setError(e.message);
          if (!offset) setAuthed(false);
        }
      } finally {
        if (run === seq.current) setLoading(false);
      }
    },
    [tab, secret]
  );

  useEffect(() => {
    if (authed) load(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const openScan = async (id) => {
    setError("");
    try {
      const data = await adminFetch(secret, `/api/admin?resource=scan&id=${encodeURIComponent(id)}`);
      setDetail(data.scan);
    } catch (e) {
      setError(e.message);
    }
  };

  const rescan = async (e) => {
    e.preventDefault();
    if (!rescanHost.trim()) return;
    setRescanNote("Scanning…");
    setError("");
    try {
      const data = await adminFetch(secret, "/api/admin", { method: "POST", body: JSON.stringify({ host: rescanHost }) });
      setRescanNote(`${data.host}: ${data.score}/100 (${data.grade}) - ${data.totals.fail} fail, ${data.totals.warn} warn${data.saved ? ", saved" : ""}`);
      load("scans");
    } catch (err) {
      setRescanNote("");
      setError(err.message);
    }
  };

  if (!authed) {
    return (
      <main className="admin-shell">
        <form
          className="admin-login"
          onSubmit={(e) => {
            e.preventDefault();
            load("leads");
          }}
        >
          <h1>kernscan admin</h1>
          <p className="admin-muted">Enter the ADMIN_SECRET to read saved leads and scans.</p>
          <input
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="Admin secret"
            autoFocus
          />
          <p className="admin-muted">The key stays in memory and clears on lock or refresh.</p>
          <button className="admin-btn admin-btn-primary" type="submit" disabled={loading || !secret}>
            {loading ? "Checking…" : "Unlock"}
          </button>
          {error && <p className="admin-error">{error}</p>}
        </form>
      </main>
    );
  }

  return (
    <main className="admin-shell admin-wide">
      <header className="admin-head">
        <h1>kernscan admin</h1>
        <div className="admin-actions">
          <button className="admin-btn" type="button" onClick={() => load(tab)} disabled={loading}>Refresh</button>
          <button
            className="admin-btn"
            type="button"
            onClick={() => {
              setSecret("");
              setAuthed(false);
            }}
          >
            Lock
          </button>
        </div>
      </header>

      {error && <p className="admin-error">{error}</p>}

      <form className="admin-rescan" onSubmit={rescan}>
        <input value={rescanHost} onChange={(e) => setRescanHost(e.target.value)} placeholder="example.com" />
        <button className="admin-btn admin-btn-primary" type="submit" disabled={loading}>Re-scan</button>
        {rescanNote && <span className="admin-muted">{rescanNote}</span>}
      </form>

      <nav className="admin-tabs" ref={tabsRef} role="tablist" aria-label="Admin data">
        <span
          className="admin-tab-thumb"
          aria-hidden="true"
          style={{ transform: `translateX(${thumb.left}px)`, width: thumb.width }}
        />
        <button className={tab === "leads" ? "active" : ""} aria-selected={tab === "leads"} role="tab" type="button" onClick={() => setTab("leads")}>Leads ({leads.length})</button>
        <button className={tab === "scans" ? "active" : ""} aria-selected={tab === "scans"} role="tab" type="button" onClick={() => setTab("scans")}>Scans ({scans.length})</button>
        <button className={tab === "vitals" ? "active" : ""} aria-selected={tab === "vitals"} role="tab" type="button" onClick={() => setTab("vitals")}>Vitals</button>
      </nav>

      {tab === "vitals" ? (
        <table className="admin-table">
          <thead>
            <tr><th>Metric</th><th>Samples</th><th>Average</th><th>p75</th><th>Max</th></tr>
          </thead>
          <tbody>
            {loading && !vitals.length
              ? Array.from({ length: 4 }).map((_, i) => (
                  <tr key={`s${i}`} className="admin-skeleton-row">
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j}><span className="admin-skeleton-block" /></td>
                    ))}
                  </tr>
                ))
              : vitals.map((v) => (
                  <tr key={v.name}>
                    <td>{v.name}</td>
                    <td>{v.samples}</td>
                    <td>{v.avg}</td>
                    <td>{v.p75}</td>
                    <td>{v.max}</td>
                  </tr>
                ))}
            {!loading && !vitals.length && <tr><td colSpan={5} className="admin-muted">No vitals samples yet.</td></tr>}
          </tbody>
        </table>
      ) : tab === "leads" ? (
        <table className="admin-table">
          <thead>
            <tr><th>Email</th><th>Host</th><th>Score</th><th>Source</th><th>When</th></tr>
          </thead>
          <tbody>
            {loading && !leads.length
              ? Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`s${i}`} className="admin-skeleton-row">
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j}><span className="admin-skeleton-block" /></td>
                    ))}
                  </tr>
                ))
              : leads.map((l) => (
                  <tr key={l.id}>
                    <td>{l.email}</td>
                    <td>{l.host}</td>
                    <td><Score score={l.score} grade={l.grade} /></td>
                    <td>{l.ref || <span className="admin-muted">direct</span>}</td>
                    <td>{when(l.created_at)}</td>
                  </tr>
                ))}
            {!loading && !leads.length && <tr><td colSpan={5} className="admin-muted">No leads yet.</td></tr>}
          </tbody>
        </table>
      ) : (
        <table className="admin-table">
          <thead>
            <tr><th>Host</th><th>Score</th><th>Findings</th><th>When</th><th /></tr>
          </thead>
          <tbody>
            {loading && !scans.length
              ? Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`s${i}`} className="admin-skeleton-row">
                    {Array.from({ length: 5 }).map((__, j) => (
                      <td key={j}><span className="admin-skeleton-block" /></td>
                    ))}
                  </tr>
                ))
              : scans.map((s) => (
                  <tr key={s.id}>
                    <td>{s.host}</td>
                    <td><Score score={s.score} grade={s.grade} /></td>
                    <td className="admin-muted">
                      {Object.entries(s.totals || {}).map(([k, v]) => `${v} ${k}`).join(" · ")}
                    </td>
                    <td>{when(s.created_at)}</td>
                    <td><button className="admin-btn admin-btn-sm" type="button" onClick={() => openScan(s.id)}>View</button></td>
                  </tr>
                ))}
            {!loading && !scans.length && <tr><td colSpan={5} className="admin-muted">No scans saved yet.</td></tr>}
          </tbody>
        </table>
      )}

      {detail && <ScanDetail scan={detail} onClose={() => setDetail(null)} />}

      {(tab === "leads" ? leads.length : tab === "scans" ? scans.length : 0) >= 100 && (
        <button
          className="admin-btn admin-loadmore"
          type="button"
          disabled={loading}
          onClick={() => load(tab, secret, tab === "leads" ? leads.length : scans.length)}
        >
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </main>
  );
}
