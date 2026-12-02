import { useEffect, useRef } from "react";
import { THEME_CHANGE_EVENT } from "../theme";

/*
 * Animated topographic line field, ported from NoctuList (webform/topo.js, desktop settings of
 * TopographicShader.kt). Contour lines of drifting 3D simplex noise, coloured by the theme tokens
 * --topo-0 … --topo-3.
 */

const VERTEX_SHADER = `
  attribute vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// fwidth() gives the width of one pixel in noise units, so line edges blend over a single pixel.
// GPUs without the extension fall back to a fixed softness.
function fragmentShader(hasDerivatives: boolean): string {
  return `${hasDerivatives ? "#extension GL_OES_standard_derivatives : enable\n#define HAS_DERIVATIVES 1" : ""}
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform float iTime;
    uniform float uZoom;
    uniform float uBands;
    uniform float uEdgeThreshold;
    uniform float uTimeScale;
    uniform vec4 uColor0;
    uniform vec4 uColor1;
    uniform vec4 uColor2;
    uniform vec4 uColor3;

    vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
    vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
    vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
    vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

    float snoise3(vec3 v) {
      const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
      const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
      vec3 i = floor(v + dot(v, vec3(C.y)));
      vec3 x0 = v - i + dot(i, vec3(C.x));
      vec3 g = step(x0.yzx, x0.xyz);
      vec3 l = 1.0 - g;
      vec3 i1 = min(g.xyz, l.zxy);
      vec3 i2 = max(g.xyz, l.zxy);
      vec3 x1 = x0 - i1 + C.x;
      vec3 x2 = x0 - i2 + C.y;
      vec3 x3 = x0 - D.y;
      i = mod289(i);
      vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
        + i.y + vec4(0.0, i1.y, i2.y, 1.0))
        + i.x + vec4(0.0, i1.x, i2.x, 1.0));
      float n_ = 0.142857142857;
      vec3 ns = n_ * D.wyz - D.xzx;
      vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
      vec4 x_ = floor(j * ns.z);
      vec4 y_ = floor(j - 7.0 * x_);
      vec4 x = x_ * ns.x + ns.yyyy;
      vec4 y = y_ * ns.x + ns.yyyy;
      vec4 h = 1.0 - abs(x) - abs(y);
      vec4 b0 = vec4(x.xy, y.xy);
      vec4 b1 = vec4(x.zw, y.zw);
      vec4 s0 = floor(b0) * 2.0 + 1.0;
      vec4 s1 = floor(b1) * 2.0 + 1.0;
      vec4 sh = -step(h, vec4(0.0));
      vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
      vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
      vec3 p0 = vec3(a0.xy, h.x);
      vec3 p1 = vec3(a0.zw, h.y);
      vec3 p2 = vec3(a1.xy, h.z);
      vec3 p3 = vec3(a1.zw, h.w);
      vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
      p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
      vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
      m = m * m;
      return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
    }

    void main() {
      vec3 samplePos = vec3(gl_FragCoord.xy * uZoom, iTime * uTimeScale);
      float normalized = (snoise3(samplePos) + 1.0) * 0.5;
      float scaled = uBands * normalized;
      // Each contour line covers [k - threshold, k] in "scaled" units: measure the distance to
      // the nearest line centre and fade its edges over about one pixel.
      float halfWidth = uEdgeThreshold * 0.5;
      float k = floor(scaled + halfWidth + 0.5);
      float dist = abs(scaled - (k - halfWidth));
      #ifdef HAS_DERIVATIVES
      float aa = max(fwidth(scaled) * 0.85, 0.0015);
      #else
      float aa = 0.02;
      #endif
      float coverage = 1.0 - smoothstep(halfWidth - aa, halfWidth + aa, dist);
      if (coverage <= 0.0) {
        gl_FragColor = vec4(0.0);
        return;
      }
      float band = floor(mod(k, 4.0));
      vec4 color;
      if (band < 0.5) color = uColor0;
      else if (band < 1.5) color = uColor1;
      else if (band < 2.5) color = uColor2;
      else color = uColor3;
      // Colours are premultiplied, so scaling the whole vector fades the line cleanly.
      gl_FragColor = color * coverage;
    }
  `;
}

type Rgba = [number, number, number, number];

/** Used when a --topo-N token is missing or unreadable. */
const FALLBACK_COLORS: Rgba[] = [
  [1.0, 0.71, 0.62, 0.42],
  [0.66, 0.82, 0.95, 0.36],
  [0.88, 0.69, 0.65, 0.3],
  [0.12, 0.4, 0.56, 0.55]
];

/** Noise units per CSS pixel: the desktop zoom of NoctuList's topographic background. */
const ZOOM_PER_CSS_PIXEL = 0.0026;
const BANDS = 10;
const EDGE_THRESHOLD = 0.16;
const TIME_SCALE = 0.008;
/** The field drifts a few pixels per second: 12 fps is indistinguishable from 60 at a fifth of the GPU work. */
const FRAME_BUDGET_MS = 1000 / 12;
/** Upper bound of the drawing buffer scale; a soft field does not need full retina resolution. */
const MAX_RENDER_SCALE = 1.5;

function parseColor(raw: string, fallback: Rgba): Rgba {
  const value = raw.trim();
  const rgb = value.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i
  );
  if (rgb) {
    return [
      Number(rgb[1]) / 255,
      Number(rgb[2]) / 255,
      Number(rgb[3]) / 255,
      rgb[4] === undefined ? 1 : Number(rgb[4])
    ];
  }
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  return fallback;
}

/**
 * Starts the animation on `canvas`, sized to its parent element.
 * Returns a function that stops it and releases the GL objects. If WebGL is unavailable the
 * canvas is hidden and the CSS glow behind it remains.
 */
function startTopo(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false });
  if (!gl) {
    canvas.style.display = "none";
    return () => {};
  }

  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const startedAt = performance.now();
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let timeLocation: WebGLUniformLocation | null = null;
  let zoomLocation: WebGLUniformLocation | null = null;
  let renderScale = 1;
  let rafId = 0;
  let lastDraw = 0;

  function compile(type: number, source: string): WebGLShader | null {
    const shader = gl!.createShader(type);
    if (!shader) return null;
    gl!.shaderSource(shader, source);
    gl!.compileShader(shader);
    if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) {
      console.warn("topo shader compile failed", gl!.getShaderInfoLog(shader));
      gl!.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function applyThemeColors() {
    if (!program) return;
    const style = getComputedStyle(document.documentElement);
    for (let i = 0; i < 4; i++) {
      const [r, g, b, a] = parseColor(style.getPropertyValue(`--topo-${i}`), FALLBACK_COLORS[i]);
      // The canvas composites with premultiplied alpha: straight colours would wash out to white
      // on a light page.
      gl!.uniform4f(gl!.getUniformLocation(program, `uColor${i}`), r * a, g * a, b * a, a);
    }
  }

  function resize() {
    const host = canvas.parentElement;
    const cssWidth = host?.clientWidth || window.innerWidth;
    const cssHeight = host?.clientHeight || window.innerHeight;
    renderScale = Math.min(window.devicePixelRatio || 1, MAX_RENDER_SCALE);
    const width = Math.max(1, Math.round(cssWidth * renderScale));
    const height = Math.max(1, Math.round(cssHeight * renderScale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl!.viewport(0, 0, width, height);
    // Noise is sampled per buffer pixel: dividing by the scale keeps the lines the same size on
    // screen whatever the pixel density.
    if (zoomLocation) gl!.uniform1f(zoomLocation, ZOOM_PER_CSS_PIXEL / renderScale);
  }

  /** Builds the program and uniforms. Returns false when the GPU cannot run the shader. */
  function setup(): boolean {
    const hasDerivatives = Boolean(gl!.getExtension("OES_standard_derivatives"));
    const vertex = compile(gl!.VERTEX_SHADER, VERTEX_SHADER);
    const fragment = compile(gl!.FRAGMENT_SHADER, fragmentShader(hasDerivatives));
    const next = gl!.createProgram();
    if (!vertex || !fragment || !next) return false;
    gl!.attachShader(next, vertex);
    gl!.attachShader(next, fragment);
    gl!.linkProgram(next);
    gl!.deleteShader(vertex);
    gl!.deleteShader(fragment);
    if (!gl!.getProgramParameter(next, gl!.LINK_STATUS)) {
      console.warn("topo program link failed", gl!.getProgramInfoLog(next));
      gl!.deleteProgram(next);
      return false;
    }
    program = next;
    gl!.useProgram(program);

    buffer = gl!.createBuffer();
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer);
    // One oversized triangle covers the viewport.
    gl!.bufferData(gl!.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl!.STATIC_DRAW);
    const position = gl!.getAttribLocation(program, "aPos");
    gl!.enableVertexAttribArray(position);
    gl!.vertexAttribPointer(position, 2, gl!.FLOAT, false, 0, 0);

    gl!.uniform1f(gl!.getUniformLocation(program, "uBands"), BANDS);
    gl!.uniform1f(gl!.getUniformLocation(program, "uEdgeThreshold"), EDGE_THRESHOLD);
    gl!.uniform1f(gl!.getUniformLocation(program, "uTimeScale"), TIME_SCALE);
    timeLocation = gl!.getUniformLocation(program, "iTime");
    zoomLocation = gl!.getUniformLocation(program, "uZoom");
    applyThemeColors();
    resize();
    return true;
  }

  function draw(elapsedMs: number) {
    if (!program) return;
    gl!.uniform1f(timeLocation, elapsedMs / 1000);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  function frame(now: number) {
    rafId = requestAnimationFrame(frame);
    if (now - lastDraw < FRAME_BUDGET_MS) return;
    lastDraw = now;
    draw(now - startedAt);
  }

  function play() {
    if (rafId || reduceMotion || document.hidden || !program) return;
    lastDraw = 0;
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  /** One immediate frame: used when the animation is paused or motion is reduced. */
  function drawStill() {
    draw(reduceMotion ? 0 : performance.now() - startedAt);
  }

  function onVisibilityChange() {
    // Never keep painting for a window nobody is looking at.
    if (document.hidden) stop();
    else play();
  }

  function onThemeChange() {
    applyThemeColors();
    if (!rafId) drawStill();
  }

  function onResize() {
    resize();
    if (!rafId) drawStill();
  }

  function onContextLost(event: Event) {
    event.preventDefault();
    stop();
    program = null;
  }

  function onContextRestored() {
    if (setup()) {
      drawStill();
      play();
    }
  }

  if (!setup()) {
    // Keep the themed CSS glow instead of a blank or garbage canvas.
    canvas.style.display = "none";
    return () => {};
  }

  const resizeObserver = new ResizeObserver(onResize);
  if (canvas.parentElement) resizeObserver.observe(canvas.parentElement);
  window.addEventListener("resize", onResize);
  window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
  document.addEventListener("visibilitychange", onVisibilityChange);
  canvas.addEventListener("webglcontextlost", onContextLost, false);
  canvas.addEventListener("webglcontextrestored", onContextRestored, false);

  drawStill();
  play();

  return () => {
    stop();
    resizeObserver.disconnect();
    window.removeEventListener("resize", onResize);
    window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    canvas.removeEventListener("webglcontextlost", onContextLost, false);
    canvas.removeEventListener("webglcontextrestored", onContextRestored, false);
    if (program) gl.deleteProgram(program);
    if (buffer) gl.deleteBuffer(buffer);
    program = null;
    buffer = null;
  };
}

/**
 * Decorative animated background. It fills its nearest positioned ancestor and sits behind the
 * content; with `enabled` false nothing is rendered and the static CSS glow shows alone.
 */
export function TopoBackground({ enabled }: { enabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!enabled || !canvas) return;
    return startTopo(canvas);
  }, [enabled]);

  if (!enabled) return null;
  return <canvas ref={canvasRef} className="topo-canvas" aria-hidden="true" />;
}
