import { StrictMode, Suspense, lazy, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, useLocation, useNavigationType } from "react-router-dom";

import "../styles/fonts.css";
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/marketing.css";
import "lenis/dist/lenis.css";
import "../styles/scan.css";
import "../styles/dashboard.css";

import { captureRef } from "./lib/attribution.js";
import { initRum } from "./lib/rum.js";
import { initTheme } from "./lib/theme.js";
import { WorkspaceProvider } from "./context/WorkspaceContext.jsx";
import MotionNotice from "./components/MotionNotice.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import MarketingPage from "./pages/MarketingPage.jsx";
import ScanPage from "./pages/ScanPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import DemoLayout from "./pages/demo/DemoLayout.jsx";

// The demo workspace is a secondary destination: load its pages on demand so
// the marketing funnel and /scan stay in the initial bundle.
const DemoEntry = lazy(() => import("./pages/demo/DemoEntry.jsx"));
const DemoOverview = lazy(() => import("./pages/demo/DemoOverview.jsx"));
const DemoAssets = lazy(() => import("./pages/demo/DemoAssets.jsx"));
const DemoFindings = lazy(() => import("./pages/demo/DemoFindings.jsx"));
const DemoConnectors = lazy(() => import("./pages/demo/DemoConnectors.jsx"));
const DemoCloudChecks = lazy(() => import("./pages/demo/DemoCloudChecks.jsx"));
const DemoWebsiteChecks = lazy(() => import("./pages/demo/DemoWebsiteChecks.jsx"));
const DemoBackups = lazy(() => import("./pages/demo/DemoBackups.jsx"));
const DemoIdentity = lazy(() => import("./pages/demo/DemoIdentity.jsx"));
const DemoActivity = lazy(() => import("./pages/demo/DemoActivity.jsx"));
const DemoNotifications = lazy(() => import("./pages/demo/DemoNotifications.jsx"));
const DemoReports = lazy(() => import("./pages/demo/DemoReports.jsx"));
const DemoPlans = lazy(() => import("./pages/demo/DemoPlans.jsx"));
const DemoFindingDetail = lazy(() => import("./pages/demo/DemoFindingDetail.jsx"));
// Internal admin: never part of the public bundle for ordinary visitors.
const AdminPage = lazy(() => import("./pages/AdminPage.jsx"));

