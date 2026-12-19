import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { bankEdge, groundHeight, islandHalfWidth, islandSpan, random, riverCenter, voyageLandmarks } from './gardenGeometry';
import { islandHeight } from './voyageIsland';
import { fern, riverGum, tussock } from './valleyModels';
import { useRiverReach } from './useRiverReach';

type Site = { x: number; y: number; z: number; angle: number; size: number; height: number; tint: string };
type Breeze = { time: { value: number }; origin: { value: THREE.Vector3 }; ray: { value: THREE.Vector3 }; strength: { value: number } };

// The camera ray works in the river's coordinates, even during the reflected
// and shadow passes. Listen passively so brushing a plant never steals a scroll.
function useBreeze(paused: boolean) {
  const canvas = useThree(state => state.gl.domElement);
  const breeze = useMemo(() => ({
    time: { value: 0 }, origin: { value: new THREE.Vector3() },
    ray: { value: new THREE.Vector3() }, strength: { value: 0 },
  }), []);
  const pointer = useRef(new THREE.Vector2());
  const moved = useRef(false);
  useEffect(() => {
    if (paused) return;
    function brush(event: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      pointer.current.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
      moved.current = true;
    }
    window.addEventListener('pointermove', brush, { passive: true });
    window.addEventListener('pointerdown', brush, { passive: true });
    return () => {
      window.removeEventListener('pointermove', brush);
      window.removeEventListener('pointerdown', brush);
    };
  }, [canvas, paused]);
  useFrame(({ camera }, dt) => {
    const step = paused ? 0 : Math.min(dt, .06);
    breeze.time.value += step;
    if (paused) return;
    breeze.strength.value *= Math.exp(-dt * 3.2);
    if (moved.current) {
      const { x, y } = pointer.current;
      breeze.origin.value.copy(camera.position);
      breeze.ray.value.set(x, y, .5).unproject(camera).sub(camera.position).normalize();
      breeze.strength.value = 1;
      moved.current = false;
    }
  });
  return breeze;
}

