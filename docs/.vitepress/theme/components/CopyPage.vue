<script setup>
import { ref, computed, onBeforeUnmount } from "vue";
import { useData } from "vitepress";

const { page } = useData();
const copied = ref(false);
const mdHref = computed(() => {
  const p = page.value.path || "/";
  return p.endsWith("/") ? `${p}index.md` : `${p}.md`;
});
const error = ref("");
let timer = 0;

async function copyPage() {
  error.value = "";
  try {
    const p = page.value.path || "/";
    const mdPath = p.endsWith("/") ? `${p}index.md` : `${p}.md`;
    const res = await fetch(mdPath);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (!ok) throw new Error("Copy failed");
    }
    copied.value = true;
  } catch {
    copied.value = false;
    error.value = "Markdown copy failed. Open View as Markdown instead.";
  }
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    copied.value = false;
  }, 2200);
}

onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<template>
  <div class="ks-page-feedback">
    <span class="ks-feedback-prompt">Working from this page?</span>
    <button type="button" class="ks-page-action" :data-copied="copied" @click="copyPage">
      <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-5a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h2"/></svg>
      {{ copied ? "Page copied" : "Copy page as Markdown" }}
    </button>
    <a class="ks-page-action" :href="mdHref" target="_blank" rel="noopener">
      View as Markdown
    </a>
    <span v-if="error" class="ks-feedback-error" role="status">{{ error }}</span>
    <span class="sr-only" role="status" aria-live="polite">{{ copied ? "Page copied as Markdown" : "" }}</span>
  </div>
</template>
