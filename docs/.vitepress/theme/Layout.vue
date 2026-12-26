<script setup>
import { computed } from "vue";
import { useData } from "vitepress";
import DefaultTheme from "vitepress/theme";
import CopyPage from "./components/CopyPage.vue";
import AsideCard from "./components/AsideCard.vue";

const { frontmatter, page } = useData();

const isPlainDoc = computed(() => {
  const layout = frontmatter.value.layout;
  return layout !== "HomePage" && layout !== "home" && layout !== "page";
});

const isApiDetail = computed(() => {
  const rel = page.value.relativePath || "";
  return rel.startsWith("api/") && rel !== "api/index.md";
});
</script>

<template>
  <DefaultTheme.Layout>

    <template #doc-footer-before v-if="isPlainDoc">
      <CopyPage />
    </template>
    <template #aside-bottom v-if="isPlainDoc && !isApiDetail">
      <AsideCard />
    </template>
  </DefaultTheme.Layout>
</template>
