// Ellipsoid centred on the reference hull, not measured ship geometry.
// SDK order: front, back, port, starboard. Positive Z is aft.
const radii = [.73, .41, .99];
const axes = [0, Math.PI, -Math.PI / 2, Math.PI / 2];
const palette = { normal: "#52e9fc", low: "#ffbf66", critical: "#ff716a", unknown: "#849da7" };

export function shieldTone(value) {
  if (value == null) return "unknown";
  return value < 25 ? "critical" : value < 50 ? "low" : "normal";
}

// Each meridian starts where its surface normal is tangent to the camera.
// Drawing only the visible cap keeps rear grid lines off the ship.
function meridian(camera, angle) {
  const [rx, ry, rz] = radii;
  const [ex, ey, ez] = camera.eye;
  const x = Math.sin(angle), z = -Math.cos(angle);
  const a = ey / ry, b = ex * x / rx + ez * z / rz;
  const horizon = Math.asin(camera.perspective / Math.hypot(a, b)) - Math.atan2(b, a);
  return fraction => {
    const lat = horizon + (Math.PI / 2 - horizon) * fraction;
    const w = Math.cos(lat);
    return camera.project(rx * w * x, ry * Math.sin(lat), rz * w * z);
  };
}

function sector(ctx, camera, value, i, count) {
  const half = Math.PI / count - (count > 1 ? .036 : 0);
  const steps = 72 / count;
  const curves = Array.from({ length: steps + 1 }, (_, k) =>
    meridian(camera, axes[i] + half * (2*k/steps - 1)));
  const arc = (lat, from = 0, to = steps) => {
    for (let j = from; j <= to; j++) ctx.lineTo(...curves[j](lat));
  };
  const seam = (j, reverse = false, end = 10) => {
    for (let k = 0; k <= end; k++) ctx.lineTo(...curves[j]((reverse ? 10-k : k) * .1));
  };
  const level = value / 100;
  ctx.strokeStyle = ctx.fillStyle = palette[shieldTone(value)];
  if (value > 0) {
    ctx.beginPath();
    arc(0); seam(steps); seam(0, true); ctx.closePath();
    ctx.globalAlpha = .045 + .055 * level;
    ctx.fill();
    ctx.globalAlpha = .10 + .10 * level;
    ctx.lineWidth = .006;
    // Leave a window over the hull: stacking all meridians at the pole
    // would wash out the global damage tint in dorsal view.
    for (let j = 0; j <= steps; j += 6) {
      ctx.beginPath(); seam(j, false, 8); ctx.stroke();
    }
    for (const lat of [.18, .36, .54, .72]) {
      ctx.beginPath(); arc(lat); ctx.stroke();
    }
  }
  ctx.beginPath(); arc(0);
  ctx.lineWidth = .014;
  ctx.globalAlpha = value === 0 ? .85 : .43;
  if (!value) ctx.setLineDash([.045, .035]);
  ctx.stroke(); ctx.setLineDash([]);
  if (value > 0) {
    // The bright rim spans the reported fraction. The faint outline is the capacity.
    const span = steps * level / 2;
    ctx.beginPath();
    ctx.moveTo(...meridian(camera, axes[i] - half * level)(0));
    arc(0, Math.ceil(steps/2 - span), Math.floor(steps/2 + span));
    ctx.lineTo(...meridian(camera, axes[i] + half * level)(0));
    ctx.globalAlpha = .98; ctx.lineWidth = .028;
    ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = ctx.canvas.width * .024;
    ctx.stroke(); ctx.shadowBlur = 0;
  }
}

export function drawShields(ctx, camera, { health, sectors }) {
  const half = ctx.canvas.width / 2;
  ctx.save();
  ctx.translate(half, half); ctx.scale(half, half);
  // Tint only rendered hull pixels. Vehicle health is global, never localized.
  if (health != null && health < 100) {
    ctx.globalCompositeOperation = "source-atop";
    ctx.fillStyle = health < 50 ? palette.critical : palette.low;
    ctx.globalAlpha = .12 + .56 * (1 - health / 100);
    ctx.fillRect(-1, -1, 2, 2);
    ctx.globalCompositeOperation = "source-over";
  }
  sectors.forEach((value, i) => sector(ctx, camera, value, i, sectors.length));
  ctx.restore();
}
