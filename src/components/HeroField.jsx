import { useEffect, useRef } from "react";
import { reducedMotion } from "../lib/web.js";

/*
 * HeroField - a quiet WebGL canvas that sits behind the right half of the
 * hero. It draws a warped contour field with a slow radar sweep, tinted with
 * the golden-angle palette (emerald main, orchid accent at +137.5deg).
 *
 * It is decoration with a job: it gives the typographic hero depth without
 * adding a single element of UI. The canvas is transparent, pauses when it
 * scrolls out of view, renders one static frame under reduced motion, and
 * lets CSS fall back to printed rings if WebGL is unavailable.
 */

const VERT = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = `
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform float uLight;

#define TAU 6.28318530718

void main() {
  vec2 uv = gl_FragCoord.xy / max(uRes, vec2(1.0));
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Focal point sits to the right, behind the copy's shoulder.
  vec2 c = vec2(0.20, 0.01) + uPointer * vec2(0.05, 0.04);
  vec2 d = p - c;
  float r = length(d);
  float a = atan(d.y, d.x);
  float t = uTime;

  // Warped contour lines.
  float warp = 0.44 * sin(a * 3.0 + t * 0.20) + 0.20 * sin(a * 5.0 - t * 0.14 + 1.3);
  float field = r * 8.6 + warp * 1.55 + 0.22 * sin(r * 5.0 - t * 0.35);
  float line = 1.0 - smoothstep(0.0, 0.058, abs(fract(field) - 0.5));
  float hair = 1.0 - smoothstep(0.0, 0.026, abs(fract(field * 2.0 + 0.5) - 0.5));

  // Radar sweep: a thin leading edge with a decaying wedge behind it.
  float sweep = mod(t * 0.40, TAU);
  float trail = mod(sweep - a, TAU);
  float beam = exp(-trail * 2.0);
  float edge = exp(-trail * 24.0);

  float rings = line * (0.30 + 1.18 * beam) + hair * (0.06 + 0.42 * edge);
  rings *= smoothstep(0.02, 0.14, r);
  float glow = 0.10 * exp(-r * 3.0) + 0.16 * edge * smoothstep(0.04, 0.44, r)
             + 0.06 * beam * smoothstep(0.06, 0.40, r);

  // Golden-angle tints: emerald body, orchid where the sweep passes.
  vec3 emerald = mix(vec3(0.388, 0.824, 0.663), vec3(0.063, 0.588, 0.412), uLight);
  vec3 orchid  = mix(vec3(0.780, 0.494, 0.804), vec3(0.600, 0.271, 0.631), uLight);
  vec3 tint = mix(emerald, orchid, clamp(edge * 1.35 + beam * 0.78, 0.0, 1.0));

  float alpha = (rings + glow) * mix(1.0, 0.68, uLight);

  // Dissolve under the copy on the left and softly at the frame.
  float mask = smoothstep(0.0, 0.34, uv.x) * smoothstep(1.0, 0.78, uv.x)
             * smoothstep(1.0, 0.74, uv.y) * smoothstep(0.0, 0.24, uv.y);
  alpha *= mask;

  gl_FragColor = vec4(tint, clamp(alpha, 0.0, 0.95));
}
`;

function readTheme() {
  return document.documentElement.dataset.theme === "light" ? 1 : 0;
}

export default function HeroField() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const host = canvas.parentElement;
    const hero = canvas.closest(".hero") || host;
    const reduced = reducedMotion();

    const gl =
      canvas.getContext("webgl", {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        powerPreference: "low-power",
      }) || canvas.getContext("experimental-webgl");

    if (!gl) {
      host.classList.add("is-fallback");
      return undefined;
    }

    let program = null;
    let buffer = null;
    const cleanupGl = () => {
      try {
        if (buffer) gl.deleteBuffer(buffer);
        if (program) gl.deleteProgram(program);
        const lose = gl.getExtension("WEBGL_lose_context");
        lose?.loseContext();
      } catch {
        /* context already gone */
      }
    };

    const compile = (type, source) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    try {
      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        throw new Error("shader");
      }
      program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("link");
    } catch {
      host.classList.add("is-fallback");
      cleanupGl();
      return undefined;
    }

    gl.useProgram(program);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(program, "uRes");
    const uTime = gl.getUniformLocation(program, "uTime");
    const uPointer = gl.getUniformLocation(program, "uPointer");
    const uLight = gl.getUniformLocation(program, "uLight");

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    let time = reduced ? 4.2 : 0;
    let light = readTheme();
    let lightTarget = light;
    const pointer = { x: 0, y: 0 };
    const pointerTarget = { x: 0, y: 0 };
    let frame = 0;
    let last = 0;
    let running = false;
    let visible = true;
    let width = 0;
    let height = 0;

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const nw = Math.max(1, Math.round(w * dpr));
      const nh = Math.max(1, Math.round(h * dpr));
      if (nw !== width || nh !== height) {
        width = nw;
        height = nh;
        canvas.width = nw;
        canvas.height = nh;
      }
      gl.viewport(0, 0, width, height);
      return true;
    };

    const paint = () => {
      resize();
      if (!width || !height) return;
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniform2f(uRes, width, height);
      gl.uniform1f(uTime, time);
      gl.uniform2f(uPointer, pointer.x, pointer.y);
      gl.uniform1f(uLight, light);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const tick = (now) => {
      frame = 0;
      if (!running) return;
      if (!last) last = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      time += dt;
      pointer.x += (pointerTarget.x - pointer.x) * Math.min(1, dt * 3.5);
      pointer.y += (pointerTarget.y - pointer.y) * Math.min(1, dt * 3.5);
      light += (lightTarget - light) * Math.min(1, dt * 5);
      paint();
      frame = requestAnimationFrame(tick);
    };

    const start = () => {
      if (reduced || running || !visible || document.hidden) return;
      running = true;
      last = 0;
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const stop = () => {
      running = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    const onPointer = (e) => {
      const r = host.getBoundingClientRect();
      if (!r.width || !r.height) return;
      pointerTarget.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
      pointerTarget.y = -(((e.clientY - r.top) / r.height - 0.5) * 2);
    };
    const onLeave = () => {
      pointerTarget.x = 0;
      pointerTarget.y = 0;
    };
    const onTheme = () => {
      lightTarget = readTheme();
      if (reduced) {
        light = lightTarget;
        paint();
      }
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    const ro =
      "ResizeObserver" in window
        ? new ResizeObserver(() => {
            if (reduced) paint();
          })
        : null;
    ro?.observe(host);

    let io = null;
    if (!reduced && "IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
          if (visible) start();
          else stop();
        },
        { threshold: 0.01 }
      );
      io.observe(host);
    }

    hero.addEventListener("pointermove", onPointer, { passive: true });
    hero.addEventListener("pointerleave", onLeave);
    window.addEventListener("kernscan:theme", onTheme);
    document.addEventListener("visibilitychange", onVisibility);

    if (reduced) paint();
    else start();

    return () => {
      stop();
      ro?.disconnect();
      io?.disconnect();
      hero.removeEventListener("pointermove", onPointer);
      hero.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("kernscan:theme", onTheme);
      document.removeEventListener("visibilitychange", onVisibility);
      cleanupGl();
    };
  }, []);

  return (
    <div className="hero-field" data-hero-field aria-hidden="true">
      <canvas ref={canvasRef} className="hero-field-canvas" />
    </div>
  );
}
