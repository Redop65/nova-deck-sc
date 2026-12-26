// A single offscreen WebGL surface per document, shared across visible MFD cards.
// Each card retains its last frame in a 2D canvas. No perpetual render loop.
const surfaces = new WeakMap();

// Controls are local to each instrument. Designer previews never persist choices.
export function holoControls(root, ui, name, label, remember) {
  const modes = { balanced: "3D · Balance", ultra: "3D · Ultra", eco: "2D · Eco", classic: "Clásico" };
  const preference = "nova-mfd-" + name + "-view";
  const toolbar = ui.node("div", "fd-toolbar");
  const quality = ui.node("select", "fd-quality");
  quality.setAttribute("aria-label", "Vista gráfica de " + label);
  for (const [key, text] of Object.entries(modes)) {
    const item = ui.node("option", "", text); item.value = key; quality.append(item);
  }
  try {
    const saved = remember && root.ownerDocument.defaultView.localStorage.getItem(preference);
    if (Object.hasOwn(modes, saved)) quality.value = saved;
  } catch { /* Storage may be blocked in a private tab. */ }
  const view = ui.node("button", "fd-view");
  view.type = "button";
  view.title = "Alternar cámara del esquema · no indica actitud real";
  const mode = ui.node("span", "fd-mode");
  toolbar.append(mode, view, quality);
  function save() {
    try { if (remember) root.ownerDocument.defaultView.localStorage.setItem(preference, quality.value); }
    catch { /* In memory only. */ }
  }
  return { toolbar, quality, view, mode, save };
}

function compile(gl, type, source, program) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  gl.attachShader(program, shader);
  gl.deleteShader(shader);
}

