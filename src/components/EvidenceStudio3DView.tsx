import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  RotateCcw,
  Pause,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ARTIFACT_CATALOG,
  CAMERA_PRESETS,
  FINISH_PRESETS,
  LIGHTING_PRESETS,
  clampExplodeAmount,
  computeExplodePosition,
  dampScalar,
  getCameraPreset,
  getFinishPreset,
  getLightingPreset,
  type ArtifactId,
  type CameraPresetId,
  type FinishId,
  type LightingPresetId,
} from '../utils/studio3dPresets.ts';

interface ExplodablePart {
  object: THREE.Object3D;
  basePos: [number, number, number];
  explodeVec: [number, number, number];
}

interface ArtifactRig {
  root: THREE.Group;
  parts: ExplodablePart[];
  primaryMaterials: THREE.MeshStandardMaterial[];
  accentMaterials: THREE.MeshStandardMaterial[];
  matteMaterials: THREE.MeshStandardMaterial[];
  tick?: (elapsed: number, dt: number) => void;
}

function isSoftwareGl(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const raw = ext
    ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER);
  return /SwiftShader|llvmpipe|Software|Basic Render/i.test(String(raw ?? ''));
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const shade = 112 + Math.floor(((Math.sin(y * 1.7) + Math.cos(y * 0.43)) * 0.5 + 0.5) * 32);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createKnurlTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#404040';
  ctx.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 6) {
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = '#202020';
    ctx.fillRect(x + 3, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  return tex;
}

function createWatchDialTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const cx = 256;
  const cy = 256;

  // Radial slate sunburst dial
  const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 248);
  grad.addColorStop(0, '#1e283b');
  grad.addColorStop(0.7, '#0f1624');
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Minute track
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2;
    const isHour = i % 5 === 0;
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = isHour ? '#e8eef8' : 'rgba(180, 198, 224, 0.45)';
    ctx.fillRect(isHour ? -3 : -1, -226, isHour ? 6 : 2, isHour ? 26 : 10);
    ctx.restore();
  }
  ctx.restore();

  // Inner telemetry ring
  ctx.strokeStyle = 'rgba(53, 214, 242, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 152, 0, Math.PI * 2);
  ctx.stroke();

  // Typography
  ctx.fillStyle = '#dce6f5';
  ctx.font = '600 22px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CASE ZERO', cx, 174);

  ctx.fillStyle = '#35d6f2';
  ctx.font = '500 14px ui-monospace, monospace';
  ctx.fillText('CHRONO · 0001', cx, 350);

  // Subtle date window at 3 o'clock
  ctx.fillStyle = '#070a10';
  ctx.strokeStyle = '#9aa8ba';
  ctx.lineWidth = 2;
  ctx.fillRect(344, 240, 44, 32);
  ctx.strokeRect(344, 240, 44, 32);
  ctx.fillStyle = '#f4f5f7';
  ctx.font = '600 18px ui-monospace, monospace';
  ctx.fillText('14', 366, 262);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.center.set(0.5, 0.5);
  tex.rotation = Math.PI / 2;
  return tex;
}

function createApertureScaleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#141923';
  ctx.fillRect(0, 0, 512, 96);

  ctx.fillStyle = '#dce6f5';
  ctx.font = '600 22px ui-monospace, monospace';
  ctx.textAlign = 'center';
  const stops = ['1.4', '2', '2.8', '4', '5.6', '8', '11', '16'];
  stops.forEach((label, idx) => {
    const x = 36 + idx * 62;
    ctx.fillText(label, x, 56);
    ctx.fillStyle = '#35d6f2';
    ctx.fillRect(x - 1, 68, 2, 12);
    ctx.fillStyle = '#dce6f5';
  });

  // Red alignment index dot
  ctx.fillStyle = '#ff4d5e';
  ctx.beginPath();
  ctx.arc(482, 48, 7, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function createMaterialsForFinish(
  finishId: FinishId,
  brushedTex: THREE.CanvasTexture,
  knurlTex: THREE.CanvasTexture,
) {
  const f = getFinishPreset(finishId);
  const primary = new THREE.MeshStandardMaterial({
    color: f.primaryHex,
    metalness: f.primaryMetalness,
    roughness: f.primaryRoughness,
    bumpMap: brushedTex,
    bumpScale: 0.008,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: f.accentHex,
    metalness: f.accentMetalness,
    roughness: f.accentRoughness,
  });
  const matte = new THREE.MeshStandardMaterial({
    color: f.matteHex,
    metalness: 0.14,
    roughness: f.matteRoughness,
    bumpMap: knurlTex,
    bumpScale: 0.015,
  });
  const matteSmooth = new THREE.MeshStandardMaterial({
    color: f.matteHex,
    metalness: 0.18,
    roughness: Math.min(0.92, f.matteRoughness + 0.08),
  });
  return { primary, accent, matte, matteSmooth };
}

function registerPart(
  parts: ExplodablePart[],
  parent: THREE.Object3D,
  obj: THREE.Object3D,
  basePos: [number, number, number],
  explodeVec: [number, number, number],
) {
  obj.position.set(basePos[0], basePos[1], basePos[2]);
  parent.add(obj);
  parts.push({ object: obj, basePos, explodeVec });
}

function buildWatchArtifact(
  finishId: FinishId,
  brushedTex: THREE.CanvasTexture,
  knurlTex: THREE.CanvasTexture,
  dialTex: THREE.CanvasTexture,
): ArtifactRig {
  const root = new THREE.Group();
  const parts: ExplodablePart[] = [];
  const { primary, accent, matte, matteSmooth } = createMaterialsForFinish(
    finishId,
    brushedTex,
    knurlTex,
  );

  // 1. Matte display cushion / stand resting squarely at y = 0
  const cushionGeo = new THREE.CylinderGeometry(0.68, 0.78, 0.24, 40);
  const cushion = new THREE.Mesh(cushionGeo, matteSmooth);
  cushion.castShadow = true;
  cushion.receiveShadow = true;
  registerPart(parts, root, cushion, [0, 0.12, 0], [0, -0.1, 0]);

  // Tilted watch assembly container so dial faces hero 3/4 camera cleanly
  const tiltFrame = new THREE.Group();
  tiltFrame.position.set(0, 0.92, 0);
  tiltFrame.rotation.x = -0.34;
  root.add(tiltFrame);

  // 2. Rear engraved caseback
  const caseback = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.66, 0.08, 48), primary);
  caseback.rotation.x = Math.PI / 2;
  caseback.castShadow = true;
  registerPart(parts, tiltFrame, caseback, [0, 0, -0.16], [0, 0, -0.78]);

  // 3. Machined mid-case body
  const midCase = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.2, 48), primary);
  midCase.rotation.x = Math.PI / 2;
  midCase.castShadow = true;
  midCase.receiveShadow = true;
  registerPart(parts, tiltFrame, midCase, [0, 0, -0.02], [0, 0, -0.12]);

  // 4. Sculpted beveled lugs (4x ExtrudeGeometry)
  const lugShape = new THREE.Shape();
  lugShape.moveTo(-0.08, 0);
  lugShape.lineTo(0.08, 0);
  lugShape.lineTo(0.055, 0.34);
  lugShape.lineTo(-0.055, 0.34);
  lugShape.closePath();
  const lugGeo = new THREE.ExtrudeGeometry(lugShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  lugGeo.center();

  const lugGroup = new THREE.Group();
  const lugCoords: Array<[number, number, number]> = [
    [-0.4, 0.74, 0],
    [0.4, 0.74, 0],
    [-0.4, -0.74, Math.PI],
    [0.4, -0.74, Math.PI],
  ];
  lugCoords.forEach(([x, y, rz]) => {
    const lug = new THREE.Mesh(lugGeo, primary);
    lug.position.set(x, y, -0.03);
    lug.rotation.z = rz;
    lug.castShadow = true;
    lugGroup.add(lug);
  });
  registerPart(parts, tiltFrame, lugGroup, [0, 0, 0], [0, 0, -0.32]);

  // 5. Dial face with high-res procedural CanvasTexture
  const dialMat = new THREE.MeshStandardMaterial({
    map: dialTex,
    roughness: 0.42,
    metalness: 0.25,
  });
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.03, 48), dialMat);
  dial.rotation.x = Math.PI / 2;
  registerPart(parts, tiltFrame, dial, [0, 0, 0.09], [0, 0, 0.22]);

  // 6. Hands assembly (live ticking second hand!)
  const handsGroup = new THREE.Group();
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.34, 0.014), primary);
  hourHand.position.set(-0.08, 0.11, 0);
  hourHand.rotation.z = 0.65;
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.48, 0.014), primary);
  minHand.position.set(0.11, 0.17, 0.018);
  minHand.rotation.z = -0.58;
  const secondPivot = new THREE.Group();
  secondPivot.position.set(0, 0, 0.036);
  const secHand = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.56, 0.01), accent);
  secHand.position.set(0, 0.18, 0);
  secondPivot.add(secHand);
  const pinion = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 20), accent);
  pinion.rotation.x = Math.PI / 2;
  handsGroup.add(hourHand, minHand, secondPivot, pinion);
  registerPart(parts, tiltFrame, handsGroup, [0, 0, 0.12], [0, 0, 0.52]);

  // 7. Chamfered Lathe Bezel
  const bezelPts = [
    new THREE.Vector2(0.65, 0),
    new THREE.Vector2(0.77, 0),
    new THREE.Vector2(0.77, 0.06),
    new THREE.Vector2(0.71, 0.13),
    new THREE.Vector2(0.65, 0.11),
  ];
  const bezel = new THREE.Mesh(new THREE.LatheGeometry(bezelPts, 48), primary);
  bezel.rotation.x = Math.PI / 2;
  bezel.castShadow = true;
  registerPart(parts, tiltFrame, bezel, [0, 0, 0.08], [0, 0, 0.78]);

  // 8. Domed Sapphire Crystal
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6f6ff,
    roughness: 0.06,
    metalness: 0.02,
    transmission: 0.82,
    transparent: true,
    opacity: 0.42,
    ior: 1.52,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const crystal = new THREE.Mesh(
    new THREE.SphereGeometry(0.66, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.24),
    crystalMat,
  );
  crystal.rotation.x = Math.PI / 2;
  registerPart(parts, tiltFrame, crystal, [0, 0, -0.4], [0, 0, 1.08]);

  // 9. Knurled Crown at 3 o'clock
  const crownGroup = new THREE.Group();
  const crownBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 24), matte);
  crownBarrel.rotation.z = Math.PI / 2;
  const crownCap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.04, 24), accent);
  crownCap.rotation.z = Math.PI / 2;
  crownCap.position.x = 0.09;
  crownGroup.add(crownBarrel, crownCap);
  registerPart(parts, tiltFrame, crownGroup, [0.83, 0, -0.02], [0.58, 0, 0]);

  // 10 & 11. Articulated Upper & Lower Steel Bracelet Links
  const makeStrapHalf = (dir: 1 | -1) => {
    const g = new THREE.Group();
    const linkGeo = new THREE.BoxGeometry(0.62, 0.18, 0.075);
    const centerLinkGeo = new THREE.BoxGeometry(0.24, 0.17, 0.088);
    for (let i = 0; i < 4; i++) {
      const link = new THREE.Mesh(linkGeo, i % 2 === 0 ? primary : matteSmooth);
      const centerLink = new THREE.Mesh(centerLinkGeo, primary);
      const y = dir * (0.9 + i * 0.2);
      const z = -0.06 - i * i * 0.055;
      link.position.set(0, y, z);
      link.rotation.x = dir * (0.18 + i * 0.22);
      link.castShadow = true;
      centerLink.position.copy(link.position);
      centerLink.rotation.copy(link.rotation);
      g.add(link, centerLink);
    }
    return g;
  };

  registerPart(parts, tiltFrame, makeStrapHalf(1), [0, 0, 0], [0, 0.62, -0.25]);
  registerPart(parts, tiltFrame, makeStrapHalf(-1), [0, 0, 0], [0, -0.62, -0.25]);

  return {
    root,
    parts,
    primaryMaterials: [primary],
    accentMaterials: [accent],
    matteMaterials: [matte, matteSmooth],
    tick: (elapsed) => {
      secondPivot.rotation.z = -elapsed * 0.65;
    },
  };
}

