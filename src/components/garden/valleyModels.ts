import * as THREE from 'three';
import { random } from './gardenGeometry.ts';

const V = THREE.Vector3;
const turn = Math.PI * 2;
const radial = (angle: number, r: number, y: number) => new V(Math.cos(angle) * r, y, Math.sin(angle) * r);

// All the leaves in a crown (or blades in a tussock) share a single mesh.
// Flex is the distance the vertex can move in a gust. The second component
// adds a quicker flutter to the fine tips. Roots and woody forks stay put.
class Model {
  positions: number[] = [];
  colors: number[] = [];
  wind: number[] = [];
  indices: number[] = [];

  vertex(p: THREE.Vector3, color: THREE.Color, light: number, flex = 0, flutter = 0) {
    this.positions.push(p.x, p.y, p.z);
    this.colors.push(color.r * light, color.g * light, color.b * light);
    this.wind.push(flex, flutter);
    return this.positions.length / 3 - 1;
  }

  geometry() {
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    mesh.setAttribute('flex', new THREE.Float32BufferAttribute(this.wind, 2));
    mesh.setIndex(this.indices);
    mesh.computeVertexNormals();
    return mesh;
  }

  // A lanceolate leaf with a curved centre line and a fine point.
  leaf(base: THREE.Vector3, direction: THREE.Vector3, side: THREE.Vector3, arch: number,
       color: THREE.Color, start: number, end: number, steps: number, shade = .45) {
    const p = base.clone();
    let last = this.vertex(base, color, shade, start);
    for (let i = 1; i < steps; ++i) {
      const t = i / steps;
      const w = Math.sin(Math.PI * Math.pow(t, .8));
      p.copy(base).addScaledVector(direction, t);
      p.y += arch * t * (1 - t);
      const flex = THREE.MathUtils.lerp(start, end, t * t);
      const light = THREE.MathUtils.lerp(shade, 1.25, t);
      const a = this.vertex(p.addScaledVector(side, -w), color, light, flex, t);
      this.vertex(p.addScaledVector(side, 2 * w), color, light * .81, flex, t);
      if (i === 1) this.indices.push(last, a, a + 1);
      else this.indices.push(last, a, last + 1, last + 1, a, a + 1);
      last = a;
    }
    this.indices.push(last, this.vertex(p.copy(base).add(direction), color, 1.36, end, 1), last + 1);
  }
}

type Knot = [number, number, number, number]; // xyz, radius

// Parallel transport the cross section along a tapering spline. The same
// shallow ridges run up the whole limb, twisting slightly along its length.
function limb(wood: Model, knots: Knot[], sides: number, seed: number) {
  const path = new THREE.CatmullRomCurve3(knots.map(([x, y, z]) => new V(x, y, z)));
  const rings = (knots.length - 1) * (sides > 8 ? 5 : 2);
  const u = new V(0, 0, 1);
  const color = new THREE.Color('#f3e6ce');
  for (let i = 0; i <= rings; ++i) {
    const t = i / rings, p = path.getPoint(t), axis = path.getTangent(t);
    if (i === 0 && Math.abs(axis.z) > .9) u.set(1, 0, 0);
    const v = new V().crossVectors(axis, u).normalize();
    u.crossVectors(v, axis);
    const k = t * (knots.length - 1), j = Math.min(knots.length - 2, Math.floor(k));
    const r = THREE.MathUtils.lerp(knots[j][3], knots[j + 1][3], k - j);
    const base = wood.positions.length / 3;
    for (let n = 0; n < sides; ++n) {
      const a = turn * n / sides;
      const ridge = Math.sin(5 * a + seed + 3 * t) + .54 * Math.sin(9 * a - t + seed);
      const radius = r * (1 + .085 * ridge);
      const point = p.clone().addScaledVector(u, radius * Math.cos(a)).addScaledVector(v, radius * Math.sin(a));
      const l = .49 + .4 * THREE.MathUtils.smoothstep(point.y, .3, 3);
      const b = wood.vertex(point, color, l * (.91 + .14 * ridge));
      if (i) {
        const c = base + (n + 1) % sides;
        wood.indices.push(b - sides, c - sides, b, b, c - sides, c);
      }
    }
  }
  return path;
}

