import DefaultTheme from "vitepress/theme";
import Layout from "./Layout.vue";
import HomePage from "./components/HomePage.vue";
import VPSwitch from "./components/VPSwitch.vue";
import "./custom.css";

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component("HomePage", HomePage);
    app.component("VPSwitch", VPSwitch);
  },
};