function sway(shader: THREE.WebGLProgramParametersWithUniforms, breeze: Breeze) {
  Object.assign(shader.uniforms, {
    valleySeconds: breeze.time, brushOrigin: breeze.origin, brushRay: breeze.ray, brushStrength: breeze.strength,
  });
  shader.vertexShader = `
    attribute vec2 flex;
    uniform float valleySeconds, brushStrength;
    uniform vec3 brushOrigin, brushRay;
  ` + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vec3 world = (instanceMatrix * vec4(position, 1.)).xyz;
    // Bend the high forks and their leaves together before the lighter
    // tips flutter. This same field runs on the matching woody geometry.
    float phase = dot(world.xz, vec2(.61, .37));
    float wave = sin(phase - valleySeconds * 1.62);
    float gust = .5 + .5 * sin(.61 * phase - valleySeconds * .93);
    float flutter = sin(5.3 * phase + world.y * 3.2 - valleySeconds * 4.8);
    vec3 offset = vec3(1., -.09, .44) * (wave * (.36 + .62 * gust) + .21 * flutter * flex.y);
    vec3 delta = world - brushOrigin;
    vec3 away = delta - brushRay * dot(delta, brushRay);
    float brush = brushStrength * (1. - smoothstep(.15, 1.45, length(away)));
    offset += vec3(away.x * 3., -1.1, .38) * brush;
    // Undo instance rotation, retaining its scale so small plants move less.
    float crown = smoothstep(3.5, 10., position.y);
    offset *= flex.x;
    offset += vec3(.12,.024,.056) * crown * sin(.29 * phase - valleySeconds * .94);
    transformed += (offset * mat3(instanceMatrix)) / length(instanceMatrix[0].xyz);
  `);
}

// Mottled strips of shed bark, sampled in the tree's local space so the
// pattern follows the trunk all the way round without a texture seam.
function gumBark(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = 'varying vec3 stem;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    stem = position;
  `);
  shader.fragmentShader = `
    varying vec3 stem;
    float hashBark(vec3 p) {
      p = fract(p * vec3(.1031, .11369, .13787));
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float grain(vec3 uv) {
      vec3 p = floor(uv), t = smoothstep(0., 1., fract(uv));
      vec3 x = vec3(1.,0.,0.), y = x.zxy, z = x.yzx;
      return mix(mix(mix(hashBark(p), hashBark(p+x), t.x),
                     mix(hashBark(p+y), hashBark(p+x+y), t.x), t.y),
                 mix(mix(hashBark(p+z), hashBark(p+x+z), t.x),
                     mix(hashBark(p+y+z), hashBark(p+1.), t.x), t.y), t.z);
    }
  ` + shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    vec3 uvBark = stem * vec3(5., 1.25, 5.);
    uvBark.xz += grain(uvBark * .87) + .32 * grain(uvBark * 2.3);
    float fine = grain(uvBark * vec3(22., 8., 22.));
    float patchiness = grain(uvBark) + .37 * grain(uvBark * 3.7) + .18 * fine;
    vec3 bark = mix(vec3(.14, .085, .055), vec3(.54, .36, .24), smoothstep(.46, .53, patchiness));
    bark = mix(bark, vec3(.87, .91, .94), smoothstep(.58, .7, patchiness));
    diffuseColor.rgb *= bark * (.55 + .63 * fine);
  `);
}

function Planting({ geometry, sites, breeze, wood = false }: {
  geometry: THREE.BufferGeometry; sites: Site[]; breeze: Breeze; wood?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useRiverReach(ref, sites);
  useLayoutEffect(() => {
    const mesh = ref.current!, plant = new THREE.Object3D();
    sites.forEach(({ x, y, z, angle, size, height, tint }, i) => {
      plant.position.set(x, y, z);
      plant.rotation.y = angle;
      plant.scale.set(size, height, size);
      plant.updateMatrix();
      mesh.setMatrixAt(i, plant.matrix);
      mesh.setColorAt(i, new THREE.Color(tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [sites]);
  const material = useMemo(() => {
    const surface = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .91, side: wood ? THREE.FrontSide : THREE.DoubleSide,
    });
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = shader => sway(shader, breeze);
    if (!wood) {
      surface.onBeforeCompile = shader => {
        sway(shader, breeze);
        shader.vertexShader = 'varying vec2 leafLight;\n' + shader.vertexShader.replace('#include <project_vertex>', `
          leafLight = vec2(flex.y, world.z);
          #include <project_vertex>
        `);
        shader.fragmentShader = 'varying vec2 leafLight;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
          // Light transmitted through the thin leaves toward the rising sun.
          float dawn = smoothstep(-65., -27., leafLight.y);
          float tip = leafLight.x * leafLight.x;
          outgoingLight += diffuseColor.rgb * vec3(1., .72, .41) * (.21 + .95 * tip + .15 * abs(normal.z));
          vec3 haze = mix(vec3(.046,.055,.097), vec3(.53,.42,.29), dawn);
          outgoingLight = mix(outgoingLight, haze, .155 * smoothstep(16., 47., vViewPosition.z));
          #include <opaque_fragment>
        `);
      };
    } else {
      surface.onBeforeCompile = shader => {
        sway(shader, breeze);
        gumBark(shader);
      };
    }
    return { surface, depth };
  }, [breeze, wood]);
  useEffect(() => () => { material.surface.dispose(); material.depth.dispose(); }, [material]);
  return <instancedMesh ref={ref} args={[geometry, material.surface, sites.length]}
    customDepthMaterial={material.depth} receiveShadow castShadow raycast={() => {}} />;
}

