import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RotateCcw, Axis3d, Move3d } from 'lucide-react';
import type { ShellFinish, Vec3, WiiButtons } from '../types/wiimote';

interface WiimoteViewport3DProps {
  buttons: WiiButtons;
  accel: Vec3;
  pitch: number; // degrees
  roll: number; // degrees
  yaw: number; // degrees
  leds: boolean[];
  rumble: boolean;
  finish: ShellFinish;
  dark: boolean;
  showVector: boolean;
  onToggleVector: () => void;
  onFinishChange: (finish: ShellFinish) => void;
  onButtonPress?: (key: keyof WiiButtons, down: boolean) => void;
}

const FINISH_PALETTE: Record<
  ShellFinish,
  { body: number; button: number; accent: number; text: string; roughness: number }
> = {
  white: { body: 0xf4f6f9, button: 0xffffff, accent: 0x00b4d8, text: '#64748b', roughness: 0.16 },
  black: { body: 0x1a1f29, button: 0x2a3140, accent: 0x38bdf8, text: '#94a3b8', roughness: 0.2 },
  'luigi-green': { body: 0x15803d, button: 0xf8fafc, accent: 0x38bdf8, text: '#f1f5f9', roughness: 0.18 },
  'mario-red': { body: 0xb91c1c, button: 0xf8fafc, accent: 0x60a5fa, text: '#f8fafc', roughness: 0.18 },
};

// Module-scope reusable math helpers (zero GC inside animation loop)
const _targetQuat = new THREE.Quaternion();
const _targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _accelDir = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

function createCrossShape(armLen: number, armWidth: number, bevelR: number): THREE.Shape {
  const hw = armWidth / 2;
  const hl = armLen / 2;
  const s = new THREE.Shape();
  s.moveTo(-hw, hl - bevelR);
  s.quadraticCurveTo(-hw, hl, -hw + bevelR, hl);
  s.lineTo(hw - bevelR, hl);
  s.quadraticCurveTo(hw, hl, hw, hl - bevelR);
  s.lineTo(hw, hw);
  s.lineTo(hl - bevelR, hw);
  s.quadraticCurveTo(hl, hw, hl, hw - bevelR);
  s.lineTo(hl, -hw + bevelR);
  s.quadraticCurveTo(hl, -hw, hl - bevelR, -hw);
  s.lineTo(hw, -hw);
  s.lineTo(hw, -hl + bevelR);
  s.quadraticCurveTo(hw, -hl, hw - bevelR, -hl);
  s.lineTo(-hw + bevelR, -hl);
  s.quadraticCurveTo(-hw, -hl, -hw, -hl + bevelR);
  s.lineTo(-hw, -hw);
  s.lineTo(-hl + bevelR, -hw);
  s.quadraticCurveTo(-hl, -hw, -hl, -hw + bevelR);
  s.lineTo(-hl, hw - bevelR);
  s.quadraticCurveTo(-hl, hw, -hl + bevelR, hw);
  s.lineTo(-hw, hw);
  s.closePath();
  return s;
}

