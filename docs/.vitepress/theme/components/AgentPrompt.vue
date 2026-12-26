<script setup>
import { ref, onBeforeUnmount } from "vue";

const prompt =
  "Read https://docs.kernscan.in/llms.txt and use it to help me work with kernscan. Prefer the Node or Python CLI for local scans, cite the exact doc page for any limit or endpoint you mention, and never claim a scan was run unless I ran it or you ran the CLI yourself.";

const copied = ref(false);
const status = ref("");
let timer = 0;

async function copyPrompt() {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(prompt);
    } else {
      const area = document.createElement("textarea");
      area.value = prompt;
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
    status.value = "Agent prompt copied";
  } catch {
    copied.value = false;
    status.value = "Could not copy automatically. Select the prompt from the AI triage page instead.";
  }
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    copied.value = false;
    status.value = "";
  }, 2200);
}

onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<template>
  <button type="button" class="ks-btn ks-btn-primary ks-agent-copy" :data-copied="copied" @click="copyPrompt">
    <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-5a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h2"/></svg>
    {{ copied ? "Prompt copied" : "Copy agent prompt" }}
    <span class="sr-only" role="status" aria-live="polite">{{ status }}</span>
  </button>
</template>