function buildLensArtifact(
  finishId: FinishId,
  brushedTex: THREE.CanvasTexture,
  knurlTex: THREE.CanvasTexture,
  apertureTex: THREE.CanvasTexture,
): ArtifactRig {
  const root = new THREE.Group();
  const parts: ExplodablePart[] = [];
  const { primary, accent, matte, matteSmooth } = createMaterialsForFinish(
    finishId,
    brushedTex,
    knurlTex,
  );

  // Brass bayonet base material (distinct metal contrast)
  const brassBayonet = new THREE.MeshStandardMaterial({
    color: 0xc9a366,
    metalness: 0.92,
    roughness: 0.24,
  });

  // 1. Rear Bayonet Mount resting at y = 0
  const mountPts = [
    new THREE.Vector2(0.46, 0),
    new THREE.Vector2(0.68, 0),
    new THREE.Vector2(0.7, 0.08),
    new THREE.Vector2(0.65, 0.14),
    new THREE.Vector2(0.5, 0.14),
  ];
  const mount = new THREE.Mesh(new THREE.LatheGeometry(mountPts, 48), brassBayonet);
  mount.castShadow = true;
  mount.receiveShadow = true;
  registerPart(parts, root, mount, [0, 0, 0], [0, -0.15, 0]);

  // 2. Lower Barrel Housing
  const lowerPts = [
    new THREE.Vector2(0.66, 0),
    new THREE.Vector2(0.76, 0.04),
    new THREE.Vector2(0.78, 0.42),
    new THREE.Vector2(0.74, 0.46),
  ];
  const lowerBarrel = new THREE.Mesh(new THREE.LatheGeometry(lowerPts, 48), matteSmooth);
  lowerBarrel.castShadow = true;
  registerPart(parts, root, lowerBarrel, [0, 0.14, 0], [0, 0.02, 0]);

  // 3. Aperture Indicator Ring (CanvasTexture f-stops)
  const apertureMat = new THREE.MeshStandardMaterial({
    map: apertureTex,
    roughness: 0.48,
    metalness: 0.3,
  });
  const apertureRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.79, 0.79, 0.2, 48, 1, true),
    apertureMat,
  );
  registerPart(parts, root, apertureRing, [0, 0.66, 0], [0, 0.22, 0]);

  // 4. Knurled Focus Ring (high-contrast textured elastomer)
  const focusRing = new THREE.Mesh(new THREE.CylinderGeometry(0.83, 0.83, 0.44, 52), matte);
  focusRing.castShadow = true;
  registerPart(parts, root, focusRing, [0, 0.98, 0], [0, 0.48, 0]);

  // 5. Machined Accent Trim Collar
  const accentCollar = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.028, 14, 48), accent);
  accentCollar.rotation.x = Math.PI / 2;
  registerPart(parts, root, accentCollar, [0, 1.24, 0], [0, 0.68, 0]);

  // 6. Upper Stepped Barrel
  const upperBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.77, 0.8, 0.28, 48), primary);
  upperBarrel.castShadow = true;
  registerPart(parts, root, upperBarrel, [0, 1.38, 0], [0, 0.84, 0]);

  // 7. Internal Aperture Iris Ring (revealed when exploded!)
  const irisGroup = new THREE.Group();
  const bladeGeo = new THREE.BoxGeometry(0.28, 0.015, 0.14);
  for (let i = 0; i < 8; i++) {
    const blade = new THREE.Mesh(bladeGeo, matteSmooth);
    const a = (i / 8) * Math.PI * 2;
    blade.position.set(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
    blade.rotation.y = -a + 0.55;
    irisGroup.add(blade);
  }
  registerPart(parts, root, irisGroup, [0, 1.05, 0], [0, 0.62, 0]);

  // 8. Multi-coated Front Optical Glass Element
  const opticMat = new THREE.MeshPhysicalMaterial({
    color: 0x3082c8,
    roughness: 0.04,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.96,
    transparent: true,
    opacity: 0.86,
  });
  const optic = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.3),
    opticMat,
  );
  registerPart(parts, root, optic, [0, 0.96, 0], [0, 1.18, 0]);

  // 9. Filter Thread Bezel
  const filterRing = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.042, 16, 48), primary);
  filterRing.rotation.x = Math.PI / 2;
  registerPart(parts, root, filterRing, [0, 1.53, 0], [0, 1.34, 0]);

  // 10. Sculpted Matte Lens Hood
  const hoodPts = [
    new THREE.Vector2(0.74, 0),
    new THREE.Vector2(0.84, 0.32),
    new THREE.Vector2(0.81, 0.34),
    new THREE.Vector2(0.71, 0.04),
  ];
  const hood = new THREE.Mesh(new THREE.LatheGeometry(hoodPts, 48), matteSmooth);
  hood.castShadow = true;
  registerPart(parts, root, hood, [0, 1.54, 0], [0, 1.72, 0]);

  return {
    root,
    parts,
    primaryMaterials: [primary],
    accentMaterials: [accent],
    matteMaterials: [matte, matteSmooth],
    tick: (elapsed) => {
      irisGroup.rotation.y = Math.sin(elapsed * 0.9) * 0.14;
    },
  };
}

