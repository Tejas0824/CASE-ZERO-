import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeCameraScrollPose, computePointerParallax, dampValue } from '../utils/scene3dMath.ts';

export type Scene3DMode = 'orbit' | 'scan' | 'deep';

interface CinematicScene3DProps {
  mode?: Scene3DMode;
  scanPulseCount?: number;
  className?: string;
}

// Pre-allocated scratch helpers outside the render loop (zero GC churn)
const _scratchMat4 = new THREE.Matrix4();
const _scratchPos = new THREE.Vector3();
const _scratchQuat = new THREE.Quaternion();
const _scratchScale = new THREE.Vector3();
const _scratchEuler = new THREE.Euler();

function detectSoftwareWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return { supported: false, isSoftwareGl: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

function createStageGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#070A12';
  ctx.fillRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // Radial studio gradient
  const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.48);
  grad.addColorStop(0, 'rgba(53, 214, 242, 0.20)');
  grad.addColorStop(0.35, 'rgba(37, 99, 235, 0.10)');
  grad.addColorStop(0.75, 'rgba(9, 11, 18, 0.03)');
  grad.addColorStop(1, 'rgba(9, 11, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine concentric calibration rings
  ctx.strokeStyle = 'rgba(53, 214, 242, 0.24)';
  ctx.lineWidth = 1.2;
  for (const radius of [56, 108, 162, 218]) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Degree tick marks
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2;
    const inner = i % 4 === 0 ? 150 : 158;
    const outer = 166;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy);
  return texture;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(2, 4, 10, 0.85)');
  grad.addColorStop(0.45, 'rgba(2, 4, 10, 0.42)');
  grad.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createParticleGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(244, 248, 255, 1)');
  grad.addColorStop(0.35, 'rgba(53, 214, 242, 0.72)');
  grad.addColorStop(0.7, 'rgba(37, 99, 235, 0.2)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildOctagonalChassisGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const outerR = 2.02;
  const innerR = 1.72;
  const sides = 8;

  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }

  const hole = new THREE.Path();
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * innerR;
    const y = Math.sin(a) * innerR;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