function makeLabelTexture(
  label: string,
  fg: string,
  size = 128,
  fontWeight = '700'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = fg;
  ctx.font = `${fontWeight} ${Math.round(size * 0.56)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, size / 2, size / 2 + size * 0.03);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSpeakerTexture(isDarkShell: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = isDarkShell ? 'rgba(5, 8, 12, 0.85)' : 'rgba(51, 65, 85, 0.72)';

  const rows = [3, 5, 6, 5, 3];
  const rowY = [64, 96, 128, 160, 192];
  rows.forEach((count, rIdx) => {
    const spacing = 30;
    const startX = 128 - ((count - 1) * spacing) / 2;
    for (let i = 0; i < count; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * spacing, rowY[rIdx], 7.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.11)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBrandTexture(color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 96);
  ctx.fillStyle = color;
  ctx.font = '700 44px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Wii', 128, 48);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function WiimoteViewport3D({
  buttons,
  accel,
  pitch,
  roll,
  yaw,
  leds,
  rumble,
  finish,
  dark,
  showVector,
  onToggleVector,
  onFinishChange,
}: WiimoteViewport3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({
    buttons,
    accel,
    pitch,
    roll,
    yaw,
    leds,
    rumble,
    finish,
    dark,
    showVector,
  });

  stateRef.current = {
    buttons,
    accel,
    pitch,
    roll,
    yaw,
    leds,
    rumble,
    finish,
    dark,
    showVector,
  };

  const viewOrbitRef = useRef({ azimuth: -0.32, polar: 0.48, dragging: false, lastX: 0, lastY: 0 });
  const [orbitHintVisible, setOrbitHintVisible] = useState(true);

  const resetView = () => {
    viewOrbitRef.current.azimuth = -0.32;
    viewOrbitRef.current.polar = 0.48;
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL strictly from renderer string
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const lightBg = 0xf1f5f9;
    const darkBg = 0x0b1120;
    scene.background = new THREE.Color(stateRef.current.dark ? darkBg : lightBg);
    scene.fog = new THREE.Fog(stateRef.current.dark ? darkBg : lightBg, 10, 26);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    camera.position.set(2.4, 3.6, 5.4);
    camera.lookAt(0, 0.15, 0);

    // Studio RoomEnvironment reflection map
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Balanced 3-point warm/cool studio rig
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x94a3b8, 1.0);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.55);
    keyLight.position.set(4.5, 7.5, 5.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.72);
    rimLight.position.set(-4.5, 3.2, -4.0);
    scene.add(rimLight);

    // Lab reference floor grid & soft contact shadow
    const gridHelper = new THREE.GridHelper(12, 16, 0x94a3b8, 0xcbd5e1);
    gridHelper.position.y = -1.6;
    const gridMats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = stateRef.current.dark ? 0.18 : 0.38;
    });
    scene.add(gridHelper);

    const shadowTex = makeContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 6.2),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.58;
    scene.add(shadowPlane);

    // Build Composite Multi-Part Wii Remote Group (oriented pointing along -Z, face up along +Y)
    const wiimoteGroup = new THREE.Group();
    scene.add(wiimoteGroup);

    // Helper pivot to orient body face-up in neutral pose
    const bodyPivot = new THREE.Group();
    bodyPivot.rotation.x = -Math.PI / 2;
    wiimoteGroup.add(bodyPivot);

    // 1. Primary Body Shell (ExtrudeGeometry with smooth bevels)
    const shellShape = createRoundedRectShape(1.18, 4.18, 0.16);
    const shellGeo = new THREE.ExtrudeGeometry(shellShape, {
      depth: 0.62,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.055,
      bevelSegments: 5,
      curveSegments: 16,
    });
    shellGeo.center();

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: FINISH_PALETTE[stateRef.current.finish].body,
      roughness: FINISH_PALETTE[stateRef.current.finish].roughness,
      metalness: 0.02,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    const shellMesh = new THREE.Mesh(shellGeo, bodyMat);
    shellMesh.castShadow = true;
    shellMesh.receiveShadow = true;
    bodyPivot.add(shellMesh);

    const faceZ = 0.392; // Top surface of extruded shell + bevel

    // 2. Front IR Camera Optical Window (facing +Y in extruded space => -Z world!)
    const irGlassGeo = new THREE.BoxGeometry(0.96, 0.06, 0.56);
    const irGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x090b10,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    const irWindow = new THREE.Mesh(irGlassGeo, irGlassMat);
    irWindow.position.set(0, 2.13, 0);
    bodyPivot.add(irWindow);

    // 3. Subtle Extension Port recess on bottom edge
    const extPortMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75, metalness: 0.1 });
    const extPort = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.24), extPortMat);
    extPort.position.set(0, -2.14, -0.02);
    bodyPivot.add(extPort);

    // 4. Shared Button Material
    const stdBtnMat = new THREE.MeshPhysicalMaterial({
      color: FINISH_PALETTE[stateRef.current.finish].button,
      roughness: 0.26,
      metalness: 0.05,
      clearcoat: 0.65,
    });

    const activeAccentColor = new THREE.Color(0x00b4d8);

    // 5. Power Button (top-left small circular coral/red button)
    const powerMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.35, metalness: 0.05 });
    const powerBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.07, 20), powerMat);
    powerBtn.rotation.x = Math.PI / 2;
    powerBtn.position.set(-0.34, 1.72, faceZ + 0.015);
    bodyPivot.add(powerBtn);

    // 6. Cross-Shaped D-Pad
    const dpadGroup = new THREE.Group();
    dpadGroup.position.set(0, 1.15, faceZ + 0.03);
    const dpadMat = stdBtnMat.clone();
    const dpadGeo = new THREE.ExtrudeGeometry(createCrossShape(0.68, 0.22, 0.03), {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    dpadGeo.center();
    const dpadMesh = new THREE.Mesh(dpadGeo, dpadMat);
    dpadGroup.add(dpadMesh);
    bodyPivot.add(dpadGroup);

    // 7. Iconic Large 'A' Button + Subtle Ring Collar
    const aCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.245, 0.022, 12, 32),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.35 })
    );
    aCollar.position.set(0, 0.36, faceZ + 0.005);
    bodyPivot.add(aCollar);

    const aMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 1.0,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    const aBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.24, 0.095, 32), aMat);
    aBtn.rotation.x = Math.PI / 2;
    aBtn.position.set(0, 0.36, faceZ + 0.035);
    bodyPivot.add(aBtn);

    const aLabelTex = makeLabelTexture('A', '#ffffff', 128, '700');
    const aLabel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.26),
      new THREE.MeshBasicMaterial({ map: aLabelTex, color: 0x475569, transparent: true, depthWrite: false })
    );
    aLabel.position.set(0, 0.36, faceZ + 0.088);
    bodyPivot.add(aLabel);

    // 8. Rear 'B' Trigger Button (curved contour under A button)
    const bMat = stdBtnMat.clone();
    const bTrigger = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.62, 0.18), bMat);
    bTrigger.position.set(0, 0.56, -0.42);
    bodyPivot.add(bTrigger);

    // 9. Middle Row: Minus, Home, Plus
    const minusMat = stdBtnMat.clone();
    const minusBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.065, 24), minusMat);
    minusBtn.rotation.x = Math.PI / 2;
    minusBtn.position.set(-0.34, -0.34, faceZ + 0.015);
    bodyPivot.add(minusBtn);

    const homeRingMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.25,
      roughness: 0.2,
    });
    const homeRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.016, 10, 28), homeRingMat);
    homeRing.position.set(0, -0.34, faceZ + 0.008);
    bodyPivot.add(homeRing);

    const homeMat = stdBtnMat.clone();
    const homeBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.1, 0.07, 24), homeMat);
    homeBtn.rotation.x = Math.PI / 2;
    homeBtn.position.set(0, -0.34, faceZ + 0.018);
    bodyPivot.add(homeBtn);

    const plusMat = stdBtnMat.clone();
    const plusBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.065, 24), plusMat);
    plusBtn.rotation.x = Math.PI / 2;
    plusBtn.position.set(0.34, -0.34, faceZ + 0.015);
    bodyPivot.add(plusBtn);

    // Tiny glyph decals on -, Home, +
    const minusTex = makeLabelTexture('−', '#ffffff', 96);
    const minusLbl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.12, 0.12),
      new THREE.MeshBasicMaterial({ map: minusTex, color: 0x475569, transparent: true, depthWrite: false })
    );
    minusLbl.position.set(-0.34, -0.34, faceZ + 0.055);
    bodyPivot.add(minusLbl);

    const plusTex = makeLabelTexture('+', '#ffffff', 96);
    const plusLbl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.12, 0.12),
      new THREE.MeshBasicMaterial({ map: plusTex, color: 0x475569, transparent: true, depthWrite: false })
    );
    plusLbl.position.set(0.34, -0.34, faceZ + 0.055);
    bodyPivot.add(plusLbl);

    // 10. Speaker Grille Perforations
    const speakerTex = makeSpeakerTexture(false);
    const speakerMat = new THREE.MeshBasicMaterial({
      map: speakerTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const speakerPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.56), speakerMat);
    speakerPlane.position.set(0, -0.78, faceZ + 0.004);
    bodyPivot.add(speakerPlane);

    // 11. Buttons '1' and '2'
    const oneMat = stdBtnMat.clone();
    const oneBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.075, 24), oneMat);
    oneBtn.rotation.x = Math.PI / 2;
    oneBtn.position.set(0, -1.2, faceZ + 0.02);
    bodyPivot.add(oneBtn);

    const oneTex = makeLabelTexture('1', '#ffffff', 96);
    const oneLbl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.14, 0.14),
      new THREE.MeshBasicMaterial({ map: oneTex, color: 0x475569, transparent: true, depthWrite: false })
    );
    oneLbl.position.set(0, -1.2, faceZ + 0.064);
    bodyPivot.add(oneLbl);

    const twoMat = stdBtnMat.clone();
    const twoBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.075, 24), twoMat);
    twoBtn.rotation.x = Math.PI / 2;
    twoBtn.position.set(0, -1.52, faceZ + 0.02);
    bodyPivot.add(twoBtn);

    const twoTex = makeLabelTexture('2', '#ffffff', 96);
    const twoLbl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.14, 0.14),
      new THREE.MeshBasicMaterial({ map: twoTex, color: 0x475569, transparent: true, depthWrite: false })
    );
    twoLbl.position.set(0, -1.52, faceZ + 0.064);
    bodyPivot.add(twoLbl);

    // 12. Subtle 'Wii' branding decal above LEDs
    const brandTex = makeBrandTexture('#ffffff');
    const brandPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 0.21),
      new THREE.MeshBasicMaterial({ map: brandTex, color: 0x94a3b8, transparent: true, depthWrite: false })
    );
    brandPlane.position.set(0, -1.78, faceZ + 0.004);
    bodyPivot.add(brandPlane);

    // 13. Four Player LEDs (iconic square Wii sky-blue LEDs)
    const ledMats: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x0ea5e9,
        emissiveIntensity: i === 0 ? 2.4 : 0,
        roughness: 0.2,
      });
      ledMats.push(m);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.03), m);
      led.position.set(-0.3 + i * 0.2, -1.96, faceZ + 0.006);
      bodyPivot.add(led);
    }

    // World-Space Acceleration Vector Arrow & Coordinate Axes
    const vectorGroup = new THREE.Group();
    const arrowShaft = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0), 1.6, 0x0096c7, 0.26, 0.16);
    vectorGroup.add(arrowShaft);
    scene.add(vectorGroup);

    // Pointer drag orbit handlers
    const onPointerDown = (e: PointerEvent) => {
      viewOrbitRef.current.dragging = true;
      viewOrbitRef.current.lastX = e.clientX;
      viewOrbitRef.current.lastY = e.clientY;
      setOrbitHintVisible(false);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!viewOrbitRef.current.dragging) return;
      const dx = e.clientX - viewOrbitRef.current.lastX;
      const dy = e.clientY - viewOrbitRef.current.lastY;
      viewOrbitRef.current.lastX = e.clientX;
      viewOrbitRef.current.lastY = e.clientY;
      viewOrbitRef.current.azimuth -= dx * 0.008;
      viewOrbitRef.current.polar = THREE.MathUtils.clamp(viewOrbitRef.current.polar + dy * 0.007, 0.1, 1.35);
    };
    const onPointerUp = () => {
      viewOrbitRef.current.dragging = false;
    };

    const dom = renderer.domElement;
    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // Resize observer
    const ro = new ResizeObserver(() => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Frame pacing loop (respects software WebGL via afterDraw)
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let prevDark = stateRef.current.dark;
    let prevFinish = stateRef.current.finish;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const tick = (now = performance.now()) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const s = stateRef.current;

      // Sync theme background
      if (s.dark !== prevDark) {
        prevDark = s.dark;
        const bg = s.dark ? darkBg : lightBg;
        (scene.background as THREE.Color).setHex(bg);
        (scene.fog as THREE.Fog).color.setHex(bg);
        gridMats.forEach((m) => {
          m.opacity = s.dark ? 0.16 : 0.36;
        });
      }

      // Sync shell finish
      if (s.finish !== prevFinish) {
        prevFinish = s.finish;
        const pal = FINISH_PALETTE[s.finish];
        bodyMat.color.setHex(pal.body);
        bodyMat.roughness = pal.roughness;
        const btnColor = pal.button;
        [stdBtnMat, dpadMat, bMat, minusMat, homeMat, plusMat, oneMat, twoMat].forEach((m) =>
          m.color.setHex(btnColor)
        );
        const isDarkBody = s.finish === 'black';
        const isColoredBody = s.finish === 'luigi-green' || s.finish === 'mario-red';
        const lblHex = isDarkBody ? 0xe2e8f0 : 0x475569;
        (aLabel.material as THREE.MeshBasicMaterial).color.setHex(isDarkBody ? 0x334155 : 0x475569);
        (minusLbl.material as THREE.MeshBasicMaterial).color.setHex(lblHex);
        (plusLbl.material as THREE.MeshBasicMaterial).color.setHex(lblHex);
        (oneLbl.material as THREE.MeshBasicMaterial).color.setHex(lblHex);
        (twoLbl.material as THREE.MeshBasicMaterial).color.setHex(lblHex);
        (brandPlane.material as THREE.MeshBasicMaterial).color.setHex(isDarkBody || isColoredBody ? 0xf8fafc : 0x94a3b8);
      }

      // Smoothly damp orientation quaternion
      _targetEuler.set(
        THREE.MathUtils.degToRad(s.pitch),
        THREE.MathUtils.degToRad(s.yaw),
        THREE.MathUtils.degToRad(s.roll),
        'YXZ'
      );
      _targetQuat.setFromEuler(_targetEuler);
      wiimoteGroup.quaternion.slerp(_targetQuat, 1 - Math.exp(-14 * dt));

      // Subtle micro-vibration during rumble
      if (s.rumble) {
        wiimoteGroup.position.set(
          (Math.random() - 0.5) * 0.055,
          0.12 + (Math.random() - 0.5) * 0.04,
          (Math.random() - 0.5) * 0.04
        );
      } else {
        wiimoteGroup.position.x = THREE.MathUtils.damp(wiimoteGroup.position.x, 0, 14, dt);
        wiimoteGroup.position.y = THREE.MathUtils.damp(wiimoteGroup.position.y, 0.12, 14, dt);
        wiimoteGroup.position.z = THREE.MathUtils.damp(wiimoteGroup.position.z, 0, 14, dt);
      }

      // Animate button depressions & active cyan emissive feedback
      const dampBtn = (mesh: THREE.Object3D, mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial, pressed: boolean, baseZ: number) => {
        mesh.position.z = THREE.MathUtils.damp(mesh.position.z, pressed ? baseZ - 0.045 : baseZ, 26, dt);
        mat.emissive.copy(pressed ? activeAccentColor : new THREE.Color(0x000000));
        mat.emissiveIntensity = THREE.MathUtils.damp(mat.emissiveIntensity, pressed ? 0.55 : 0, 22, dt);
      };

      dampBtn(aBtn, aMat, s.buttons.a, faceZ + 0.035);
      aLabel.position.z = aBtn.position.z + 0.053;
      dampBtn(minusBtn, minusMat, s.buttons.minus, faceZ + 0.015);
      minusLbl.position.z = minusBtn.position.z + 0.04;
      dampBtn(homeBtn, homeMat, s.buttons.home, faceZ + 0.018);
      homeRingMat.emissiveIntensity = THREE.MathUtils.damp(homeRingMat.emissiveIntensity, s.buttons.home ? 2.4 : 0.25, 18, dt);
      dampBtn(plusBtn, plusMat, s.buttons.plus, faceZ + 0.015);
      plusLbl.position.z = plusBtn.position.z + 0.04;
      dampBtn(oneBtn, oneMat, s.buttons.one, faceZ + 0.02);
      oneLbl.position.z = oneBtn.position.z + 0.044;
      dampBtn(twoBtn, twoMat, s.buttons.two, faceZ + 0.02);
      twoLbl.position.z = twoBtn.position.z + 0.044;

      // B Trigger rear travel
      bTrigger.position.z = THREE.MathUtils.damp(bTrigger.position.z, s.buttons.b ? -0.35 : -0.42, 24, dt);
      bMat.emissive.copy(s.buttons.b ? activeAccentColor : new THREE.Color(0x000000));
      bMat.emissiveIntensity = THREE.MathUtils.damp(bMat.emissiveIntensity, s.buttons.b ? 0.65 : 0, 22, dt);

      // D-Pad rocker tilt
      const dpadPitch = (s.buttons.down ? 0.2 : 0) - (s.buttons.up ? 0.2 : 0);
      const dpadRoll = (s.buttons.right ? 0.2 : 0) - (s.buttons.left ? 0.2 : 0);
      const dpadAny = s.buttons.up || s.buttons.down || s.buttons.left || s.buttons.right;
      dpadGroup.rotation.x = THREE.MathUtils.damp(dpadGroup.rotation.x, dpadPitch, 26, dt);
      dpadGroup.rotation.y = THREE.MathUtils.damp(dpadGroup.rotation.y, dpadRoll, 26, dt);
      dpadGroup.position.z = THREE.MathUtils.damp(dpadGroup.position.z, dpadAny ? faceZ + 0.01 : faceZ + 0.03, 26, dt);
      dpadMat.emissive.copy(dpadAny ? activeAccentColor : new THREE.Color(0x000000));
      dpadMat.emissiveIntensity = THREE.MathUtils.damp(dpadMat.emissiveIntensity, dpadAny ? 0.45 : 0, 22, dt);

      // Update 4 player LEDs
      for (let i = 0; i < 4; i++) {
        const on = !!s.leds[i];
        ledMats[i].color.setHex(on ? 0x38bdf8 : 0x334155);
        ledMats[i].emissiveIntensity = THREE.MathUtils.damp(ledMats[i].emissiveIntensity, on ? 2.6 : 0, 16, dt);
      }

      // Update 3D Acceleration Vector arrow
      vectorGroup.visible = s.showVector;
      if (s.showVector) {
        const mag = Math.sqrt(s.accel.x * s.accel.x + s.accel.y * s.accel.y + s.accel.z * s.accel.z);
        if (mag > 0.05) {
          _accelDir.set(s.accel.x, s.accel.z, -s.accel.y).normalize();
          arrowShaft.setDirection(_accelDir);
          arrowShaft.setLength(Math.min(2.6, Math.max(0.65, mag * 1.45)), 0.24, 0.14);
        } else {
          arrowShaft.setDirection(_upVec);
          arrowShaft.setLength(0.25, 0.1, 0.08);
        }
      }

      // Orbit camera position
      const dist = 6.2;
      const az = viewOrbitRef.current.azimuth;
      const pl = viewOrbitRef.current.polar;
      camera.position.set(
        dist * Math.sin(az) * Math.cos(pl),
        dist * Math.sin(pl) + 0.3,
        dist * Math.cos(az) * Math.cos(pl)
      );
      camera.lookAt(0, 0.05, 0);

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) {
      tick();
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      envTex.dispose();
      shadowTex.dispose();
      speakerTex.dispose();
      aLabelTex.dispose();
      minusTex.dispose();
      plusTex.dispose();
      oneTex.dispose();
      twoTex.dispose();
      brandTex.dispose();
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  const finishes: Array<{ id: ShellFinish; label: string; swatch: string }> = [
    { id: 'white', label: 'White', swatch: 'bg-white border-slate-300' },
    { id: 'black', label: 'Black', swatch: 'bg-slate-900 border-slate-600' },
    { id: 'luigi-green', label: 'Luigi', swatch: 'bg-green-700 border-green-500' },
    { id: 'mario-red', label: 'Mario', swatch: 'bg-red-700 border-red-500' },
  ];

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-200 bg-[#F1F5F9] dark:border-slate-800 dark:bg-[#0B1120]">
      <div ref={mountRef} className="h-full w-full min-h-[340px]" />

      {/* Quiet top-left readout overlay (no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
        <span>Pitch {pitch.toFixed(1)}°</span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
        <span>Roll {roll.toFixed(1)}°</span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
        <span>Yaw {yaw.toFixed(1)}°</span>
      </div>

      {/* Subtle drag hint */}
      {orbitHintVisible && (
        <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <Move3d className="h-3.5 w-3.5" />
          <span>Drag to orbit</span>
        </div>
      )}

      {/* Compact solid bottom toolbar (no backdrop-filter over WebGL) */}
      <div className="absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 dark:border-slate-700 dark:bg-slate-900/95">
          {finishes.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onFinishChange(f.id)}
              title={`${f.label} shell`}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                finish === f.id
                  ? 'bg-slate-900 text-white dark:bg-cyan-500 dark:text-slate-950'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full border ${f.swatch}`} />
              <span>{f.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 p-1 dark:border-slate-700 dark:bg-slate-900/95">
          <button
            type="button"
            onClick={onToggleVector}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
              showVector
                ? 'bg-[#0096C7] text-white dark:bg-cyan-500 dark:text-slate-950'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Axis3d className="h-3.5 w-3.5" />
            <span>Vector</span>
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Reset camera angle"
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset View</span>
          </button>
        </div>
      </div>
    </div>
  );
}
