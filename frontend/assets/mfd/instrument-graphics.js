// Construct once per card. Only SVG attributes and text change on each sample.
function svg(parent, tag, attrs = {}, text = "") {
  const node = parent.ownerDocument.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.textContent = text;
  parent.append(node);
  return node;
}

function dial(parent, label) {
  const face = svg(parent, "svg", { viewBox: "-150 -80 300 160", class: "instrument-dial", role: "img", "aria-label": label });
  for (const r of [50, 74]) svg(face, "circle", { r, class: "scale" });
  return face;
}

// Fit the reading within its own SVG slot, without measuring layout per frame.
function readout(face, number, x, unit, min, max) {
  const value = svg(face, "text", { x, y: 5, class: x ? "heading" : "reading" });
  const caption = svg(face, "text", { x, y: x ? 21 : 19 });
  return raw => {
    const valid = Number.isFinite(raw) && raw >= min && raw <= max;
    const kilo = valid && Math.abs(raw) >= 10000;
    const text = valid ? number(kilo ? raw / 1000 : raw) : "—";
    value.textContent = text;
    caption.textContent = valid ? (kilo ? "k" : "") + unit : "";
    if (x) value.style.fontSize = Math.min(12, 80 / text.length) + "px";
    else value.setAttribute("font-size", Math.min(24, 115 / text.length));
  };
}

export function compass(parent, number) {
  const face = dial(parent, "Velocidad y rumbo");
  const rose = svg(face, "g");
  for (let i = 0; i < 72; i++) {
    svg(rose, "path", { d: i % 6 ? "M0 -71v4" : "M0 -72v9", transform: `rotate(${i * 5})`,
      class: i % 6 ? "scale" : "tick" });
  }
  const points = ["N", "E", "S", "O"].map(point => svg(rose, "text", { y: 3 }, point));
  svg(face, "path", { d: "M-5 -79H5L0 -70Z" });
  svg(face, "text", { y: -24 }, "VELOCIDAD");
  const speed = readout(face, number, 0, "m/s", 0, 1e9);
  const heading = svg(face, "text", { y: 36, class: "heading" });
  svg(face, "text", { x: -112, y: -16 }, "RADAR");
  svg(face, "text", { x: 112, y: -16 }, "VERTICAL");
  const radar = readout(face, number, -112, "m", 0, 10_000_000);
  const vertical = readout(face, number, 112, "m/s", -1e9, 1e9);
  return data => {
    const angle = Number.isFinite(data.heading) && data.heading >= 0 && data.heading <= 360 ? data.heading : null;
    rose.setAttribute("transform", `rotate(${-(angle ?? 0)})`);
    points.forEach((p, i) => {
      p.setAttribute("visibility", angle === null ? "hidden" : "visible");
      p.setAttribute("transform", `rotate(${i * 90}) translate(0 -57) rotate(${(angle ?? 0) - i * 90})`);
    });
    speed(data.speed);
    heading.textContent = number(angle, "°");
    radar(data.radar);
    vertical(data.vs);
  };
}

export function shields(parent, number) {
  const face = dial(parent, "Escudos por cara, proa arriba");
  svg(face, "path", { d: "M0 -43L10 -9L37 18V24L12 15L17 32H-17L-12 15L-37 24V18L-10 -9Z",
    class: "hull" });
  svg(face, "path", { d: "M0 -33V27M-12 15L0 -7L12 15M-16 37H-3M3 37H16", class: "tick" });
  const arcs = [0, 180, 270, 90].map(a => svg(face, "circle",
    { r: 63, pathLength: 360, class: "shield-arc", transform: `rotate(${a - 90})` }));
  const labels = [[-113,-41], [113,48], [-113,5], [113,5]].map(([x,y],i) => {
    const title = svg(face, "text", { x, y: y - 13 });
    return { title, value: svg(face, "text", { x, y, class: "heading" }) };
  });
  return data => {
    const faces = Array.isArray(data.faces) ? data.faces : [];
    const span = 360 / (faces.length || 1) - 5;
    arcs.forEach((arc, i) => {
      const value = Number.isFinite(faces[i]) && faces[i] >= 0 && faces[i] <= 100 ? faces[i] : null;
      labels[i].title.textContent = faces.length === 1 && i === 0 ? "BURBUJA" : ["PROA", "POPA", "BABOR", "ESTRIBOR"][i];
      labels[i].value.textContent = number(value, "%");
      const length = value === null ? 0 : span * value / 100;
      arc.setAttribute("stroke-dasharray", `${length} ${360 - length}`);
      arc.setAttribute("stroke-dashoffset", length / 2);
      arc.setAttribute("stroke", value !== null && value < 25 ? "var(--state-error)" : "var(--cyan)");
    });
  };
}

export function frequency(parent) {
  const chart = svg(parent, "svg", { viewBox: "0 0 300 52", class: "instrument-chart",
    role: "img", "aria-label": "Frecuencia de recepción gRPC, muestras recientes" });
  svg(chart, "path", { d: "M0 10H300M0 26H300M0 42H300", class: "scale" });
  const trace = svg(chart, "polyline", { class: "tick", "stroke-width": 2 });
  const samples = [];
  return data => {
    if (!Number.isFinite(data.hz) || data.hz < 0 || data.hz > 1e9) samples.length = 0;
    else samples.push(data.hz);
    if (samples.length > 61) samples.shift();
    const max = Math.max(30, ...samples);
    trace.setAttribute("points", samples.map((n,i) => `${300 - (samples.length - 1 - i) * 5},${49 - 46 * n / max}`).join(" "));
  };
}