function buildScannerArtifact(
  finishId: FinishId,
  brushedTex: THREE.CanvasTexture,
  knurlTex: THREE.CanvasTexture,
): ArtifactRig {
  const root = new THREE.Group();
  const parts: ExplodablePart[] = [];
  const { primary, accent, matte, matteSmooth } = createMaterialsForFinish(
    finishId,
    brushedTex,
    knurlTex,
  );

  // 1. Tri-leg beveled stabilizer base resting squarely on y = 0
  const baseGroup = new THREE.Group();
  const legShape = new THREE.Shape();
  legShape.moveTo(0, 0);
  legShape.lineTo(0.85, 0);
  legShape.lineTo(0.78, 0.14);
  legShape.lineTo(0.18, 0.32);
  legShape.lineTo(0, 0.32);
  legShape.closePath();
  const legGeo = new THREE.ExtrudeGeometry(legShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.Mesh(legGeo, primary);
    leg.rotation.y = (i * Math.PI * 2) / 3;
    leg.position.y = 0.02;
    leg.castShadow = true;
    leg.receiveShadow = true;
    baseGroup.add(leg);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.28, 24), matteSmooth);
  hub.position.y = 0.14;
  baseGroup.add(hub);
  registerPart(parts, root, baseGroup, [0, 0, 0], [0, -0.14, 0]);

  // 2. Faceted Octagonal Sensor Core
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.52, 8), matteSmooth);
  core.castShadow = true;
  registerPart(parts, root, core, [0, 0.56, 0], [0, 0.18, 0]);

  // 3. Machined Heat-Sink Collar (12 instanced cooling fins)
  const finGroup = new THREE.Group();
  const finGeo = new THREE.BoxGeometry(0.14, 0.34, 0.04);
  const finMesh = new THREE.InstancedMesh(finGeo, primary, 12);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 0.64, 0, Math.sin(a) * 0.64);
    dummy.rotation.set(0, -a, 0);
    dummy.updateMatrix();
    finMesh.setMatrixAt(i, dummy.matrix);
  }
  finMesh.instanceMatrix.needsUpdate = true;
  finMesh.castShadow = true;
  finGroup.add(finMesh);
  registerPart(parts, root, finGroup, [0, 0.56, 0], [0, 0.45, 0]);

  // 4 & 5. Dual Counter-Rotating Gyro Calibration Rings
  const outerGyro = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.032, 16, 64), primary);
  outerGyro.castShadow = true;
  registerPart(parts, root, outerGyro, [0, 1.05, 0], [0, 0.68, 0]);

  const innerGyro = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.024, 14, 56), accent);
  registerPart(parts, root, innerGyro, [0, 1.05, 0], [0, 0.94, 0]);

  // 6. Central Optical Spectrometer Sphere
  const opticCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 32, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0x35d6f2,
      emissive: 0x16557a,
      emissiveIntensity: 0.7,
      roughness: 0.12,
      metalness: 0.25,
      clearcoat: 1.0,
    }),
  );
  registerPart(parts, root, opticCore, [0, 1.05, 0], [0, 0.52, 0]);

  // 7. Upper Telemetry Cap & Mast
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.46, 0.22, 16), primary);
  cap.castShadow = true;
  registerPart(parts, root, cap, [0, 1.54, 0], [0, 1.32, 0]);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.44, 16), accent);
  registerPart(parts, root, mast, [0, 1.84, 0], [0, 1.66, 0]);

  return {
    root,
    parts,
    primaryMaterials: [primary],
    accentMaterials: [accent],
    matteMaterials: [matte, matteSmooth],
    tick: (elapsed) => {
      outerGyro.rotation.x = 0.55 + Math.sin(elapsed * 0.7) * 0.28;
      outerGyro.rotation.y = elapsed * 0.42;
      innerGyro.rotation.x = -0.45 + Math.cos(elapsed * 0.9) * 0.35;
      innerGyro.rotation.z = -elapsed * 0.62;
    },
  };
}

