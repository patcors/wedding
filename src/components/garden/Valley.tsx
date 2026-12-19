import { useFrame } from '@react-three/fiber';
import { useJourney } from './JourneyProvider';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { bankEdge, groundHeight, riverCenter, voyageLandmarks, VOYAGE } from './gardenGeometry';
import { DOCKED } from './journey';
import { useGardenTextures } from './gardenTextures';

export const VALLEY_MAPS = ['sunrise', 'gum', 'ferns', 'ghost', 'rushes', 'grove', 'bed', 'dusk', 'flowers'].map(name => `${import.meta.env.BASE_URL}valley/${name}.webp`);

// The sun in the panorama is at (65%, 67%). Keep it in the portrait
// composition, and calculate the water highlight from the same projection.
export function valleyView(mobile: boolean) {
  const span = mobile ? 1.45 : 1.78, height = mobile ? .82 : .58;
  const centre = mobile ? .577 : .5;
  return {
    mapping: new THREE.Vector4(centre, .22, 1 / span, 1 / height),
    sun: new THREE.Vector3((.65 - centre) * span, .11 * height, -1).normalize(),
  };
}
export const dawnWeight = (progress: number) => 1 - THREE.MathUtils.smoothstep(progress, .034, .15);

export const duskWeight = (progress: number) => THREE.MathUtils.smoothstep(progress, .875, DOCKED);

export function useValleyTextures() {
  const maps = useGardenTextures(VALLEY_MAPS);
  for (const map of maps) {
    if (map.colorSpace !== THREE.SRGBColorSpace) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
    }
  }
  const [sunrise, gum, ferns, ghost, rushes, grove, bed, dusk, flowers] = maps;
  return { sunrise, gum, ferns, ghost, rushes, grove, bed, dusk, flowers };
}

type Plant = { map: THREE.Texture; x: number; y: number; z: number; w: number; h: number; angle: number; tint: string };