export function CinematicScene3D({
  mode = 'orbit',
  scanPulseCount = 0,
  className = '',
}: CinematicScene3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<Scene3DMode>(mode);
  const pulseStateRef = useRef<{ active: boolean; progress: number }>({
    active: false,
    progress: 0,
  });

  const [fallbackActive, setFallbackActive] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    if (scanPulseCount > 0) {
      pulseStateRef.current = { active: true, progress: 0 };
    }
  }, [scanPulseCount]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const { supported, isSoftwareGl } = detectSoftwareWebGL();
    if (!supported) {
      setFallbackActive(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallbackActive(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setClearColor(0x060911, 1);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060911);
    scene.fog = new THREE.FogExp2(0x060911, 0.045);

    const camera = new THREE.PerspectiveCamera(42, width / Math.max(1, height), 0.1, 120);
    const initialPose = computeCameraScrollPose(0, width < 1024);
    camera.position.set(initialPose.x, initialPose.y, initialPose.z);
    camera.lookAt(0, initialPose.lookY, 0);

    // Studio PBR environment reflection via RoomEnvironment (all devices)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Balanced 3-Point Studio Lighting + Cool/Warm Temperature Contrast
    const hemiLight = new THREE.HemisphereLight(0x4fc3f7, 0x090b12, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff3de, 2.2);
    keyLight.position.set(6, 9, 7);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 26;
      const d = 6;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const cyanRimLight = new THREE.PointLight(0x35d6f2, 16, 22, 1.8);
    cyanRimLight.position.set(-4.5, 2.6, -2.8);
    scene.add(cyanRimLight);

    const electricBlueLight = new THREE.PointLight(0x2563eb, 14, 24, 1.8);
    electricBlueLight.position.set(4.8, -1.6, 3.6);
    scene.add(electricBlueLight);

    const amberAccentLight = new THREE.PointLight(0xffb547, 7, 16, 2);
    amberAccentLight.position.set(-2.5, -2.4, 3.8);
    scene.add(amberAccentLight);

    // Track disposable resources cleanly
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      textures.push(t);
      return t;
    };

    // Shared PBR Material Library (roughness delta >= 0.25 between adjacent parts)
    const obsidianMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x101827,
        metalness: 0.42,
        roughness: 0.62,
      }),
    );
    const brushedTitaniumMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x94a3b8,
        metalness: 0.92,
        roughness: 0.22,
        clearcoat: 0.35,
      }),
    );
    const electricSteelMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x1e3a5f,
        metalness: 0.88,
        roughness: 0.18,
        emissive: 0x0b2545,
        emissiveIntensity: 0.55,
      }),
    );
    const amberBrassMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffb547,
        metalness: 0.9,
        roughness: 0.24,
        emissive: 0x5c3605,
        emissiveIntensity: 0.3,
      }),
    );
    const crystalCoreMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x35d6f2,
        metalness: 0.08,
        roughness: 0.08,
        ior: 1.68,
        thickness: 1.2,
        clearcoat: 1.0,
        transmission: isSoftwareGl ? 0 : 0.86,
        transparent: true,
        opacity: isSoftwareGl ? 0.62 : 0.96,
        emissive: 0x0e6e88,
        emissiveIntensity: 0.65,
      }),
    );
    const coreWireMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7ce8fa,
        wireframe: true,
        transparent: true,
        opacity: 0.42,
      }),
    );

    // =========================================================================
    // COMPOSITE MULTI-PART HERO ARTIFACT: ORION SPATIAL INVESTIGATION ORRERY
    // =========================================================================
    const orreryRoot = new THREE.Group();
    orreryRoot.position.set(width < 1024 ? 0 : 1.75, 0.35, 0);
    scene.add(orreryRoot);

    // Part 1: Beveled Octagonal Outer Chassis
    const chassisGeo = trackGeo(buildOctagonalChassisGeometry());
    const chassisMesh = new THREE.Mesh(chassisGeo, obsidianMat);
    chassisMesh.rotation.x = Math.PI * 0.36;
    chassisMesh.castShadow = !isSoftwareGl;
    chassisMesh.receiveShadow = true;
    orreryRoot.add(chassisMesh);

    // Part 2: Primary Brushed Titanium Equatorial Gimbal
    const outerGimbalGroup = new THREE.Group();
    const outerRingGeo = trackGeo(new THREE.TorusGeometry(1.56, 0.052, 16, 72));
    const outerRingMesh = new THREE.Mesh(outerRingGeo, brushedTitaniumMat);
    outerRingMesh.castShadow = !isSoftwareGl;
    outerGimbalGroup.add(outerRingMesh);

    // Part 3: 4 Articulated Division Sensor Pylons (SPECTRA / NEXUS / SENTINEL / PULSE)
    const pylonBodyGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.09, 0.34, 8));
    const pylonLensGeo = trackGeo(new THREE.SphereGeometry(0.055, 16, 12));
    const divisionColors = [0x35d6f2, 0xffb547, 0x8b6cff, 0x34d399];

    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2;
      const pylonGroup = new THREE.Group();
      pylonGroup.position.set(Math.cos(angle) * 1.56, Math.sin(angle) * 1.56, 0);
      pylonGroup.rotation.z = angle - Math.PI / 2;

      const body = new THREE.Mesh(pylonBodyGeo, obsidianMat);
      pylonGroup.add(body);

      const lensMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: divisionColors[i],
          emissive: divisionColors[i],
          emissiveIntensity: 1.45,
          roughness: 0.15,
          metalness: 0.2,
        }),
      );
      const lens = new THREE.Mesh(pylonLensGeo, lensMat);
      lens.position.y = 0.19;
      pylonGroup.add(lens);

      outerGimbalGroup.add(pylonGroup);
    }
    orreryRoot.add(outerGimbalGroup);

    // Part 4: Secondary Electric Steel Gyroscope Ring
    const midGimbalGroup = new THREE.Group();
    const midRingGeo = trackGeo(new THREE.TorusGeometry(1.18, 0.036, 14, 64));
    const midRingMesh = new THREE.Mesh(midRingGeo, electricSteelMat);
    midRingMesh.castShadow = !isSoftwareGl;
    midGimbalGroup.add(midRingMesh);

    // Precision brass counterbalance collars on middle gimbal
    const collarGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.14));
    for (const sign of [-1, 1]) {
      const collar = new THREE.Mesh(collarGeo, amberBrassMat);
      collar.position.set(sign * 1.18, 0, 0);
      midGimbalGroup.add(collar);
    }
    orreryRoot.add(midGimbalGroup);

    // Part 5: Tertiary Amber Azimuth Ring
    const innerRingGeo = trackGeo(new THREE.TorusGeometry(0.84, 0.022, 12, 56));
    const innerRingMesh = new THREE.Mesh(innerRingGeo, amberBrassMat);
    orreryRoot.add(innerRingMesh);

    // Part 6: Swept Optical Conduit Arcs (TubeGeometry)
    const arcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.15, 0.55, 0.35),
      new THREE.Vector3(-1.35, 1.85, -0.45),
      new THREE.Vector3(0.45, 2.05, 0.25),
      new THREE.Vector3(2.05, 0.85, -0.35),
    ]);
    const conduitGeo = trackGeo(new THREE.TubeGeometry(arcCurve, 44, 0.018, 8, false));
    const conduitMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x35d6f2,
        emissive: 0x35d6f2,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.7,
      }),
    );
    const conduitMesh = new THREE.Mesh(conduitGeo, conduitMat);
    orreryRoot.add(conduitMesh);

    // Part 7: Faceted Optical Crystal Core + Inner Wireframe Lattice
    const coreGroup = new THREE.Group();
    const crystalGeo = trackGeo(new THREE.OctahedronGeometry(0.56, 0));
    const crystalMesh = new THREE.Mesh(crystalGeo, crystalCoreMat);
    crystalMesh.castShadow = !isSoftwareGl;
    coreGroup.add(crystalMesh);

    const latticeGeo = trackGeo(new THREE.IcosahedronGeometry(0.72, 1));
    const latticeMesh = new THREE.Mesh(latticeGeo, coreWireMat);
    coreGroup.add(latticeMesh);

    const coreNucleusGeo = trackGeo(new THREE.SphereGeometry(0.16, 16, 16));
    const coreNucleusMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0xe0faff }),
    );
    coreGroup.add(new THREE.Mesh(coreNucleusGeo, coreNucleusMat));
    orreryRoot.add(coreGroup);

    // Part 8: Interactive Radial Scan Pulse Ring
    const pulseGeo = trackGeo(new THREE.RingGeometry(0.92, 1.0, 64));
    const pulseMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x35d6f2,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
    pulseMesh.rotation.x = Math.PI / 2;
    orreryRoot.add(pulseMesh);

    // Part 9: Instanced Floating Faceted Evidence Shards (28 instances)
    const shardCount = 28;
    const shardGeo = trackGeo(new THREE.OctahedronGeometry(0.11, 0));
    const shardMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        metalness: 0.78,
        roughness: 0.24,
      }),
    );
    const shardInstances = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
    shardInstances.frustumCulled = false;

    const shardData: {
      radius: number;
      angle: number;
      speed: number;
      yBase: number;
      yAmp: number;
      scale: number;
      rotSpeed: number;
    }[] = [];

    const shardPalette = [
      new THREE.Color(0x35d6f2),
      new THREE.Color(0x3b82f6),
      new THREE.Color(0x94a3b8),
      new THREE.Color(0xffb547),
      new THREE.Color(0x8b6cff),
    ];

    for (let i = 0; i < shardCount; i++) {
      const radius = 2.45 + ((i * 37) % 100) / 36;
      const angle = (i / shardCount) * Math.PI * 2;
      const speed = (i % 2 === 0 ? 1 : -1) * (0.12 + (i % 5) * 0.03);
      const yBase = ((i % 7) - 3) * 0.42;
      const yAmp = 0.14 + (i % 4) * 0.05;
      const scale = 0.75 + ((i * 17) % 10) * 0.06;
      const rotSpeed = 0.4 + (i % 6) * 0.15;
      shardData.push({ radius, angle, speed, yBase, yAmp, scale, rotSpeed });
      shardInstances.setColorAt(i, shardPalette[i % shardPalette.length]);
    }
    if (shardInstances.instanceColor) shardInstances.instanceColor.needsUpdate = true;
    orreryRoot.add(shardInstances);

    // Part 10: Grounded Architectural Calibration Stage & Soft Contact Shadow
    const floorY = -2.35;
    const gridTex = trackTex(createStageGridTexture(renderer.capabilities.getMaxAnisotropy()));
    const stageGeo = trackGeo(new THREE.CircleGeometry(7.5, 64));
    const stageMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: gridTex,
        color: 0xffffff,
        metalness: 0.3,
        roughness: 0.72,
        transparent: true,
        opacity: 0.85,
      }),
    );
    const stageMesh = new THREE.Mesh(stageGeo, stageMat);
    stageMesh.rotation.x = -Math.PI / 2;
    stageMesh.position.set(orreryRoot.position.x, floorY, 0);
    stageMesh.receiveShadow = true;
    scene.add(stageMesh);

    const shadowTex = trackTex(createContactShadowTexture());
    const contactShadowGeo = trackGeo(new THREE.CircleGeometry(2.65, 48));
    const contactShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      }),
    );
    const contactShadowMesh = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadowMesh.rotation.x = -Math.PI / 2;
    contactShadowMesh.position.set(orreryRoot.position.x, floorY + 0.025, 0);
    scene.add(contactShadowMesh);

    // Part 11: Volumetric Floating Particle Field
    const particleCount = 260;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const pColorCyan = new THREE.Color(0x35d6f2);
    const pColorBlue = new THREE.Color(0x3b82f6);
    const pColorWhite = new THREE.Color(0xdbeafe);

    for (let i = 0; i < particleCount; i++) {
      const i3 = i * 3;
      const spread = 18;
      positions[i3] = (((i * 73) % 1000) / 1000 - 0.5) * spread;
      positions[i3 + 1] = (((i * 191) % 1000) / 1000 - 0.5) * 11;
      positions[i3 + 2] = (((i * 317) % 1000) / 1000 - 0.5) * 14 - 1.5;

      const c = i % 5 === 0 ? pColorCyan : i % 3 === 0 ? pColorBlue : pColorWhite;
      colors[i3] = c.r;
      colors[i3 + 1] = c.g;
      colors[i3 + 2] = c.b;
    }

    const particlesGeo = trackGeo(new THREE.BufferGeometry());
    particlesGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    particlesGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const particleTex = trackTex(createParticleGlowTexture());
    const particlesMat = trackMat(
      new THREE.PointsMaterial({
        size: 0.14,
        map: particleTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const particles = new THREE.Points(particlesGeo, particlesMat);
    scene.add(particles);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer + Scroll state refs (zero React re-renders during motion)
    const pointer = { normX: 0, normY: 0 };
    let scrollProgress = 0;
    let currentRotX = 0;
    let currentRotY = 0;
    let currentCamX = initialPose.x;
    let currentCamY = initialPose.y;
    let currentCamZ = initialPose.z;
    let currentLookY = initialPose.lookY;
    let currentWidth = width;

    const onPointerMove = (e: PointerEvent) => {
      pointer.normX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointer.normY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    };

    const onScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      scrollProgress = window.scrollY / maxScroll;
    };

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      currentWidth = w;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      const targetOrreryX = w < 1024 ? 0 : 1.75;
      orreryRoot.position.x = targetOrreryX;
      stageMesh.position.x = targetOrreryX;
      contactShadowMesh.position.x = targetOrreryX;
    };

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setFallbackActive(true);
    };
    const onContextRestored = () => {
      setFallbackActive(false);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    let lastTimeMs = performance.now();
    let elapsed = 0;
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const updateScene = (dt: number) => {
      const activeMode = modeRef.current;
      const speedMult = prefersReducedMotion
        ? 0.15
        : activeMode === 'scan'
          ? 2.2
          : activeMode === 'deep'
            ? 0.55
            : 1.0;

      elapsed += dt * speedMult;

      // Smooth pointer parallax + scroll choreography
      const parallax = computePointerParallax(pointer.normX, pointer.normY, prefersReducedMotion);
      const scrollPose = computeCameraScrollPose(scrollProgress, currentWidth < 1024);

      const modeZOffset = activeMode === 'deep' ? -1.15 : activeMode === 'scan' ? -0.45 : 0;

      currentRotX = dampValue(currentRotX, parallax.rotX, 4.5, dt);
      currentRotY = dampValue(currentRotY, parallax.rotY, 4.5, dt);
      currentCamX = dampValue(currentCamX, scrollPose.x + parallax.camOffsetX, 3.6, dt);
      currentCamY = dampValue(currentCamY, scrollPose.y + parallax.camOffsetY, 3.6, dt);
      currentCamZ = dampValue(currentCamZ, scrollPose.z + modeZOffset, 3.6, dt);
      currentLookY = dampValue(currentLookY, scrollPose.lookY, 3.6, dt);

      camera.position.set(currentCamX, currentCamY, currentCamZ);
      camera.lookAt(orreryRoot.position.x * 0.45, currentLookY, 0);

      // Float & orient composite ORION Orrery
      orreryRoot.position.y = 0.35 + Math.sin(elapsed * 0.85) * 0.14;
      orreryRoot.rotation.x = currentRotX;
      orreryRoot.rotation.y = currentRotY + elapsed * 0.14;

      outerGimbalGroup.rotation.z = elapsed * 0.28;
      outerGimbalGroup.rotation.x = Math.sin(elapsed * 0.35) * 0.35;

      midGimbalGroup.rotation.y = -elapsed * 0.52;
      midGimbalGroup.rotation.x = Math.PI * 0.25 + Math.cos(elapsed * 0.4) * 0.3;

      innerRingMesh.rotation.x = elapsed * 0.85;
      innerRingMesh.rotation.y = elapsed * 0.42;

      coreGroup.rotation.y = -elapsed * 0.65;
      coreGroup.rotation.z = Math.sin(elapsed * 0.6) * 0.25;
      const corePulseScale = 1 + Math.sin(elapsed * 2.1) * 0.04;
      coreGroup.scale.setScalar(corePulseScale);

      conduitMesh.rotation.y = -elapsed * 0.2;

      // Update instanced floating evidence shards (zero allocations)
      for (let i = 0; i < shardCount; i++) {
        const s = shardData[i];
        const a = s.angle + elapsed * s.speed;
        _scratchPos.set(
          Math.cos(a) * s.radius,
          s.yBase + Math.sin(elapsed * 1.1 + i) * s.yAmp,
          Math.sin(a) * s.radius,
        );
        _scratchEuler.set(elapsed * s.rotSpeed, elapsed * s.rotSpeed * 0.7, i * 0.3);
        _scratchQuat.setFromEuler(_scratchEuler);
        _scratchScale.setScalar(s.scale);
        _scratchMat4.compose(_scratchPos, _scratchQuat, _scratchScale);
        shardInstances.setMatrixAt(i, _scratchMat4);
      }
      shardInstances.instanceMatrix.needsUpdate = true;

      // Subtle particle drift
      particles.rotation.y = elapsed * 0.035 + currentRotY * 0.12;
      particles.rotation.x = currentRotX * 0.08;

      // Interactive radial scan pulse animation
      if (pulseStateRef.current.active) {
        pulseStateRef.current.progress += dt * 1.15;
        const p = pulseStateRef.current.progress;
        if (p >= 1) {
          pulseStateRef.current.active = false;
          pulseMat.opacity = 0;
        } else {
          const eased = 1 - Math.pow(1 - p, 3);
          pulseMesh.scale.setScalar(0.8 + eased * 4.4);
          pulseMat.opacity = (1 - p) * 0.85;
        }
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.06, Math.max(0.001, (now - lastTimeMs) / 1000));
      lastTimeMs = now;
      updateScene(dt);
      renderer.render(scene, camera);

      if (prefersReducedMotion) return;
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    // Draw initial frame immediately and begin paced loop
    updateScene(0.016);
    renderer.render(scene, camera);
    if (!prefersReducedMotion) {
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envTarget.dispose();
      renderer.dispose();
    };
  }, []);

  if (fallbackActive) {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none ${className}`}
        style={{
          background:
            'radial-gradient(circle at 72% 38%, rgba(53, 214, 242, 0.22), rgba(37, 99, 235, 0.12) 32%, rgba(6, 9, 17, 1) 70%)',
        }}
      />
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="cinematic-3d-canvas"
      aria-hidden="true"
      className={`pointer-events-none ${className}`}
    />
  );
}
