/* ============================================================
   kernscan — brand mark + shared SVG atoms
   ============================================================ */

/* kernscan mark: emerald tile, scan-slit K and finding dot. At <=22px
   (the `small` prop) the slit is dropped and the dot thickened so the
   glyph still reads at 16px (favicon uses the same small cut). */
export function BrandMark({ className = "", small = false }) {
  return (
    <span className={`brand-mark${small ? " sm" : ""}${className ? ` ${className}` : ""}`} aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none">
        <rect x="1.5" y="1.5" width="29" height="29" rx="8.6" fill="#16C784" />
        <g fill="#0B1512" transform="translate(.2 .38)">
          <path d="M5.95 7.9h4v16.2h-4z" />
          <path d="M7.63 13.57 16.83 6.97 19.17 10.23 9.97 16.83Z" />
          <path d="M10.51 15.34 18.91 20.94 16.69 24.26 8.29 18.66Z" />
        </g>
        {small ? (
          <circle cx="23.8" cy="16.38" r="2.15" fill="#0B1512" />
        ) : (
          <>
            <rect x="4.3" y="15.53" width="18.4" height="1.7" rx=".85" fill="#16C784" />
            <circle cx="23.8" cy="16.38" r="2" fill="#0B1512" />
          </>
        )}
      </svg>
    </span>
  );
}

export function ArrowIcon({ className = "" }) {
  return (
    <svg className={`ic ic-arrow${className ? ` ${className}` : ""}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LinkArrowIcon({ className = "" }) {
  return (
    <svg className={`ic${className ? ` ${className}` : ""}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
