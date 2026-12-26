// Original corvette reference. X starboard, Y up, Z aft. No game models or textures.
// Cross-sections are [z, centre x, centre y, half beam, half height].
export function corvette() {
  const faces = [];
  function loft(stations, shade = .32) {
    const rings = stations.map(([z, x, y, w, h]) =>
      [[-.62, 1], [.62, 1], [1, .1], [.58, -.9], [-.58, -.9], [-1, .1]]
        .map(([u, v]) => [x + w * u, y + h * v, z]));
    faces.push({ points: rings[0], shade });
    for (let k = 1; k < rings.length; k++) {
      const a = rings[k - 1], b = rings[k];
      a.forEach((p, i) => {
        const j = (i + 1) % a.length;
        faces.push({ points: [p, a[j], b[j], b[i]], shade: shade * [1.5, .98, .47, .4, .49, .81][i] });
      });
    }
    faces.push({ points: rings.at(-1), shade: shade * .66 });
  }
  loft([[-1, 0, 0, .026, .016], [-.64, 0, 0, .14, .07], [-.24, 0, .01, .225, .098],
    [.1, 0, 0, .263, .12], [.53, 0, 0, .295, .14], [.83, 0, 0, .22, .1]]);
  // Dorsal spine, bridge, recessed hangar.
  loft([[-.73, 0, .06, .025, .01], [-.29, 0, .11, .083, .03], [-.14, 0, .11, .073, .035]], .44);
  loft([[-.19, 0, .125, .065, .023], [-.1, 0, .16, .116, .04], [.04, 0, .132, .065, .04]], .5);
  loft([[.06, 0, .12, .105, .012], [.5, 0, .14, .125, .015]], .12);
  loft([[.52, 0, .14, .085, .01], [.71, 0, .18, .047, .06], [.77, 0, .14, .036, .04]], .41);
  for (const s of [-1, 1]) {
    loft([[-.55, s*.13, 0, .023, .03], [.12, s*.26, 0, .114, .08],
      [.55, s*.34, 0, .18, .07], [.7, s*.34, 0, .112, .05]], .27);
    loft([[-.03, s*.314, .02, .027, .035], [.46, s*.35, .03, .09, .116],
      [.69, s*.35, .04, .098, .1], [.84, s*.35, .03, .075, .074]], .4);
    loft([[.2, s*.4, 0, .01, .015], [.65, s*.55, .04, .05, .028],
      [.73, s*.53, .05, .056, .017]], .38);
    loft([[.43, s*.33, .1, .016, .024], [.76, s*.38, .18, .019, .094],
      [.8, s*.38, .13, .01, .045]], .3);
    for (const x of [.118, .35]) {
      const y = x > .2 ? .03 : 0;
      loft([[.74, s*x, y, .077, .071], [.887, s*x, y, .067, .061]], .2);
      loft([[.888, s*x, y, .054, .045], [.905, s*x, y, .054, .045]], 1.6);
    }
  }
  return faces;
}
