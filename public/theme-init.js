(() => {
  try {
    if (localStorage.getItem("kernscan.motion") === "on") {
      document.documentElement.classList.add("kv-motion");
    }
    if (localStorage.getItem("kernscan.theme") === "light") {
      document.documentElement.dataset.theme = "light";
      const themeColor = document.querySelector('meta[name="theme-color"]');
      if (themeColor) themeColor.setAttribute("content", "#f6f5f1");
    }
  } catch {
    // Storage can be unavailable in locked-down browser contexts.
  }
})();