function planting(width: number, mobile: boolean, dock: boolean) {
  const rand = random(dock ? 813 : 312);
  const grass: Site[] = [], flowers: Site[] = [], ferns: Site[] = [], grove: Site[] = [];
  const { jetty, tree } = voyageLandmarks(width);
  const bank = (z: number, side: number, depth: number) => riverCenter(z, width) + side * (bankEdge(z, width) + depth);
  function clump(x: number, z: number, size: number, island = false) {
    const bloom = !island && rand() < (dock ? .29 : .065);
    const y = (island ? islandHeight : groundHeight)(x, z, width);
    const bed = bloom ? flowers : rand() < (island ? .12 : .35) ? ferns : grass;
    const scale = dock && z < jetty.z - 2 ? .57 : .89;
    bed.push({ x, y: y - .025, z, angle: rand() * 6.28, size, height: size * (.55 + rand() * .65) * scale,
      tint: bloom ? '#fff6e4' : rand() < .62 ? '#b7beae' : '#e3d596' });
  }
  for (const side of dock ? [1] : [-1, 1]) {
    for (let i = 0; i < (dock ? 137 : 119); ++i) {
      const z = dock ? jetty.z + 4.6 - 16 * rand() : 11 - rand() * 26;
      const depth = .26 + rand() ** 1.6 * 3.6;
      if (Math.abs(z - (dock ? jetty.z : 6.3)) < .84 && depth < 1.6) continue;
      clump(bank(z, side, depth), z, (.42 + rand() * .65) * (depth > 1.4 ? 1.54 : .93));
    }
    for (let i = 0; i < (dock ? 12 : 18); ++i) {
      const z = dock ? tree.z + 7 - rand() * 10 : -3 - rand() * 33;
      const x = bank(z, side, dock ? 10 + rand() * 6 : 4.7 + rand() * 11);
      const size = (dock ? .53 : mobile ? .31 : .53) * (.41 + rand() * .74);
      grove.push({ x, y: groundHeight(x, z, width) - .13, z, angle: rand() * 6.28, size, height: size * (.61 + .42 * rand()),
        tint: dock ? '#aeabc8' : '#c4c3aa' });
    }
  }
  if (!dock) {
    for (let i = 0; i < (mobile ? 28 : 57); ++i) {
      const z = islandSpan(width).from - .22 - rand() * 7.3;
      const x = riverCenter(z, width) + (rand() - .5) * 1.8 * islandHalfWidth(z, width);
      clump(x, z, (.54 + .73 * rand()) * (mobile ? .62 : 1), true);
    }
  }
  return { flowers, grass, ferns, grove };
}

export default function ValleyBanks({ width, mobile, paused }: { width: number; mobile: boolean; paused: boolean }) {
  const breeze = useBreeze(paused);
  const models = useMemo(() => ({
    trees: [riverGum(false), riverGum(true)], distant: riverGum(true, true),
    grass: tussock(false), flowers: tussock(true), ferns: fern(),
  }), []);
  useEffect(() => () => {
    for (const tree of [...models.trees, models.distant]) {
      tree.wood.dispose();
      tree.leaves.dispose();
    }
    models.grass.dispose();
    models.flowers.dispose();
    models.ferns.dispose();
  }, [models]);
  const sites = useMemo(() => [planting(width, mobile, false), planting(width, mobile, true)], [mobile, width]);
  const trunks = useMemo(() => [-1, 1].map(side => {
    const x = mobile ? side * 4.62 : side < 0 ? -9 : 9.82;
    const z = mobile ? 1.8 : side < 0 ? 4.4 : 2.75;
    return [{ x, y: groundHeight(x, z, width) - .17, z, angle: side < 0 ? 0 : Math.PI, size: mobile ? .6 : 1,
      height: mobile ? 1.47 : 1, tint: '#ffffff' }];
  }), [mobile, width]);
  return <group name="valley-banks">
    {models.trees.map(({wood, leaves}, i) =>
      <group key={i}>
        <Planting geometry={wood} sites={trunks[i]} breeze={breeze} wood />
        <Planting geometry={leaves} sites={trunks[i]} breeze={breeze} />
      </group>)}
    {sites.map(({grass, flowers, ferns, grove}, i) =>
      <group key={i}>
        <Planting geometry={models.distant.wood} sites={grove} breeze={breeze} wood />
        <Planting geometry={models.distant.leaves} sites={grove} breeze={breeze} />
        <Planting geometry={models.ferns} sites={ferns} breeze={breeze} />
        <Planting geometry={models.grass} sites={grass} breeze={breeze} />
        <Planting geometry={models.flowers} sites={flowers} breeze={breeze} />
      </group>)}
  </group>;
}
