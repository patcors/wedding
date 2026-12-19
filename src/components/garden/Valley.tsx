import { useFrame } from '@react-three/fiber';
import { useJourney } from './JourneyProvider';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DOCKED } from './journey';
import { useGardenTextures } from './gardenTextures';

export const VALLEY_MAPS = ['sunrise', 'bed', 'dusk'].map(name => `${import.meta.env.BASE_URL}valley/${name}.webp`);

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
  const [sunrise, bed, dusk] = maps;
  return { sunrise, bed, dusk };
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
