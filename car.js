/**
 * Car: a robot car on a floor with three crates. It turns and drives towards
 * the pointer, and stops short of whatever crate is in the way, which lights.
 * The slider is how far from a crate it stops.
 */
const {
  Cam, clamp, facing, fit, hull, mk, place, poly, prism, proj, put, rings, rrect, seg, solid,
  spring, stepS, unproj, disposer, pointer, reflect, register,
} = HL;

const A = 100, HOME = [63, 33], HOME_A = 0.95;
/** Crates, back to front: x0, y0, x1, y1, height. */
const CRATES = [[12, 14, 30, 32, 20], [16, 74, 30, 88, 24], [70, 68, 86, 84, 13]];
/** The car's boxes in its own frame, nose along +u: u0, v0, u1, v1, corner, bevel, z0, z1. */
const BODY = [-15, -7.5, 15, 7.5, 3, 1.2, 4, 9], BOARD = [-10, -5, 5, 5, 1, 0.8, 9, 12], SENSOR = [10, -7, 13, 7, 0.8, 0.5, 9, 15];
/** Wheels: where the hub sits along u, and the two faces along v. */
const WHEELS = [[-9, -11, -7.5], [9, -11, -7.5], [-9, 7.5, 11], [9, 7.5, 11]], WR = 5;

/** Distance from a point to a crate's footprint. */
const gap = ([x0, y0, x1, y1], x, y) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));

/** Drives from `from` towards `to`; returns where it has to stop and the crate that stopped it, or -1. */
function drive(from, to, stop) {
  const n = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]));
  let [x, y] = from;
  for (let i = 1; i <= n; i++) {
    const nx = from[0] + ((to[0] - from[0]) * i) / n, ny = from[1] + ((to[1] - from[1]) * i) / n;
    // a step that leads away from a crate is allowed even from inside the stopping distance
    const hit = CRATES.findIndex((c) => gap(c, nx, ny) < stop && gap(c, nx, ny) < gap(c, x, y));
    if (hit >= 0) return { x, y, hit };
    x = nx; y = ny;
  }
  return { x, y, hit: -1 };
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stop = value, hit = -1;
  const C = Cam(45, 0.5, 2.25);
  fit(C, [[0, 0, 0], [A, A, -4], [A, 0, 0], [0, A, 0], [12, 14, 20]], 200, 164);
  const P = proj(C), front = facing(C), g = mk("g", {}, svg);

  const [fr, fi] = rings(0, 0, A, A, 9, 1.8);
  reflect(svg, g, P, front, fr, -4, 12);
  put(solid(g), prism(P, front, fr, fi, -4, 0));
  for (let x = 1; x < 6; x++) for (let y = 1; y < 6; y++) place(mk("circle", { r: 0.9, class: "dot off" }, g), P((x * A) / 6, (y * A) / 6, 0));
  const route = mk("path", { class: "nf dash" }, g), goal = mk("circle", { r: 2.2, class: "dot m" }, g);

  const crates = CRATES.map(([x0, y0, x1, y1, h]) => {
    const [ring, inner] = rings(x0, y0, x1, y1, 2.4, 1.2), s = solid(g);
    put(s, prism(P, front, ring, inner, 0, h));
    return { s, x0, y0, x1, y1 };
  });
  const car = mk("g", {}, g), parts = Array.from({ length: 7 }, () => solid(car));
  const eyes = [-3.6, 3.6].map((v) => ({ v, el: mk("circle", { r: 2.6, class: "dot" }, car) }));

  const X = spring(HOME[0]), Y = spring(HOME[1]), H = spring(HOME_A);
  let aim = HOME;

  function draw() {
    const x = X.x, y = Y.x, c = Math.cos(H.x), s = Math.sin(H.x);
    const at = (ring) => ring.map((q) => ({ u: x + q.u * c - q.v * s, v: y + q.u * s + q.v * c, nu: q.nu * c - q.nv * s, nv: q.nu * s + q.nv * c }));
    const wheel = ([u, v0, v1]) => {
      const disc = (v) => Array.from({ length: 24 }, (_, i) => {
        const t = (i / 24) * Math.PI * 2, a = u + WR * Math.cos(t);
        return P(x + a * c - v * s, y + a * s + v * c, WR + WR * Math.sin(t));
      });
      return { sil: poly(hull(disc(v0).concat(disc(v1)))), crease: poly(disc(c > s ? v1 : v0)) };
    };
    const box = ([u0, v0, u1, v1, r, b, z0, z1]) =>
      prism(P, front, at(rrect(u0, v0, u1, v1, r)), at(rrect(u0 + b, v0 + b, u1 - b, v1 - b, Math.max(0.2, r - b))), z0, z1);
    // the side away from the viewer goes behind the body, the other in front of it
    const side = (far) => WHEELS.filter((w) => (w[1] * (c - s) < 0) === far).sort((a, b) => (a[0] - b[0]) * (c + s)).map(wheel);
    const top = c + s > 0 ? [BOARD, SENSOR] : [SENSOR, BOARD];
    [...side(true), box(BODY), ...side(false), ...top.map(box)].forEach((d, i) => put(parts[i], d));
    for (const e of eyes) {
      place(e.el, P(x + 13 * c - e.v * s, y + 13 * s + e.v * c, 12));
      e.el.setAttribute("r", c + s > 0.25 ? "2.6" : "0");
    }
    // a crate covers the car when the car is past none of its near sides
    const cover = crates.find((k) => (x < k.x0 || y < k.y0) && x <= k.x1 && y <= k.y1);
    const next = cover ? cover.s.g : null;
    if (car.nextSibling !== next) g.insertBefore(car, next);
    route.setAttribute("d", seg(P(x, y, 0), P(aim[0], aim[1], 0)));
    place(goal, P(aim[0], aim[1], 0));
  }

  const B = register(stage, (dt) => {
    const a = stepS(X, dt), b = stepS(Y, dt), c = stepS(H, dt);
    draw();
    return a || b || c;
  });
  bag.add(B.unregister);

  function go(to, name) {
    const r = drive([X.x, Y.x], to, stop);
    aim = to; hit = r.hit; X.t = r.x; Y.t = r.y;
    if (Math.hypot(to[0] - X.x, to[1] - Y.x) > 4) {
      const turn = Math.atan2(to[1] - Y.x, to[0] - X.x) - H.t;
      H.t += Math.atan2(Math.sin(turn), Math.cos(turn));
    }
    crates.forEach((k, i) => k.s.sil.classList.toggle("hi", i === hit));
    eyes.forEach((e) => e.el.classList.toggle("m", hit >= 0));
    read.textContent = name || (hit >= 0 ? "stopped" : "clear");
    B.wake();
  }
  const floor = ([sx, sy]) => unproj(C, sx, sy, 0).map((v) => clamp(v, 15, A - 15));

  bag.add(pointer(stage, { move: (p) => go(floor(p)), leave: () => go(HOME, "rest") }));
  bag.add(() => svg.replaceChildren());
  read.textContent = "rest";
  draw();
  return { set: (v) => { stop = v; }, destroy: bag.dispose };
}

hairline({
  name: "car",
  means: "A robot car drives towards the pointer and stops when a crate is in its way.",
  rules: [1, 3, 5, 8],
  range: [17, 19, 23],
  tour: [[320, 165], [262, 215], [150, 200], [215, 160], null],
  mount,
});
