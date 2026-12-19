import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  createStreetPoleRig,
  createStreetTargetGroup,
  updateStreetPoleRig,
  type PoleVisualRefs,
} from '../three/proceduralModels';
import {
  createAsphaltTexture,
  createContactShadowTexture,
  createSidewalkTexture,
} from '../three/textures';

interface StreetPanoramaCanvasProps {
  /** Optional warm/cool preview tint for the hero luminaire */
  colorHex?: string;
}

function disposeHierarchy(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat && typeof mat.dispose === 'function') {
      mat.dispose();
    }
  });
}

export function StreetPanoramaCanvas({
  colorHex = '#ffcb74',
}: StreetPanoramaCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070a13);
    scene.fog = new THREE.FogExp2(0x070a13, 0.022);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.25, 220);
    // Start framed with the hero street light & volumetric beam centered-right
    camera.position.set(11.5, 5.2, 13.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0.2, 2.7, 0.4);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.minDistance = 8;
    controls.maxDistance = 30;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.autoRotate = !prefersReducedMotion;
    controls.autoRotateSpeed = 0.42;
    controls.update();

    // Pause auto-rotate briefly while user drags, resume gracefully after
    let resumeTimer: number | null = null;
    const handleControlStart = () => {
      controls.autoRotate = false;
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
        resumeTimer = null;
      }
    };
    const handleControlEnd = () => {
      if (prefersReducedMotion) return;
      resumeTimer = window.setTimeout(() => {
        controls.autoRotate = true;
      }, 4000);
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('end', handleControlEnd);

    // Night sky atmosphere: cool moonlight + soft dark blue horizon bounce
    const hemiLight = new THREE.HemisphereLight(0x3a5485, 0x0b1120, 0.72);
    scene.add(hemiLight);

    const moonLight = new THREE.DirectionalLight(0x7ca2dc, 0.65);
    moonLight.position.set(-18, 22, -16);
    scene.add(moonLight);

    // Hero warm night textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const asphaltTex = createAsphaltTexture(maxAniso);
    asphaltTex.wrapS = THREE.RepeatWrapping;
    asphaltTex.wrapT = THREE.RepeatWrapping;
    asphaltTex.repeat.set(14, 2.6);

    const sidewalkTex = createSidewalkTexture(maxAniso);
    sidewalkTex.wrapS = THREE.RepeatWrapping;
    sidewalkTex.wrapT = THREE.RepeatWrapping;
    sidewalkTex.repeat.set(22, 1.4);

    const contactShadowTex = createContactShadowTexture();

    // Outer ground apron extending smoothly into fog
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({
        color: 0x0b101b,
        roughness: 0.96,
        metalness: 0.04,
      }),
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.02;
    outerGround.receiveShadow = true;
    scene.add(outerGround);

    // Street roadway asphalt
    const roadMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 9.2),
      new THREE.MeshStandardMaterial({
        map: asphaltTex,
        color: 0x8d97a8,
        roughness: 0.62,
        metalness: 0.14,
      }),
    );
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);

    // Crisp white edge lines + dashed yellow centerline
    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ef,
      roughness: 0.65,
      metalness: 0.05,
    });
    for (const side of [-1, 1]) {
      const edgeLine = new THREE.Mesh(new THREE.PlaneGeometry(160, 0.14), edgeMat);
      edgeLine.rotation.x = -Math.PI / 2;
      edgeLine.position.set(0, 0.012, side * 4.25);
      edgeLine.receiveShadow = true;
      scene.add(edgeLine);
    }

    const dashMat = new THREE.MeshStandardMaterial({
      color: 0xe6b43c,
      roughness: 0.58,
      metalness: 0.05,
    });
    for (let x = -72; x <= 72; x += 5.5) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.15), dashMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, 0.012, 0);
      dash.receiveShadow = true;
      scene.add(dash);
    }

    // Raised sidewalks & slate curbs along both sides of the street
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkTex,
      color: 0x8c96a6,
      roughness: 0.85,
      metalness: 0.04,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.82,
      metalness: 0.08,
    });
    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(160, 0.14, 0.24), curbMat);
      curb.position.set(0, 0.07, side * 4.72);
      curb.receiveShadow = true;
      scene.add(curb);

      const walk = new THREE.Mesh(new THREE.BoxGeometry(160, 0.12, 4.2), sidewalkMat);
      walk.position.set(0, 0.06, side * 6.94);
      walk.receiveShadow = true;
      scene.add(walk);
    }

    // Hero Street Light Pole (exact procedural rig from the simulator)
    const poleRigs: PoleVisualRefs[] = [];
    const heroRig = createStreetPoleRig('panorama-hero');
    heroRig.root.position.set(0, 0, -3.55);
    updateStreetPoleRig(
      heroRig,
      7.8,
      20,
      0,
      46,
      22000,
      colorHex,
      true,
      false,
      true,
      0,
      -3.55,
      0,
      undefined,
      '',
      0,
    );
    scene.add(heroRig.root);
    poleRigs.push(heroRig);

    // Real shadow-casting spotlight matching the hero luminaire optical center
    const heroSpot = new THREE.SpotLight(colorHex, 240, 44, THREE.MathUtils.degToRad(48), 0.52, 1.55);
    heroSpot.position.set(0, 7.75, -3.55);
    heroSpot.target.position.set(0, 0, 1.0);
    heroSpot.castShadow = true;
    heroSpot.shadow.mapSize.set(1024, 1024);
    heroSpot.shadow.camera.near = 0.8;
    heroSpot.shadow.camera.far = 36;
    heroSpot.shadow.bias = -0.0005;
    scene.add(heroSpot);
    scene.add(heroSpot.target);

    // Warm local fill directly beneath the luminaire
    const heroFill = new THREE.PointLight(colorHex, 22, 18, 1.8);
    heroFill.position.set(0, 6.2, -3.1);
    scene.add(heroFill);

    // Companion street lights fading into the 360° street corridor
    const companionCoords: ReadonlyArray<[number, number, number]> = [
      [-24, -3.55, 0],
      [24, -3.55, 0],
      [-12, 3.55, 180],
      [12, 3.55, 180],
      [36, 3.55, 180],
      [-36, 3.55, 180],
    ];
    companionCoords.forEach(([px, pz, yawDeg], i) => {
      const rig = createStreetPoleRig(`panorama-comp-${i}`);
      rig.root.position.set(px, 0, pz);
      updateStreetPoleRig(
        rig,
        7.8,
        20,
        yawDeg,
        46,
        15000,
        '#f5bd6c',
        true,
        false,
        true,
        px,
        pz,
        0,
        undefined,
        '',
        yawDeg,
      );
      scene.add(rig.root);
      poleRigs.push(rig);

      const softPool = new THREE.PointLight('#f5bd6c', 36, 22, 1.75);
      softPool.position.set(px, 6.0, pz + (pz < 0 ? 1.4 : -1.4));
      scene.add(softPool);
    });

    // Grounded street props inside & around the light pool
    const sedan = createStreetTargetGroup('p-sedan', 'sedan', contactShadowTex, maxAniso, '#284567');
    sedan.position.set(-2.9, 0, 2.1);
    sedan.rotation.y = Math.PI * 0.015;
    scene.add(sedan);

    const ped = createStreetTargetGroup('p-ped', 'pedestrian', contactShadowTex, maxAniso, '#c26d38');
    ped.position.set(2.2, 0.12, -5.2);
    ped.rotation.y = -0.7;
    scene.add(ped);

    const bench = createStreetTargetGroup('p-bench', 'bench', contactShadowTex, maxAniso);
    bench.position.set(-3.2, 0.12, -5.6);
    bench.rotation.y = 0;
    scene.add(bench);

    const treeSpots: ReadonlyArray<[number, number, number]> = [
      [-8.5, -6.2, 0.3],
      [7.8, -6.1, 1.8],
      [-15.5, 6.2, 0.9],
      [14.2, 6.3, 2.4],
      [27.5, -6.2, 0.5],
      [-26.5, 6.2, 1.2],
    ];
    treeSpots.forEach(([tx, tz, rot], idx) => {
      const tree = createStreetTargetGroup(`p-tree-${idx}`, 'tree', contactShadowTex, maxAniso);
      tree.position.set(tx, 0.12, tz);
      tree.rotation.y = rot;
      scene.add(tree);
    });

    // Ambient distant city buildings around all 360 degrees
    const bldgMat = new THREE.MeshStandardMaterial({
      color: 0x101726,
      roughness: 0.88,
      metalness: 0.16,
    });
    const litWinMat = new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xffc966,
      emissiveIntensity: 0.72,
      roughness: 0.3,
    });
    const buildingRing: ReadonlyArray<[number, number, number, number, number]> = [
      [-24, -18, 12, 14, 9],
      [-9, -20, 14, 19, 10],
      [8, -21, 11, 24, 9],
      [24, -19, 13, 16, 10],
      [42, -19, 14, 21, 11],
      [-42, -19, 13, 18, 10],
      [-26, 20, 13, 17, 10],
      [-10, 22, 12, 22, 9],
      [8, 21, 14, 15, 10],
      [26, 20, 12, 25, 10],
      [44, 21, 13, 18, 10],
      [-44, 20, 14, 16, 11],
    ];
    buildingRing.forEach(([bx, bz, bw, bh, bd], idx) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bldgMat);
      box.position.set(bx, bh * 0.5, bz);
      box.receiveShadow = true;
      scene.add(box);

      // Minimal scattered lit window accents for realistic night skyline depth
      const cols = Math.max(2, Math.floor(bw / 3.4));
      const rows = Math.max(2, Math.floor(bh / 4.2));
      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const seed = Math.sin(idx * 31.7 + r * 12.3 + c * 7.1) * 43758.5453;
          if (seed - Math.floor(seed) < 0.72) continue;
          const win = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.25), litWinMat);
          const faceZ = bz < 0 ? bd * 0.5 + 0.03 : -bd * 0.5 - 0.03;
          win.position.set(
            bx - bw * 0.34 + c * ((bw * 0.68) / Math.max(1, cols - 1)),
            r * 3.4 + 1.6,
            bz + faceZ,
          );
          if (bz > 0) win.rotation.y = Math.PI;
          scene.add(win);
        }
      }
    });

    // Subtle night starfield dome for full panoramic upward gaze
    const starCount = 420;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.42;
      const r = 95;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = 10 + r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xdbeafe,
        size: 0.42,
        transparent: true,
        opacity: 0.58,
        sizeAttenuation: true,
      }),
    );
    scene.add(stars);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('end', handleControlEnd);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      poleRigs.forEach((rig) => rig.shieldTex.dispose());
      asphaltTex.dispose();
      sidewalkTex.dispose();
      contactShadowTex.dispose();
      disposeHierarchy(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [colorHex]);

  if (contextLost) {
    return (
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_65%_28%,rgba(245,158,11,0.28)_0%,rgba(15,23,42,0.85)_42%,#07090E_100%)]"
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
      aria-label="Interactive 3D street light panorama"
    />
  );
}