// River red gums. Local +x reaches out over the river. The main forks are
// composed by hand to leave sky between the two crowns for the names.
export function riverGum(right: boolean, distant = false) {
  const rand = random(right ? 372 : 952);
  const wood = new Model(), leaves = new Model();
  const bough = (knots: Knot[], sides = 16) => limb(wood, knots, distant ? Math.min(sides, 6) : sides, rand() * 10);
  const trunk: Knot[] = right
    ? [[0,-.6,0,1.06],[0,.7,0,.74],[.42,2.5,.2,.60],[-.13,4.2,.4,.56],[-.23,5.9,0,.48],[.27,7.1,-.32,.37],[-.15,9,-.4,.25],[.42,12,0,.04]]
    : [[0,-.6,0,1.22],[.1,.85,.05,.79],[-.35,2.3,.16,.68],[-.21,3.65,-.38,.56],[.54,5.15,.14,.51],[.79,6.7,.3,.42],[.34,8.8,.5,.28],[.8,11.5,.1,.06]];
  if (distant) {
    // At river bends the groves are small in frame. Use a fine stem and a
    // low, asymmetric crown of overlapping sprays instead of individual twigs.
    bough([[0,-.4,0,.54],[.22,2.8,0,.31],[-.45,5,0,.21],[.2,7,0,.06]], 6);
    for (let i = 0; i < 11; ++i) {
      const a = 2.4 * i, r = 1.8 + rand() * 3.25;
      const p = radial(a, r, 10.3 - r * .91 + rand() * 1.45);
      bough([[-.21,3.35 + rand(),0,.16],[p.x*.64,p.y-.85,p.z*.67,.089],[p.x,p.y,p.z,.01]], 4);
      for (let j = 0; j < 59; ++j) {
        const yaw = rand() * turn, extent = Math.sqrt(rand());
        const root = radial(yaw, extent * 1.93, rand() * 1.3 - extent * 1.1).add(p);
        const tone = new THREE.Color('#303f2b').lerp(new THREE.Color('#8a9a60'), Math.max(0, root.y - p.y + .1) * .73);
        leaves.leaf(root, radial(yaw, 1.04, rand() - .43), radial(yaw+1.57,.36,.19), 1.2, tone, 0, .23, 2);
      }
    }
    return { wood: wood.geometry(), leaves: leaves.geometry() };
  }
  bough(trunk, 28);
  for (let i = 0; i < 11; ++i) {
    const a = i * 2.4, len = 1.6 + 1.6 * rand();
    const root = (f: number, h: number, r: number): Knot =>
      [Math.cos(a + .14 * Math.sin(7 * f)) * len * f, h, Math.sin(a) * len * f, r];
    bough([root(.06, 1.2, .44), root(.26, .32, .37), root(.56, .07, .25), root(.83, -.1, .14), root(1, -.45, .035)], 12);
  }
  const joint = (index: number, radius: number): Knot => {
    const [x, y, z] = trunk[index];
    return [x, y, z, radius];
  };
  const forks: Knot[][] = [
    right ? [[-.22,5.6,.1,.32],[.66,6.5,.14,.3],[1.58,7.54,.4,.21],[3,8.15,.36,.15],[4.9,8.9,.72,.055],[6.32,9.04,1,.01]]
      : [[.37,4.9,0,.34],[1.16,6.2,-.3,.27],[2.55,7.18,-.4,.2],[3.8,7.41,-.37,.12],[5.05,8.18,.06,.081],[6.3,8.41,-.14,.012]],
    [joint(3, .32),[-.73,5.6,-.88,.22],[-.54,7.23,-2.3,.14],[.9,8.2,-3.3,.09],[2.8,8.55,-3.83,.01]],
    [joint(5, .24),[1.5,8.7,.4,.18],[2.7,9.4,1.7,.11],[4,10.6,2.72,.015]],
    [joint(6, .22),[-1.75,9.3,1,.13],[-3.2,9.6,1.1,.01]],
    [joint(4, .22),[-1.62,7.3,-.8,.16],[-2.5,8.5,-2.8,.1],[-4.2,9.8,-3,.01]],
  ];
  for (const [i, fork] of forks.entries()) {
    const path = bough(fork);
    const shoots = i < 2 ? 13 : 8;
    for (let j = 0; j < shoots; ++j) {
      const start = path.getPointAt(.33 + .67 * j / shoots);
      const a = j * 2.4 + rand(), spread = .75 + rand() * 1.2;
      const tip = radial(a, spread, .1 + rand() * 1.6).add(start);
      const mid = start.clone().lerp(tip, .55).add(radial(a + 1, .35, rand() * .43));
      const twig = bough([[start.x,start.y,start.z,.062],[mid.x,mid.y,mid.z,.034],[tip.x,tip.y,tip.z,.005]], 5);
      for (let s = 0; s < 9; ++s) {
        const from = twig.getPoint(.35 + .65 * rand());
        const angle = s * 2.4, length = .37 + rand() * .67;
        const end = radial(angle, length, rand() * .74 - .62).add(from);
        bough([[from.x,from.y,from.z,.016],[end.x,end.y,end.z,.002]], 3);
        const tone = new THREE.Color('#334232').lerp(new THREE.Color('#96a253'), rand() ** 2);
        for (let l = 0; l < 17; ++l) {
          const root = from.clone().lerp(end, l / 17);
          const yaw = angle + l * 2.4;
          const dir = radial(yaw, .1 + rand() * .29, .16 - rand() * .76);
          const side = radial(yaw + 1.7, .043 + rand() * .034, .028);
          leaves.leaf(root, dir, side, .44, tone, 0, .18, 3);
        }
      }
    }
  }
  return { wood: wood.geometry(), leaves: leaves.geometry() };
}