function disposeObjectTree(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.InstancedMesh) {
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => m.dispose());
    }
  });
}

export function EvidenceStudio3DView() {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [activeArtifact, setActiveArtifact] = useState<ArtifactId>('watch');
  const [finishId, setFinishId] = useState<FinishId>('titanium');
  const [lightingId, setLightingId] = useState<LightingPresetId>('lab');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('hero');
  const [explodeTarget, setExplodeTarget] = useState<number>(0);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [dockOpen, setDockOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true,
  );
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);

  // Refs synced to animation loop so WebGL never tears down on UI control changes
  const artifactRef = useRef<ArtifactId>(activeArtifact);
  const finishRef = useRef<FinishId>(finishId);
  const lightingRef = useRef<LightingPresetId>(lightingId);
  const explodeTargetRef = useRef<number>(explodeTarget);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(3.2, 2.35, 3.85),
    target: new THREE.Vector3(0, 0.72, 0),
  });

  // Callback refs for imperative scene updates without remounting WebGL
  const swapArtifactFnRef = useRef<((id: ArtifactId, fId: FinishId) => void) | null>(null);
  const applyFinishFnRef = useRef<((fId: FinishId) => void) | null>(null);
  const applyLightingFnRef = useRef<((lId: LightingPresetId) => void) | null>(null);

  useEffect(() => {
    artifactRef.current = activeArtifact;
    swapArtifactFnRef.current?.(activeArtifact, finishRef.current);
  }, [activeArtifact]);

  useEffect(() => {
    finishRef.current = finishId;
    applyFinishFnRef.current?.(finishId);
  }, [finishId]);

  useEffect(() => {
    lightingRef.current = lightingId;
    applyLightingFnRef.current?.(lightingId);
  }, [lightingId]);

  useEffect(() => {
    explodeTargetRef.current = clampExplodeAmount(explodeTarget);
  }, [explodeTarget]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  const handleSelectCamera = (presetId: CameraPresetId) => {
    setCameraPreset(presetId);
    const preset = getCameraPreset(presetId);
    cameraGoalRef.current.pos.set(...preset.position);
    cameraGoalRef.current.target.set(...preset.target);
    cameraGoalRef.current.active = true;
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      } else if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const softwareGl = isSoftwareGl(renderer);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, softwareGl ? 1 : 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 560);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !softwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const initLight = getLightingPreset(lightingRef.current);
    scene.background = new THREE.Color(initLight.backgroundHex);
    scene.fog = new THREE.FogExp2(initLight.backgroundHex, initLight.fogDensity);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.78;

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 560),
      0.1,
      60,
    );
    const heroCam = getCameraPreset('hero');
    camera.position.set(...heroCam.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...heroCam.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.65;
    controls.maxDistance = 8.4;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 0.85;
    controls.update();

    const cancelCameraGoal = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelCameraGoal);

    // 3-Point Physically Balanced Studio Lighting
    const hemiLight = new THREE.HemisphereLight(
      initLight.hemiSkyHex,
      initLight.hemiGroundHex,
      initLight.hemiIntensity,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initLight.keyHex, initLight.keyIntensity);
    keyLight.position.set(...initLight.keyPosition);
    if (!softwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -3.2;
      keyLight.shadow.camera.right = 3.2;
      keyLight.shadow.camera.top = 3.2;
      keyLight.shadow.camera.bottom = -3.2;
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 16;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initLight.rimHex, initLight.rimIntensity);
    rimLight.position.set(-4.6, 3.4, -4.2);
    scene.add(rimLight);

    // Procedural Textures (Zero External Network URLs)
    const brushedTex = createBrushedMetalTexture();
    const knurlTex = createKnurlTexture();
    const dialTex = createWatchDialTexture();
    const apertureTex = createApertureScaleTexture();
    const contactShadowTex = createContactShadowTexture();

    // Grounded Inspection Plinth + Calibrated Forensic Floor
    const plinthGroup = new THREE.Group();
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.72, 0.14, 64),
      new THREE.MeshStandardMaterial({
        color: 0x111724,
        metalness: 0.35,
        roughness: 0.72,
        bumpMap: brushedTex,
        bumpScale: 0.004,
      }),
    );
    plinth.position.y = -0.07;
    plinth.receiveShadow = true;
    plinthGroup.add(plinth);

    const plinthRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.56, 0.014, 12, 72),
      new THREE.MeshStandardMaterial({
        color: 0x35d6f2,
        emissive: 0x114f66,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.7,
      }),
    );
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = -0.002;
    plinthGroup.add(plinthRing);

    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4),
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
      }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.003;
    plinthGroup.add(contactShadow);

    const polarGrid = new THREE.PolarGridHelper(6.5, 12, 6, 64, 0x1e2c44, 0x131d30);
    polarGrid.position.y = -0.14;
    plinthGroup.add(polarGrid);
    scene.add(plinthGroup);

    // Subtle Ambient Dust Motes (InstancedMesh, zero per-frame alloc)
    const dustCount = softwareGl ? 36 : 90;
    const dustGeo = new THREE.OctahedronGeometry(0.016, 0);
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0x6ddcff,
      transparent: true,
      opacity: 0.36,
    });
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
    const dustSeeds = Array.from({ length: dustCount }, (_, i) => {
      const angle = (i / dustCount) * Math.PI * 2 * 3.7;
      const radius = 1.9 + ((i * 37) % 100) * 0.032;
      const y = 0.25 + ((i * 53) % 100) * 0.028;
      return { angle, radius, y, speed: 0.06 + (i % 5) * 0.02 };
    });
    const dustDummy = new THREE.Object3D();
    scene.add(dustMesh);

    let currentRig: ArtifactRig | null = null;
    let currentExplode = explodeTargetRef.current;

    const mountArtifact = (id: ArtifactId, fId: FinishId) => {
      if (currentRig) {
        scene.remove(currentRig.root);
        disposeObjectTree(currentRig.root);
        currentRig = null;
      }
      if (id === 'watch') {
        currentRig = buildWatchArtifact(fId, brushedTex, knurlTex, dialTex);
      } else if (id === 'lens') {
        currentRig = buildLensArtifact(fId, brushedTex, knurlTex, apertureTex);
      } else {
        currentRig = buildScannerArtifact(fId, brushedTex, knurlTex);
      }
      scene.add(currentRig.root);
      // Apply current explode offset immediately so switching feels continuous
      for (const p of currentRig.parts) {
        const [x, y, z] = computeExplodePosition(p.basePos, p.explodeVec, currentExplode);
        p.object.position.set(x, y, z);
      }
    };

    const applyFinish = (fId: FinishId) => {
      if (!currentRig) return;
      const f = getFinishPreset(fId);
      currentRig.primaryMaterials.forEach((m) => {
        m.color.setHex(f.primaryHex);
        m.metalness = f.primaryMetalness;
        m.roughness = f.primaryRoughness;
      });
      currentRig.accentMaterials.forEach((m) => {
        m.color.setHex(f.accentHex);
        m.metalness = f.accentMetalness;
        m.roughness = f.accentRoughness;
      });
      currentRig.matteMaterials.forEach((m) => {
        m.color.setHex(f.matteHex);
        m.roughness = f.matteRoughness;
      });
    };

    const applyLighting = (lId: LightingPresetId) => {
      const l = getLightingPreset(lId);
      scene.background = new THREE.Color(l.backgroundHex);
      scene.fog = new THREE.FogExp2(l.backgroundHex, l.fogDensity);
      keyLight.color.setHex(l.keyHex);
      keyLight.intensity = l.keyIntensity;
      keyLight.position.set(...l.keyPosition);
      hemiLight.color.setHex(l.hemiSkyHex);
      hemiLight.groundColor.setHex(l.hemiGroundHex);
      hemiLight.intensity = l.hemiIntensity;
      rimLight.color.setHex(l.rimHex);
      rimLight.intensity = l.rimIntensity;
      renderer.toneMappingExposure = l.exposure;
    };

    swapArtifactFnRef.current = mountArtifact;
    applyFinishFnRef.current = applyFinish;
    applyLightingFnRef.current = applyLighting;
    mountArtifact(artifactRef.current, finishRef.current);

    // ResizeObserver for seamless desktop, mobile & fullscreen transitions
    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // GPU Fence Pacing for Software WebGL (SwiftShader)
    const gl2 = renderer.getContext() as WebGL2RenderingContext;
    const afterDraw = (done: () => void) => {
      if (!softwareGl || typeof gl2.fenceSync !== 'function') {
        done();
        return;
      }
      const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        done();
        return;
      }
      gl2.flush();
      const poll = () => {
        if (disposed) {
          gl2.deleteSync(sync);
          return;
        }
        if (gl2.getSyncParameter(sync, gl2.SYNC_STATUS) === gl2.SIGNALED) {
          gl2.deleteSync(sync);
          done();
        } else {
          setTimeout(poll, 10);
        }
      };
      setTimeout(poll, 0);
    };

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const frame = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      const elapsed = (now - startTime) / 1000;
      lastTime = now;

      // Damped Exploded-View interpolation
      currentExplode = dampScalar(currentExplode, explodeTargetRef.current, 7.5, dt);
      if (currentRig) {
        for (const p of currentRig.parts) {
          const [x, y, z] = computeExplodePosition(p.basePos, p.explodeVec, currentExplode);
          p.object.position.set(x, y, z);
        }
        currentRig.tick?.(elapsed, dt);
      }

      // Smooth damped camera preset transitions
      if (cameraGoalRef.current.active) {
        const alpha = 1 - Math.exp(-6.5 * dt);
        camera.position.lerp(cameraGoalRef.current.pos, alpha);
        controls.target.lerp(cameraGoalRef.current.target, alpha);
        if (
          camera.position.distanceTo(cameraGoalRef.current.pos) < 0.015 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.015
        ) {
          cameraGoalRef.current.active = false;
        }
      }

      controls.autoRotate = autoRotateRef.current && !cameraGoalRef.current.active;
      controls.update();

      // Gentle ambient dust orbit
      for (let i = 0; i < dustCount; i++) {
        const s = dustSeeds[i];
        const a = s.angle + elapsed * s.speed;
        dustDummy.position.set(
          Math.cos(a) * s.radius,
          s.y + Math.sin(elapsed * 0.7 + i) * 0.08,
          Math.sin(a) * s.radius,
        );
        dustDummy.rotation.set(elapsed * 0.4, elapsed * 0.5, 0);
        dustDummy.updateMatrix();
        dustMesh.setMatrixAt(i, dustDummy.matrix);
      }
      dustMesh.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      afterDraw(() => {
        if (!disposed) {
          rafId = requestAnimationFrame(frame);
        }
      });
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelCameraGoal);
      controls.dispose();
      swapArtifactFnRef.current = null;
      applyFinishFnRef.current = null;
      applyLightingFnRef.current = null;
      if (currentRig) {
        disposeObjectTree(currentRig.root);
      }
      disposeObjectTree(plinthGroup);
      dustGeo.dispose();
      dustMat.dispose();
      brushedTex.dispose();
      knurlTex.dispose();
      dialTex.dispose();
      apertureTex.dispose();
      contactShadowTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const spec = ARTIFACT_CATALOG.find((a) => a.id === activeArtifact) ?? ARTIFACT_CATALOG[0];

  const shellClass = fullscreen
    ? 'fixed inset-0 z-50 w-screen h-screen bg-[#070B14] overflow-hidden'
    : 'relative w-full h-[calc(100vh-8.5rem)] min-h-[540px] rounded-xl border border-white/12 bg-[#070B14] overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.65)]';

  return (
    <section className={shellClass} aria-label="Interactive 3D Evidence Inspection Studio">
      {/* Full-bleed WebGL Stage */}
      <div
        ref={containerRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        data-testid="evidence-studio-3d-canvas"
      />

      {webglUnavailable && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#090D18] p-6 text-center">
          <div className="max-w-sm space-y-2">
            <p className="font-display text-lg font-semibold text-[#F4F5F7]">
              3D Hardware Acceleration Unavailable
            </p>
            <p className="text-xs text-slate-400">
              Enable WebGL in your browser settings to inspect interactive 3D evidence models.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Specimen Title Overlay (No backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex items-start justify-between gap-2.5">
        <div className="pointer-events-auto bg-[#090D18]/92 border border-white/12 rounded-lg px-3 py-2 sm:px-3.5 sm:py-2.5 max-w-[210px] sm:max-w-md shadow-lg">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[#35D6F2]">
            <span>{spec.caseCode}</span>
            <span className="hidden sm:inline text-slate-600">·</span>
            <span className="hidden sm:inline text-slate-400">{spec.partCount}-PART COMPOSITE</span>
            <span className="hidden md:inline text-slate-600">·</span>
            <span className="hidden md:inline text-slate-400">{spec.dimensionsMm}</span>
          </div>
          <h1 className="font-display text-sm sm:text-lg font-bold text-[#F4F5F7] mt-0.5 leading-snug">
            {spec.name}
          </h1>
          <p className="text-[11px] text-slate-400 mt-0.5 hidden sm:block">
            {spec.inspectionNote}
          </p>
        </div>

        {/* Top-Right Compact Action Buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            title={autoRotate ? 'Pause orbit rotation' : 'Resume orbit rotation'}
            className="p-2 rounded-md bg-[#090D18]/92 border border-white/12 text-slate-200 hover:border-[#35D6F2]/50 hover:text-[#35D6F2] transition-colors cursor-pointer"
          >
            {autoRotate ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setExplodeTarget(0);
              handleSelectCamera('hero');
            }}
            title="Reset camera & assembly"
            className="p-2 rounded-md bg-[#090D18]/92 border border-white/12 text-slate-200 hover:border-[#35D6F2]/50 hover:text-[#35D6F2] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title={fullscreen ? 'Exit full-bleed viewport (Esc)' : 'Enter full-bleed 100vw×100vh studio'}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md bg-[#090D18]/92 border border-white/12 text-xs font-medium text-slate-200 hover:border-[#35D6F2]/50 hover:text-[#35D6F2] transition-colors cursor-pointer"
          >
            {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{fullscreen ? 'Exit Full' : 'Full Studio'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Compact Bottom Control Dock (<= 15% viewport height, solid rgba surface) */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-col items-center pointer-events-none">
        <div className="pointer-events-auto w-full max-w-5xl bg-[#090D18]/94 border border-white/14 rounded-lg shadow-[0_14px_40px_rgba(0,0,0,0.75)]">
          {/* Slim Dock Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-white/8">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {ARTIFACT_CATALOG.map((item) => {
                const active = item.id === activeArtifact;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveArtifact(item.id)}
                    className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors cursor-pointer border ${
                      active
                        ? 'bg-[#122645] text-[#35D6F2] border-[#35D6F2]/45'
                        : 'bg-transparent text-slate-300 border-transparent hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    {item.name.split(' ').slice(0, 2).join(' ')}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden md:inline text-[11px] font-mono text-slate-400">
                Drag to orbit · Scroll to zoom · H to toggle dock
              </span>
              <button
                type="button"
                onClick={() => setDockOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-mono text-slate-300 hover:text-[#35D6F2] border border-white/10 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{dockOpen ? 'Hide' : 'Controls'}</span>
                {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Expanded Compact Controls Bar (flex-wrap prevents any label overlap) */}
          {dockOpen && (
            <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 text-xs">
              {/* Exploded View Slider */}
              <div className="w-full sm:w-44 lg:w-48 flex flex-col gap-1 shrink-0">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-slate-400 uppercase tracking-wider">Exploded View</span>
                  <span className="text-[#35D6F2] tabular-nums">
                    {Math.round(explodeTarget * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={explodeTarget}
                  onChange={(e) => setExplodeTarget(Number(e.target.value))}
                  aria-label="Exploded view separation"
                  className="w-full accent-[#35D6F2] cursor-pointer h-1.5 bg-slate-800 rounded"
                />
              </div>

              {/* Material Finish Swatches */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono text-slate-400 uppercase shrink-0">
                  Finish
                </span>
                <div className="flex items-center gap-1.5">
                  {FINISH_PRESETS.map((finish) => {
                    const active = finish.id === finishId;
                    return (
                      <button
                        key={finish.id}
                        type="button"
                        onClick={() => setFinishId(finish.id)}
                        title={finish.label}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] border cursor-pointer transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[#35D6F2] bg-white/8 text-white'
                            : 'border-white/10 text-slate-400 hover:border-white/25'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0"
                          style={{ backgroundColor: finish.swatchHex }}
                        />
                        <span className="hidden lg:inline">{finish.label.split(' ')[1] ?? finish.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Studio Lighting Presets */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono text-slate-400 uppercase shrink-0">
                  Light
                </span>
                <div className="flex items-center gap-1">
                  {LIGHTING_PRESETS.map((light) => {
                    const active = light.id === lightingId;
                    return (
                      <button
                        key={light.id}
                        type="button"
                        onClick={() => setLightingId(light.id)}
                        className={`px-2 py-1 rounded text-[11px] border cursor-pointer transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[#35D6F2]/60 bg-[#122645] text-[#35D6F2]'
                            : 'border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        {light.label.split(' ')[0]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Camera Angle Presets */}
              <div className="flex items-center gap-1 shrink-0">
                {CAMERA_PRESETS.map((cam) => {
                  const active = cam.id === cameraPreset;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => handleSelectCamera(cam.id)}
                      className={`px-2 py-1 rounded text-[11px] border cursor-pointer transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#8B6CFF]/70 bg-[#231B45] text-[#C8B8FF]'
                          : 'border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {cam.label.split(' ')[0]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