// Each species is one draw call. Turning a patch round mirrors it without
// a negative scale (unsupported on InstancedMesh).
function BankLayer({ plants }: { plants: Plant[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!;
    const patch = new THREE.Object3D();
    plants.forEach(({ x, y, z, w, h, angle, tint }, i) => {
      patch.position.set(x, y + h / 2, z);
      patch.rotation.y = angle + (w < 0 ? Math.PI : 0);
      patch.scale.set(Math.abs(w), h, 1);
      patch.updateMatrix();
      mesh.setMatrixAt(i, patch.matrix);
      mesh.setColorAt(i, new THREE.Color(tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [plants]);
  return <instancedMesh ref={ref} args={[undefined, undefined, plants.length]} raycast={() => {}}>
    <planeGeometry />
    <meshBasicMaterial map={plants[0].map} alphaTest={.46} toneMapped={false} side={THREE.DoubleSide} />
  </instancedMesh>;
}

// Fixed scenery, in world space. The near trees pass out of view as the
// boats cast off. Alpha testing keeps the cutouts in the reflection pass.
function DockGarden({ width, mobile }: { width: number; mobile: boolean }) {
  const { grove, ferns, flowers } = useValleyTextures();
  const layers = useMemo(() => {
    const { tree, jetty } = voyageLandmarks(width);
    const shrubs: Plant[] = [];
    const patch = (map: THREE.Texture, x: number, z: number, w: number, h: number, angle: number, tint: string) =>
      shrubs.push({ map, x, y: groundHeight(x,z,width) - h * .21, z, w, h, angle, tint });
    // Keep a gap for the jetty. Its two banks are seen obliquely at the dock.
    for (const [along, inland, size] of [[1.32, .73, 3.3], [3.1, .72, 2.8], [-2.5, .7, 3.2], [-5, 1.1, 4.6], [-8.4, 1, 4.1], [-12, 1, 5.3]]) {
      const z = jetty.z + along;
      const x = riverCenter(z, width) + bankEdge(z,width) + inland;
      patch(flowers, x, z, size, size * .37, -1.16, '#ffe9c9');
      patch(ferns, x + 1.35, z - .3, size * 1.65, size * .56, -1.1, '#827272');
    }
    patch(grove, tree.x + 14, tree.z + 3, 17, 9, -1.1, '#665771');
    patch(ferns, tree.x + 1.4, tree.z + 3.9, -5.2, 1.8, -1.04, '#876544');
    patch(flowers, tree.x + 2.8, tree.z + 5, 5.2, 1.86, -.65, '#dfa875');
    patch(flowers, tree.x - 1, tree.z + 1.24, -4.4, 1.25, -.51, '#ffdeb9');
    patch(ferns, tree.x + .4, tree.z + 1.5, 5.3, 1.8, -.53, '#b18964');
    patch(grove, tree.x + 2.5, tree.z - 6, -14, 9.1, -.2, '#353448');
    patch(grove, tree.x + 9, tree.z - 2, 18, 10.4, -.55, '#454358');
    patch(grove, tree.x + (mobile ? 3.5 : 2.6), tree.z - 13, -13, 7.4, .1, '#4d495e');
    return [grove, ferns, flowers].map(map => shrubs.filter(p => p.map === map));
  }, [width, mobile, grove, flowers, ferns]);
  return <group name="dock-garden">
    {layers.map((plants, i) => <BankLayer key={i} plants={plants} />)}
  </group>;
}

export function ValleyBanks({ width, mobile }: { width: number; mobile: boolean }) {
  const { gum, ferns, ghost, rushes, grove } = useValleyTextures();
  const layers = useMemo(() => {
    const list: Plant[] = [];
    for (const side of [-1, 1]) {
      const left = side < 0;
      const bank = (z: number, inland: number) => riverCenter(z, width) + side * (bankEdge(z, width) + inland);
      const z = mobile ? 2 : left ? 4 : 2;
      if (left) {
        list.push({ map: gum, x: mobile ? -3.3 : -6.6, y: .07, z,
          w: mobile ? 7.6 : 10.6, h: mobile ? 18 : 12.5, angle: 0, tint: '#c0cada' });
      } else {
        list.push({ map: ghost, x: mobile ? 2.05 : 6.55, y: .02, z,
          w: mobile ? 8.6 : 12.6, h: mobile ? 17.5 : 14.4, angle: 0, tint: '#c5cfe1' });
      }
      for (const [at, depth, length, height] of [[-7, 12.6, 18, 6.2], [-16, 10, 15, 5.2], [-28, 11.5, 22, 5.6], [-41, 13, 25, 6.4]]) {
        const s = mobile ? .54 : 1;
        const z = left ? at : at - 3.6;
        const x = riverCenter(z, width) + side * (bankEdge(z, width) + depth * s);
        list.push({ map: grove, x, y: .32, z, w: -side * length * s, h: height * s * (left ? 1.13 : 1.03),
          angle: -side * .15, tint: left ? '#ccd3d8' : '#bfb9ba' });
      }
      for (const [at, inland, size] of [[9.7, 1.34, 2.6], [2, 1.35, 3.25], [-5.3, 2.1, 2.75], [-10, 3, 4.25]]) {
        const x = bank(at, inland);
        list.push({ map: rushes, x, y: groundHeight(x, at, width) - size * .1, z: at, w: -side * size,
          h: size * .62, angle: -side * .74, tint: left ? '#e7e8ef' : '#aab6c6' });
      }
      for (const [z, inland, size, tilt] of [[9.7, .72, 3.65, .99], [4, 1, 4.4, .8], [1, 2.4, 5.2, .5], [-3, 1.65, 4.8, .92], [-8, 1, 5.5, .95], [-14, 2.5, 6.4, .52]]) {
        const at = left ? z : z - .28;
        const x = bank(at, inland);
        list.push({ map: ferns, x, y: groundHeight(x, at, width) - size * .085, z: at, w: -side * size, h: size * .36,
          angle: -side * tilt, tint: left ? '#d6d5c9' : '#a5adc4' });
      }
    }
    const tip = mobile ? VOYAGE.island.mobileFrom : VOYAGE.island.from;
    const scale = mobile ? .56 : 1;
    for (const [dx, dz, size, tilt] of [[-.25, .05, 2.24, .03], [.81, -.64, 1.84, -.72], [-1.05, -1.58, 1.6, .76],
      [.1, -2.1, 2.6, .2], [-.96, -3.12, 1.9, .93], [.8, -4.23, 1.9, -.65], [-.21, -6.2, 2, -.19]]) {
      const z = tip + dz * scale;
      list.push({ map: rushes, x: riverCenter(z, width) + dx * scale, y: -.18, z, w: size * scale,
        h: size * .83 * scale, angle: tilt, tint: '#ebf2ff' });
    }
    return [gum, ghost, grove, ferns, rushes].map(map => list.filter(plant => plant.map === map));
  }, [width, mobile, gum, ferns, ghost, rushes, grove]);
  return <group name="valley-banks">
    <DockGarden width={width} mobile={mobile} />
    {layers.map((plants, i) => <BankLayer key={i} plants={plants} />)}
  </group>;
}

// The opaque banks and sky draw first. Keep the usual depth test for
// branches and leaves, but let their silhouettes blend into the mist.
export function valleyMist(shader: THREE.WebGLProgramParametersWithUniforms, strength: { value: number }) {
  shader.uniforms.valleyMist = strength;
  shader.fragmentShader = `
    uniform float valleyMist;
  ` + shader.fragmentShader.replace('#include <fog_fragment>', `
    #include <fog_fragment>
    float veil = smoothstep(18., 29., vViewPosition.z) * valleyMist;
    if (veil >= 1.) discard;
    gl_FragColor.a = 1. - veil;
  `);
}

// Low drifting mist crosses the *middle* distance. Two ribbons at different
// depths pick up the low sun while the boats and title stay in clear air.
export function MorningMist({ paused }: { paused: boolean }) {
  const clock = useJourney();
  const group = useRef<THREE.Group>(null);
  const uniforms = useMemo(() => ({ seconds: { value: 0 }, density: { value: 1 } }), []);
  useFrame((_, dt) => {
    uniforms.density.value = dawnWeight(clock.progress);
    if (group.current) group.current.visible = uniforms.density.value > 0;
    if (!paused) uniforms.seconds.value += Math.min(dt, .05);
  });
  return <group ref={group}>
    {[-10, -26].map((z, i) =>
      <mesh key={z} position={[0, 1.65, z]} raycast={() => {}}>
        <planeGeometry args={[62 + 28 * i, 6]} />
        <shaderMaterial transparent depthWrite={false} toneMapped={false} uniforms={uniforms}
          vertexShader={`
            varying vec3 place;
            void main(){
              place = (modelMatrix * vec4(position,1.)).xyz;
              gl_Position = projectionMatrix * viewMatrix * vec4(place,1.);
            }
          `}
          fragmentShader={`
            varying vec3 place;
            uniform float seconds, density;
            void main() {
              float x = place.x - seconds*.31 + place.z;
              float drift = sin(.58*x) + .65*sin(.83*x+seconds*.24) + .42*sin(1.25*x);
              float y = (place.y - 1.26 - drift*.24) / (1.1+.29*drift);
              float light = exp(-.008*pow(abs(place.x-6.),2.));
              vec3 tint = mix(vec3(.58,.59,.67),vec3(1.,.74,.46),light);
              float alpha = density * (.23 + .14*light) * exp(-y*y) * smoothstep(-.25,.34,place.y);
              gl_FragColor = vec4(tint, alpha);
              #include <colorspace_fragment>
            }
          `} />
      </mesh>)}
  </group>;
}
