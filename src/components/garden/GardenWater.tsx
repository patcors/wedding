// The river's water and the guest-launched boats on it.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { dawnWeight, duskWeight, useValleyTextures } from './Valley';
import { Water } from 'three/addons/objects/Water.js';
import { riverCenter, bankEdge, channelOffset, islandHalfWidth, rockHalfWidth, RIVER_REACH, VOYAGE } from './gardenGeometry';
import { plantSites } from './gardenPlantGeometry';
import { BoatWakes, PaperBoat } from './PaperBoat';
import { BOAT_MARGIN, BoatSimulation, type BoatBody, type BoatLaunch, type Stem } from './boatPhysics';
import { useGardenTextures } from './gardenTextures';
import { jettyLantern, launchLanterns, jettyStems, launchJettyStems, underJetty, underLaunchJetty } from './voyageDock';
import { castingOff, mooredStems } from './storyBoats';
import { guestBoatStems } from './guestBoat';
import { rememberedNames } from './GuestBoat';
import { bridgeStems, onPoint, pointStems } from './eggs/harbour';
import { DOCKED } from './journey';
import { riverTaps, tapSlack } from './gardenTaps';
import { useJourney } from './JourneyProvider';

const BASE = import.meta.env.BASE_URL;
export const WATER_NORMALS = [`${BASE}textures/garden/water-normal.jpg`];
// Sydney's rock parts the river as the island does, so guests' boats keep to
// a channel either side of it too, but it is bare stone with no reeds round
// it, so they are held only just off its waterline.
const midRiver = (z: number, width: number) => islandHalfWidth(z, width) || rockHalfWidth(z, width);
const boatRiver = { center: riverCenter, halfWidth: bankEdge, island: midRiver, islandMargin: (z: number) => rockHalfWidth(z) > 0 ? .08 : undefined };

// The water's colour and sun glint. GardenSky owns them and may change them
// every frame; the water copies them in each frame.
export type WaterTint = { direction: THREE.Vector3; water: THREE.Color; glint: THREE.Color };
export const createWaterTint = (): WaterTint => ({ direction: new THREE.Vector3(), water: new THREE.Color('#b5bca6'), glint: new THREE.Color('#fff9e9') });

// Where the planted reeds and cattails stand in open water.
function reedStems(width: number, mobile: boolean): Stem[] {
  return (['reed', 'cattail'] as const).flatMap(kind => plantSites(kind, width, mobile)
    .filter(site => Math.abs(site.x - riverCenter(site.z, width)) < bankEdge(site.z, width))
    .map(site => ({ x: site.x, z: site.z, radius: (kind === 'reed' ? .07 : .05) * site.scale })));
}

