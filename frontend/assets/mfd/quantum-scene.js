// A normalized instrument, not a map. The SDK supplies no 3D travel vector.
// Positive Z is aft, so travel progresses from left to right in both cameras.
const tau = Math.PI * 2;
const cyan = "#58e8ff", amber = "#ffc575", grid = "#347394";

export function quantumPose({ progress }) {
  const transit = progress != null;
  return {
    scale: transit ? .212 : .455,
    offset: transit ? .68 * (1 - progress / 50) : 0,
    bearing: -Math.PI / 2, turn: .53, tilt: .86,
  };
}

export function drawQuantum(ctx, camera, sample) {
  const half = ctx.canvas.width / 2;
  const point = camera.project;
  const { progress, spool, calibration, drive } = sample;
  ctx.save();
  ctx.translate(half, half); ctx.scale(half, half);
  ctx.lineCap = "round";

  function line(points, color, alpha, width = .007) {
    ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = width;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...p);
    ctx.stroke();
  }
  function arc(at, color, alpha, width, fraction = 1) {
    if (!fraction) return;
    const count = Math.ceil(64 * fraction);
    const points = Array.from({ length: count + 1 }, (_, i) => at(tau * fraction * i / count));
    line(points, color, alpha, width);
  }
  function beacon(z) {
    const [x,y] = point(0, 0, z);
    const diamond = r => [[x-r,y],[x,y-r],[x+r,y],[x,y+r],[x-r,y]];
    line(diamond(.054), amber, 1, .013);
    line(diamond(.023), amber, 1, .025);
  }

  // Keep construction lines behind the actual model, including in Eco.
  ctx.globalCompositeOperation = "destination-over";
  if (progress != null) {
    const { offset } = quantumPose(sample);
    beacon(-.93);
    const origin = point(0, 0, .93);
    arc(a => [origin[0] + .035*Math.cos(a), origin[1] + .035*Math.sin(a)], cyan, 1, .012);
    line([point(0,0,.89),point(0,0,offset)], cyan, 1, .019);
    ctx.setLineDash([.039,.03]);
    line([point(0,0,offset),point(0,0,-.86)], amber, .95, .011);
    ctx.setLineDash([]);
    // Rings are regularly spaced graduations, not waypoints or physical gates.
    for (let i = 0; i <= 8; i++) {
      const z = .68 - i*.17;
      const passed = z >= offset;
      const ring = a => point(.26*Math.cos(a), .26*Math.sin(a), z);
      arc(ring, passed ? cyan : grid, passed ? .46 : .75, .007);
      for (const sign of [-1,1]) {
        line([point(.26*sign,0,z), point(.30*sign,0,z)], passed ? cyan : amber, .84, .012);
      }
    }
    for (let i = 0; i < 12; i++) {
      const a = i*tau/12;
      const rail = z => point(.26*Math.cos(a),.26*Math.sin(a),z);
      line([rail(.68),rail(-.68)], cyan, i%3 === 0 ? .34 : .12);
    }
    // A moving cross section follows the observed fraction, even in plan view.
    arc(a => point(.26*Math.cos(a),.26*Math.sin(a),offset), cyan, .94, .017);
    const [x,y] = point(0,0,offset);
    const glow = ctx.createRadialGradient(x,y,0,x,y,.33);
    glow.addColorStop(0,"#1dc8ff77"); glow.addColorStop(1,"#1dc8ff00");
    ctx.globalAlpha = 1; ctx.fillStyle = glow; ctx.fillRect(x-.34,y-.34,.68,.68);
  } else {
    // Until distance is known, show the two independent drive readings.
    // Never position the ship along the corridor using the ETA or a local clock.
    for (const [r, fraction, color] of [[.74,spool,cyan],[.63,calibration,amber]]) {
      const ring = a => point(r*Math.sin(a),0,-r*Math.cos(a));
      arc(ring,color,.95,.026,fraction / 100);
      arc(ring,grid,.56,.012);
    }
    for (let i = 0; i < 48; i++) {
      const a = i*tau/48;
      const tick = r => point(r*Math.cos(a),0,r*Math.sin(a));
      line([tick(.79),tick(i%4 ? .82 : .87)], cyan, i%4 ? .24 : .7);
    }
    if (drive === "ALIGNING") beacon(-.96);
  }
  ctx.restore();
}