export function tussock(flowering: boolean) {
  const model = new Model(), rand = random(flowering ? 412 : 415);
  for (let i = 0; i < (flowering ? 55 : 83); ++i) {
    const a = i * 2.4, radialFraction = Math.sqrt(rand());
    const root = radial(a, radialFraction * .22, -.055);
    const leaf = radial(a + rand() * .65, .16 + radialFraction * .69, .64 - radialFraction ** 2 * .87 + rand() * .3);
    const color = new THREE.Color('#3a5737').lerp(new THREE.Color('#abaf67'), rand() ** 2);
    model.leaf(root, leaf, radial(a + 1.57, .013 + rand() * .019, .01), 1.14 + .96 * radialFraction, color, 0, .14, 4, .12);
  }
  // Fine seed heads break up the mounds and catch the low morning light.
  if (!flowering) for (let i = 0; i < 12; ++i) {
    const a = i * 2.4;
    const tip = radial(a, .13 + rand() * .64, .66 + rand() * .53);
    const color = new THREE.Color('#d6ba74');
    model.leaf(new V(), tip, radial(a + 1.57, .007, 0), .47, color, 0, .15, 3);
    model.leaf(tip, radial(a, .072, .157), radial(a + 1.57, .023, .01), .08, color, .15, .18, 3);
  }
  if (flowering) for (let i = 0; i < 16; ++i) {
    const a = i * 2.4, r = Math.sqrt(rand());
    const tip = radial(a, .69 * r, 1.01 - .37 * r + rand() * .24);
    model.leaf(new V(), tip, radial(a + 1.57, .009, 0), .14, new THREE.Color('#88904e'), 0, .14, 3);
    const color = new THREE.Color(rand() < .8 ? '#fff4dc' : '#f1b762');
    for (let j = 0; j < 8; ++j) {
      const theta = j * turn / 8;
      model.leaf(tip, radial(theta, .096, .025 + .042 * Math.sin(theta)), radial(theta + 1.57, .028, 0), .08, color, .14, .145, 2, .75);
    }
    model.leaf(tip, new V(0,.06,0), new V(.038,0,.014), 0, new THREE.Color('#f29a26'), .14, .14, 2);
  }
  return model.geometry();
}

// Arching compound fronds. Each pair of pinnae starts on the same point
// as its midrib, with the same wind weight so it cannot drift off.
export function fern() {
  const model = new Model(), rand = random(97);
  for (let i = 0; i < 13; ++i) {
    const a = i * 2.4, outward = .43 + rand() * .55;
    const color = new THREE.Color('#305037').lerp(new THREE.Color('#879753'), rand());
    const frond = (t: number) => radial(a, outward * t, t * (2.75 - outward - 1.64 * t));
    const flex = (t: number) => .115 * t * t;
    let prev = 0;
    for (let j = 0; j <= 12; ++j) {
      const t = j / 12, start = frond(t);
      const edge = radial(a + Math.PI / 2, .009, 0);
      const left = model.vertex(start.clone().sub(edge), color, .72, flex(t));
      model.vertex(start.clone().add(edge), color, .72, flex(t));
      if (j) model.indices.push(prev, left, prev + 1, prev + 1, left, left + 1);
      prev = left;
      if (j < 3) continue;
      const size = .055 + .182 * Math.sin(Math.PI * (t - .09));
      for (const side of [-1, 1]) {
        const dir = radial(a + side * 1.09, size, .08 - t * .13);
        model.leaf(start, dir, radial(a, .046, .01), .17, color, flex(t), flex(t) + .025, 2);
      }
    }
  }
  return model.geometry();
}