function surface(doc) {
  const canvas = doc.createElement("canvas");
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram();
  compile(gl, gl.VERTEX_SHADER, `
    attribute vec4 vertex;
    uniform vec4 camera;
    uniform vec2 model;
    varying lowp float tone;
    void main() {
      vec3 p = vertex.xyz * model.x;
      p.z += model.y;
      float x = p.x * camera.x + p.z * camera.y;
      float z = p.z * camera.x - p.x * camera.y;
      float depth = p.y * camera.w + z * camera.z;
      gl_Position = vec4(x, p.y * camera.z - z * camera.w, -depth * .5, 1.07 - .16 * depth);
      tone = vertex.w;
    }`, program);
  compile(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying lowp float tone;
    void main() {
      gl_FragColor = vec4(.024 + .38*tone, .065 + .83*tone, .094 + .91*tone, 1.);
    }`, program);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const vertex = gl.getAttribLocation(program, "vertex");
  const camera = gl.getUniformLocation(program, "camera");
  const model = gl.getUniformLocation(program, "model");
  gl.enableVertexAttribArray(vertex);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.polygonOffset(1, 1);
  const buffers = new WeakMap();
  function upload(faces) {
    const fill = [], lines = [];
    for (const { points, shade } of faces) {
      for (let i = 2; i < points.length; i++)
        fill.push(...points[0], shade, ...points[i-1], shade, ...points[i], shade);
      points.forEach((point, i) => lines.push(...point, .91, ...points[(i+1) % points.length], .91));
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(fill.concat(lines)), gl.STATIC_DRAW);
    const geometry = { buffer, count: fill.length / 4, edges: lines.length / 4 };
    buffers.set(faces, geometry);
    return geometry;
  }
  const clients = new Set();
  canvas.addEventListener("webglcontextlost", () => {
    surfaces.set(doc, null);
    for (const redraw of clients) redraw();
    clients.clear();
  });
  return {
    clients,
    draw(ctx, faces, yaw, elevation, scale, z) {
      if (gl.isContextLost()) return false;
      const size = ctx.canvas.width;
      if (canvas.width !== size) canvas.width = canvas.height = size;
      const mesh = buffers.get(faces) || upload(faces);
      gl.viewport(0, 0, size, size);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(camera, Math.cos(yaw), Math.sin(yaw), Math.cos(elevation), Math.sin(elevation));
      gl.uniform2f(model, scale, z);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
      gl.vertexAttribPointer(vertex, 4, gl.FLOAT, false, 0, 0);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.drawArrays(gl.LINES, mesh.count, mesh.edges);
      ctx.drawImage(canvas, 0, 0);
      return true;
    },
  };
}

// Orthographic plan view, also used if WebGL is blocked or lost in flight.
function schematic(ctx, faces, scale, offset, bearing) {
  const half = ctx.canvas.width / 2;
  ctx.save();
  ctx.translate(half, half); ctx.scale(half * .92, half * .92);
  if (bearing) ctx.rotate(-bearing);
  ctx.lineWidth = 1.2 / half;
  ctx.strokeStyle = "#77d9e7";
  for (const { points, shade } of faces) {
    ctx.beginPath();
    for (const [x, , z] of points) ctx.lineTo(x * scale, z * scale + offset);
    ctx.closePath();
    ctx.fillStyle = `rgb(10,${20 + shade*105},${32 + shade*115})`;
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// Project an optional instrument layer using the same camera as the vertex shader.
// Coordinates are normalized around canvas centre; positive Y points down.
function projection(yaw, elevation, flat) {
  const c = Math.cos(yaw), s = Math.sin(yaw), u = Math.cos(elevation), v = Math.sin(elevation);
  return {
    eye: [-s*u, v, c*u], perspective: flat ? 0 : .16/1.07,
    project(x, y, z) {
      const back = z*c - x*s;
      if (flat) return [.92*(x*c + z*s), .92*back];
      const scale = 1 / (1.07 - .16 * (y*v + back*u));
      return [(x*c + z*s)*scale, (back*v - y*u)*scale];
    },
  };
}

export function createHologram(canvas, faces, onMode, overlay, scene) {
  const doc = canvas.ownerDocument, win = doc.defaultView;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { configure() { onMode("OFF"); }, invalidate() {}, dispose() {} };
  let visible = !win.IntersectionObserver, disposed = false, frame = 0;
  let quality = "balanced", dorsal = false, angle = 1, start = 1, since = 0;
  let gpu, last = -Infinity;
  const reduced = () => win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  function paint(time) {
    frame = 0;
    if (!visible || doc.hidden || disposed || !canvas.clientWidth) return;
    const target = dorsal ? 0 : 1;
    const progress = reduced() || quality === "eco" ? 1 : Math.min(1, Math.max(0, time - since) / 220);
    angle = target + (start - target) * (1 - progress) ** 3;
    if (angle !== target) request();
    if (angle !== target && time - last < (quality === "ultra" ? 15 : 32)) return;
    last = time;
    const factor = quality === "ultra" ? 3 : quality === "eco" ? 1.5 : 2;
    const size = Math.min(768, Math.round(canvas.clientWidth * Math.min(factor, Math.max(1.5, win.devicePixelRatio || 1))));
    if (canvas.width !== size) canvas.width = canvas.height = size;
    ctx.clearRect(0, 0, size, size);
    // Move a shared static model without rebuilding its GPU buffers.
    const { scale = 1, offset = 0, bearing = 0, turn = -.59, tilt = .68 } = scene?.() || {};
    const yaw = bearing + turn * angle, elevation = Math.PI/2 - tilt * angle;
    let rendered = false;
    try {
      if (quality !== "eco") {
        if (!surfaces.has(doc)) surfaces.set(doc, surface(doc));
        gpu = surfaces.get(doc);
        gpu?.clients.add(request);
        rendered = !!gpu?.draw(ctx, faces, yaw, elevation, scale, offset);
      }
    } catch { surfaces.set(doc, null); }
    if (!rendered) schematic(ctx, faces, scale, offset, bearing);
    overlay?.(ctx, rendered ? projection(yaw, elevation, false) : projection(bearing, Math.PI/2, true));
    onMode(rendered ? "3D" : "2D");
  }
  function request() {
    if (!disposed && !frame && visible && !doc.hidden) frame = win.requestAnimationFrame(paint);
  }
  const resize = win.ResizeObserver && new win.ResizeObserver(request);
  resize?.observe(canvas);
  if (!resize) win.addEventListener("resize", request);
  const viewport = win.IntersectionObserver && new win.IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting;
    request();
  });
  viewport?.observe(canvas);
  doc.addEventListener("visibilitychange", request);
  return {
    invalidate: request,
    configure(mode, top) {
      quality = mode;
      if (top !== dorsal) { start = angle; since = win.performance.now(); dorsal = top; }
      request();
    },
    dispose() {
      disposed = true;
      win.cancelAnimationFrame(frame);
      gpu?.clients.delete(request);
      resize?.disconnect(); viewport?.disconnect();
      doc.removeEventListener("visibilitychange", request);
      win.removeEventListener("resize", request);
    },
  };
}
