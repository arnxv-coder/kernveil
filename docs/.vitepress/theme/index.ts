import DefaultTheme from "vitepress/theme";
import "./custom.css";

// VitePress renders the doc layout inside a <main> landmark, but the home
// layout (hero + features + quick start) has no main landmark. Mark its
// content wrapper as the main region and drop the role on other layouts.
function markMainLandmark() {
  const content = document.getElementById("VPContent");
  if (!content) return;
  if (content.classList.contains("is-home")) {
    content.setAttribute("role", "main");
  } else {
    content.removeAttribute("role");
  }
}

export default {
  extends: DefaultTheme,
  enhanceApp({ router }) {
    if (typeof window === "undefined" || !router) return;
    const previous = router.onAfterRouteChange;
    router.onAfterRouteChange = async (href) => {
      if (previous) await previous(href);
      requestAnimationFrame(markMainLandmark);
    };
    markMainLandmark();
  },
};