// Standalone marketing pages: small, but still split out of the first paint.
const PricingPage = lazy(() => import("./pages/PricingPage.jsx"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage.jsx"));
const TermsPage = lazy(() => import("./pages/TermsPage.jsx"));
const ContactPage = lazy(() => import("./pages/ContactPage.jsx"));
const AboutPage = lazy(() => import("./pages/AboutPage.jsx"));
const JourneyPage = lazy(() => import("./pages/JourneyPage.jsx"));
const GuidesPage = lazy(() => import("./pages/GuidesPage.jsx"));
const CheckoutPage = lazy(() => import("./pages/CheckoutPage.jsx"));
const CheckoutSuccessPage = lazy(() => import("./pages/CheckoutSuccessPage.jsx"));

// Accounts: password or email-code sign-in, registration and the dashboard.
const LoginPage = lazy(() => import("./pages/LoginPage.jsx"));
const RegisterPage = lazy(() => import("./pages/RegisterPage.jsx"));
const DashboardPage = lazy(() => import("./pages/DashboardPage.jsx"));

function BodyClass() {
  const location = useLocation();
  useLayoutEffect(() => {
    // Every demo route starts with /demo; everything else (marketing, scan,
    // 404) uses the marketing body styles.
    const demo = location.pathname.startsWith("/demo");
    document.body.className = demo ? "demo-body" : "marketing";
  }, [location.pathname]);
  return null;
}

// Scroll positions of history entries, keyed by React Router's location.key.
// Used to put the reader back where they were on back/forward navigation.
const scrollPositions = new Map();

function AppRoutes() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const prevPath = useRef(location.pathname);

  // We restore history scroll ourselves, so the browser must not race us.
  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
  }, []);

  // Remember where the reader is on every history entry while they scroll.
  useEffect(() => {
    const key = location.key;
    if (!key) return undefined;
    const save = () => scrollPositions.set(key, window.scrollY);
    save();
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [location.key]);

  useLayoutEffect(() => {
    const pathChanged = prevPath.current !== location.pathname;
    prevPath.current = location.pathname;

    // Hash links (/#how-it-works) scroll to the section once it exists - the
    // target may render a frame later on lazy pages - otherwise:
    //   - PUSH/REPLACE starts a new page at the top;
    //   - POP (browser back/forward) restores the saved scroll position.
    if (location.hash) {
      const id = location.hash.slice(1);
      let tries = 0;
      const tick = () => {
        const el = document.getElementById(id);
        if (el) el.scrollIntoView();
        else if (tries++ < 12) requestAnimationFrame(tick);
      };
      tick();
      return;
    }

    if (navigationType === "POP") {
      const saved = scrollPositions.get(location.key);
      if (saved === undefined) {
        if (pathChanged) window.scrollTo(0, 0);
        return;
      }
      // Lazy routes may still be resolving their chunk; try for a few frames
      // until the page is tall enough to accept the restored offset.
      let tries = 0;
      const restore = () => {
        window.scrollTo(0, saved);
        if (Math.abs(window.scrollY - saved) > 1 && tries++ < 24) requestAnimationFrame(restore);
      };
      restore();
      return;
    }

    if (pathChanged) window.scrollTo(0, 0);
  }, [location.key, location.pathname, location.hash, navigationType]);
  // Keyed by path: every navigation replays a short, quiet fade instead of
  // a hard cut. CSS-only, so it stays out of the bundle.
  return (
    <>
      {/* One scan-beam pass per navigation; decorative, skipped under reduced motion. */}
      <span key={`route-scan:${location.pathname}`} className="route-scan" aria-hidden="true" />
      <div key={location.pathname} className="route-fade">
        <Routes location={location}>
              <Route path="/" element={<MarketingPage />} />
              <Route path="/scan" element={<ScanPage />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/journey" element={<JourneyPage />} />
              <Route path="/guides" element={<GuidesPage />} />
              <Route path="/guides/:slug" element={<GuidesPage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/checkout/success" element={<CheckoutSuccessPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/demo-entry" element={<DemoEntry />} />
              <Route path="/demo" element={<DemoLayout page="overview"><DemoOverview /></DemoLayout>} />
              <Route path="/demo-assets" element={<DemoLayout page="assets"><DemoAssets /></DemoLayout>} />
              <Route path="/demo-findings" element={<DemoLayout page="findings"><DemoFindings /></DemoLayout>} />
              <Route path="/demo-connectors" element={<DemoLayout page="connectors"><DemoConnectors /></DemoLayout>} />
              <Route path="/demo-cloud" element={<DemoLayout page="cloud"><DemoCloudChecks /></DemoLayout>} />
              <Route path="/demo-website" element={<DemoLayout page="website"><DemoWebsiteChecks /></DemoLayout>} />
              <Route path="/demo-backups" element={<DemoLayout page="backup"><DemoBackups /></DemoLayout>} />
              <Route path="/demo-identity" element={<DemoLayout page="identity"><DemoIdentity /></DemoLayout>} />
              <Route path="/demo-activity" element={<DemoLayout page="activity"><DemoActivity /></DemoLayout>} />
              <Route path="/demo-notifications" element={<DemoLayout page="notifications"><DemoNotifications /></DemoLayout>} />
              <Route path="/demo-reports" element={<DemoLayout page="reports"><DemoReports /></DemoLayout>} />
              <Route path="/demo-plans" element={<DemoLayout page="plans"><DemoPlans /></DemoLayout>} />
              <Route path="/demo-finding" element={<DemoLayout page="finding-detail"><DemoFindingDetail /></DemoLayout>} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </div>
    </>
  );
}

function App() {
  return (
    <BrowserRouter>
      <BodyClass />
      <MotionNotice />
      <WorkspaceProvider>
        <ErrorBoundary>
          <Suspense fallback={null}>
            <AppRoutes />
          </Suspense>
        </ErrorBoundary>
      </WorkspaceProvider>
    </BrowserRouter>
  );
}

// Apply the saved colour theme before first paint.
initTheme();

// Remember ?ref= (e.g. the Instagram bio link /?ref=ig) for this session.
captureRef();

// Real-user vitals, best-effort and never blocking.
initRum();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);