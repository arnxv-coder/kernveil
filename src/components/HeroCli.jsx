import { useEffect, useRef, useState } from "react";

const COMMANDS = [
  { id: "node", name: "Node", prompt: "npx", cmd: "npx kernscan example.com" },
  { id: "python", name: "Python", prompt: "pip", cmd: "pip install kernscan && kernscan example.com" },
];

function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  // Fallback for older browsers / non-secure preview origins.
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    const ok = document.execCommand("copy");
    return ok ? Promise.resolve() : Promise.reject(new Error("Copy failed"));
  } catch (err) {
    return Promise.reject(err);
  } finally {
    area.remove();
  }
}

/**
 * Terminal install/scan commands shown in the hero. Both packages read the
 * same API; copy buttons give pressed feedback without leaving the page.
 */
export default function HeroCli() {
  const [copied, setCopied] = useState("");
  const [status, setStatus] = useState("");
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onCopy = async (item) => {
    window.clearTimeout(timer.current);
    try {
      await copyText(item.cmd);
      setCopied(item.id);
      setStatus(`${item.name} command copied`);
    } catch {
      setCopied("");
      setStatus("Could not copy automatically. Select the command and copy it.");
    }
    timer.current = window.setTimeout(() => {
      setCopied("");
      setStatus("");
    }, 2200);
  };

  return (
    <div className="hero-cli mono">
      <div className="hero-cli-head">
        <span className="hero-cli-label">Or from your terminal</span>
        <span className="hero-cli-badge">Node + Python</span>
      </div>
      <ul className="hero-cli-list">
        {COMMANDS.map((item) => {
          const isCopied = copied === item.id;
          return (
            <li className="hero-cli-row" key={item.id}>
              <span className="hero-cli-prompt" aria-hidden="true">
                {item.prompt}
              </span>
              <code className="hero-cli-code">{item.cmd}</code>
              <button
                type="button"
                className="hero-cli-copy"
                data-copied={isCopied ? "true" : "false"}
                aria-label={`Copy ${item.name} command: ${item.cmd}`}
                onClick={() => onCopy(item)}
              >
                {isCopied ? "Copied" : "Copy"}
              </button>
            </li>
          );
        })}
      </ul>
      <span className="sr-only" role="status" aria-live="polite">
        {status}
      </span>
    </div>
  );
}