export default function GardenWater({ paused, width, mobile, reeds, launchRequest, tint, height }: { paused: boolean; width: number; mobile: boolean; reeds: boolean; launchRequest: number; tint: WaterTint; height?: number }) {
  const camera = useThree(s => s.camera);
  const [simulation] = useState(() => new BoatSimulation(boatRiver, width));
  const clock = useJourney();
  // The reeds, the jetties and the Harbour Bridge's pylons always; the
  // catamaran once it is tied up there, and the guests' own boats beside it.
  const stems = useMemo(() => {
    const guests = rememberedNames().length;
    const fixed = [...reeds ? reedStems(width, mobile) : [], ...launchJettyStems(width), ...jettyStems(width), ...bridgeStems(width), ...pointStems(width)];
    return { fixed, moored: [...fixed, ...mooredStems(width), ...guests ? guestBoatStems(guests, width, height) : []] };
  }, [reeds, width, mobile, height]);
  const moored = useRef(false);
  useLayoutEffect(() => {
    moored.current = clock.progress >= DOCKED;
    simulation.setStems(moored.current ? stems.moored : stems.fixed, width);
  }, [simulation, stems, width, clock]);
  const [boats, setBoats] = useState<BoatBody[]>([]);
  // Solve all contacts before individual meshes read their positions.
  useFrame((_, dt) => {
    if (clock.progress >= DOCKED !== moored.current) {
      moored.current = !moored.current;
      simulation.setStems(moored.current ? stems.moored : stems.fixed, width);
    }
    if (simulation.advance(dt, width, paused)) setBoats([...simulation.bodies]);
  }, -1);
  const nextId = useRef(0), lastRequest = useRef(launchRequest);
  const launch = useCallback((x: number, z: number) => {
    const halfWidth = Math.max(.1, bankEdge(z, width) - BOAT_MARGIN);
    // Decide once per launch, so rerenders and animation never change the
    // model: a tugboat or a paper boat, now and then a duck (no wooden
    // sailboat since Amelia, October 2026).
    const roll = Math.random();
    const kind = roll < .45 ? 'tugboat' : roll < .9 ? 'paper' : 'duck';
    const boat: BoatLaunch = { id: ++nextId.current, z, lateral: THREE.MathUtils.clamp((x - riverCenter(z, width)) / halfWidth, -1, 1), kind,
      // Boats set off bow first; a duck can be dropped in facing any way.
      ...kind === 'duck' && { yaw: Math.random() * Math.PI * 2 } };
    simulation.launch(boat, width);
    setBoats([...simulation.bodies]);
  }, [width, simulation]);
  useEffect(() => {
    if (launchRequest === lastRequest.current) return;
    lastRequest.current = launchRequest;
    let z = camera.position.z - 10;
    // Beside the island, down the middle of one channel or the other, past its
    // head, where portrait's channels are narrower than a turning paper boat;
    // beside Sydney's rock, down one channel or the other.
    if (z < VOYAGE.island.from + 1 && z > VOYAGE.island.to) z = Math.min(z, VOYAGE.island.from - 5);
    const side = launchRequest % 2 ? 1 : -1, rock = rockHalfWidth(z, width);
    launch(riverCenter(z, width) + (islandHalfWidth(z, width) ? side * channelOffset(z, width) : rock ? side * (rock + bankEdge(z, width)) / 2 : 0), z);
  }, [launchRequest, launch, camera, width]);
  const tapWater = (event: ThreeEvent<MouseEvent>) => {
    const { x, z } = event.point;
    // The reflecting plane extends underneath the terrain. Only exposed
    // stream water is interactive.
    const out = Math.abs(x - riverCenter(z, width));
    // A tap on the island, the rock, Bennelong Point or a jetty reaches the water plane beneath it, which isn't open water.
    if (out >= bankEdge(z, width) - .08 || out < midRiver(z, width) || underJetty(x, z, width) || underLaunchJetty(x, z, width) || onPoint(x, z, width)) return;
    // Open water never releases a butterfly, even where it's too far off for a boat.
    riverTaps.add(event.nativeEvent);
    if (event.delta > tapSlack((event.nativeEvent as PointerEvent).pointerType) || event.button !== 0
      || z < camera.position.z - 65 || z > camera.position.z - 1) return;
    event.stopPropagation();
    launch(x, z);
  };
  const { bed } = useValleyTextures();
  const [normals] = useGardenTextures(WATER_NORMALS);
  const water = useMemo(() => {
    bed.wrapS = bed.wrapT = THREE.MirroredRepeatWrapping;
    normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
    // Beyond both ends of the planted river, and wide enough for the bend.
    const length = RIVER_REACH.from - RIVER_REACH.to + 160;
    const object = new Water(new THREE.PlaneGeometry(300, length), {
      textureWidth: mobile ? 512 : 1024, textureHeight: mobile ? 1024 : 640,
      waterNormals: normals, waterColor: tint.water, sunColor: tint.glint,
      sunDirection: new THREE.Vector3(-.5, .8, -.2).normalize(),
      distortionScale: .65, fog: true,
    });
    const material = object.material;
    material.uniforms.launchLights = { value: launchLanterns(width) };
    material.uniforms.lit = { value: 1 };
    material.uniforms.lantern = { value: jettyLantern(width) };
    material.uniforms.bed = { value: bed };
    material.uniforms.dusk = { value: 0 };
    material.uniforms.dawn = { value: 1 };
    material.fragmentShader = material.fragmentShader
      .replace('uniform float size;', `
        uniform float size;
        uniform float dawn, dusk, lit;
        uniform vec3 lantern, launchLights[2];
        uniform sampler2D bed;
        vec3 lampGlint(vec3 lamp, vec3 N, vec3 toEye) {
          vec3 bisector = normalize(toEye + normalize(lamp));
          vec2 deviation = (N.xz - bisector.xz) * vec2(1.65, .64);
          return vec3(5.,1.85,.28) * exp(-85. * dot(deviation,deviation)) / (1. + dot(lamp,lamp)*.1);
        }
      `)
      .replace('worldPosition.xz * size', 'worldPosition.xz * size * mix(vec2(1.), vec2(.68, 2.3), dawn + dusk)')
      .replace('vec3 outgoingLight = albedo;', `
        vec3 outgoingLight = albedo;
        if (dawn + dusk > 0.) {
          // At sunrise, broad calm reflections with a broken, narrow path
          // of light on the small wave facets pointing towards the sun.
          vec2 ripples = getNoise(worldPosition.xz * vec2(16., 55.)).xy;
          vec2 p = worldPosition.xz * vec2(3., 21.);
          ripples.y += .091 * sin(p.y + time * 3. + sin(p.x * 1.61 + time) * 1.18)
            + .06 * sin(p.y * 2.13 - time*2. + p.x + noise.y * 12.);
          vec3 N = normalize(vec3(noise.x * .21 + ripples.x * .61, 1., noise.y * .31 + ripples.y * .94));
          vec2 offset = N.xz * vec2(.035, .106) * min(1., 20. / distance);
          vec3 mirrored = texture2D(mirrorSampler, mirrorCoord.xy / mirrorCoord.w + offset).rgb;
          vec3 halfWay = normalize(eyeDirection + sunDirection);
          vec2 slope = (halfWay.xz - N.xz) * vec2(1.27, .56);
          float sparkle = exp(-dot(slope, slope) * 228.);
          float fresnel = .26 + .64 * pow(1. - clamp(dot(N, eyeDirection), 0., 1.), 2.);
          vec3 jade = vec3(.009, .038, .039) * (.8 + noise.y * .4);
          vec2 bedUV = worldPosition.xz * .42 + N.xz * .13;
          vec3 stones = texture2D(bed, bedUV).rgb;
          float shallows = smoothstep(.26, .56, eyeDirection.y);
          jade += stones * vec3(.66,.71,.64) * shallows;
          vec3 morning = mix(jade, mirrored * vec3(.73,.71,.59), fresnel);
          // Low sunlight grazing the surface, with small, brighter glints.
          float glow = exp(-dot(slope,slope)*18.);
          morning += vec3(.35,.16,.055) * glow;
          morning += vec3(5., 2.5, .75) * sparkle;
          vec3 twilight = vec3(.008,.013,.032) + mirrored * (fresnel + .16);
          twilight += lampGlint(lantern - worldPosition.xyz, N, eyeDirection);
          if (lit > 0.) {
            morning += lit * (lampGlint(launchLights[0] - worldPosition.xyz, N, eyeDirection)
                            + lampGlint(launchLights[1] - worldPosition.xyz, N, eyeDirection));
          }
          outgoingLight = mix(mix(albedo, morning, dawn), twilight, dusk);
        }
      `);
    object.rotation.x = -Math.PI / 2;
    object.position.set(0, 0, (RIVER_REACH.from + RIVER_REACH.to) / 2);
    object.material.uniforms.size.value = 5;
    object.material.uniforms.time.value = 24;
    return object;
  }, [normals, bed, tint, mobile, width]);
  useFrame((_, dt) => {
    const uniforms = water.material.uniforms;
    uniforms.lit.value = 1 - castingOff(clock.progress);
    uniforms.dusk.value = duskWeight(clock.progress);
    uniforms.dawn.value = dawnWeight(clock.progress);
    uniforms.sunDirection.value.copy(tint.direction);
    uniforms.waterColor.value.copy(tint.water);
    uniforms.sunColor.value.copy(tint.glint);
    if (!paused) uniforms.time.value += Math.min(dt, .05) * .22;
  });
  return <>
    <primitive object={water} onClick={tapWater} />
    {boats.map(boat => <PaperBoat key={boat.id} boat={boat} />)}
    <BoatWakes boats={boats} />
  </>;
}
