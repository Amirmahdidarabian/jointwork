'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  RotateCcw,
  ChevronUp,
  ChevronDown,
  Layers,
  Maximize2,
  Minimize2,
  MousePointer2,
  Move,
  Ruler,
  Scissors,
  Plus,
  Copy,
  Trash2,
  Eye,
  EyeOff,
  Undo2,
  Save,
  Box,
} from 'lucide-react';
import type { BimElementQuantity, BimModelVersion } from '@/lib/types';
import type { LiveIfcMeshPayload } from '@/lib/webIfcClient';
import { computeElementTakeoffValue } from '@/lib/bim';
import { toPersianDigits } from '@/lib/jalali';

export type BimEditTool = 'select' | 'move' | 'measure' | 'section';
type CameraPreset = 'iso' | 'top' | 'front' | 'side' | 'fit';
type AddElementPreset = 'IfcWall' | 'IfcColumn' | 'IfcSlab' | 'IfcDoor' | 'IfcWindow' | 'IfcBeam';

interface BimThreeViewerProps {
  version: BimModelVersion;
  elements: BimElementQuantity[];
  baselineVersion?: BimModelVersion;
  liveIfcMeshes?: LiveIfcMeshPayload[] | null;
  selectedGlobalId?: string | null;
  canEdit?: boolean;
  isDirty?: boolean;
  canUndo?: boolean;
  savingEdit?: boolean;
  onSelectElement?: (element: BimElementQuantity) => void;
  onUpdateElement?: (globalId: string, updater: (el: BimElementQuantity) => BimElementQuantity) => void;
  onAddElement?: (el: BimElementQuantity) => void;
  onDuplicateElement?: (globalId: string) => void;
  onDeleteElement?: (globalId: string) => void;
  onUndo?: () => void;
  onSaveEditedVersion?: () => void;
}

const _tmpBox = new THREE.Box3();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();

function buildArchitecturalElementGroup(
  el: BimElementQuantity,
  options: {
    isSelected: boolean;
    isRelocated: boolean;
    isQtyChanged: boolean;
    isAdded: boolean;
    clipPlanes: THREE.Plane[];
    isSoftwareGl: boolean;
  }
): { group: THREE.Group; hitMesh: THREE.Mesh } {
  const { isSelected, isRelocated, isQtyChanged, isAdded, clipPlanes, isSoftwareGl } = options;
  const [rawW, rawH, rawD] = el.dimensions;
  const w = Math.max(0.14, rawW);
  const h = Math.max(0.14, rawH);
  const d = Math.max(0.14, rawD);
  const lower = el.ifcType.toLowerCase();

  const group = new THREE.Group();
  group.position.set(el.position[0], el.position[1], el.position[2]);

  const makeMat = (
    color: string,
    roughness: number,
    metalness: number,
    extra?: { transparent?: boolean; opacity?: number }
  ) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      clippingPlanes: clipPlanes,
      clipShadows: !isSoftwareGl,
      transparent: extra?.transparent ?? false,
      opacity: extra?.opacity ?? 1,
    });

  let primaryColor = '#C4D0DA';
  if (lower.includes('slab') || lower.includes('roof')) primaryColor = '#DDE5EC';
  else if (lower.includes('column')) primaryColor = '#94A3B8';
  else if (lower.includes('beam')) primaryColor = '#7B8CA0';
  else if (lower.includes('door')) primaryColor = '#B47B47';
  else if (lower.includes('window') || lower.includes('opening')) primaryColor = '#38BDF8';

  if (isSelected) primaryColor = '#0E7C7B';
  else if (isRelocated) primaryColor = '#D97706';
  else if (isQtyChanged || isAdded) primaryColor = '#0D9488';

  const bodyGeom = new THREE.BoxGeometry(w, h, d);
  const isGlazed = lower.includes('window') || lower.includes('opening');
  const bodyMat = makeMat(
    primaryColor,
    isGlazed ? 0.18 : lower.includes('column') ? 0.55 : 0.78,
    isGlazed ? 0.15 : lower.includes('column') ? 0.12 : 0.04,
    isGlazed ? { transparent: true, opacity: 0.48 } : undefined
  );
  const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
  bodyMesh.userData = { element: el };
  if (!isSoftwareGl) {
    bodyMesh.castShadow = !lower.includes('slab');
    bodyMesh.receiveShadow = true;
  }
  group.add(bodyMesh);

  // Secondary & accent architectural sub-parts for clear 3D readability
  if (lower.includes('wall')) {
    // Wall plinth baseboard + top cap trim
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.03, Math.min(0.14, h * 0.1), d + 0.03),
      makeMat(isSelected ? '#095A59' : '#64748B', 0.45, 0.12)
    );
    plinth.position.y = -h / 2 + Math.min(0.07, h * 0.05);
    group.add(plinth);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.02, Math.min(0.08, h * 0.05), d + 0.02),
      makeMat(isSelected ? '#14B8A6' : '#E2E8F0', 0.4, 0.08)
    );
    cap.position.y = h / 2 - Math.min(0.04, h * 0.025);
    group.add(cap);
  } else if (lower.includes('column')) {
    // Column pedestal base + structural capital collar
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(w * 1.22, Math.min(0.18, h * 0.1), d * 1.22),
      makeMat(isSelected ? '#0A5E5D' : '#475569', 0.4, 0.22)
    );
    base.position.y = -h / 2 + Math.min(0.09, h * 0.05);
    group.add(base);

    const capital = new THREE.Mesh(
      new THREE.BoxGeometry(w * 1.24, Math.min(0.16, h * 0.08), d * 1.24),
      makeMat(isSelected ? '#14B8A6' : '#64748B', 0.35, 0.25)
    );
    capital.position.y = h / 2 - Math.min(0.08, h * 0.04);
    group.add(capital);
  } else if (lower.includes('door')) {
    // Architectural door frame jambs + metallic handle
    const frameMat = makeMat('#334155', 0.35, 0.35);
    const header = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.09, d + 0.06), frameMat);
    header.position.y = h / 2;
    group.add(header);
    const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, d + 0.06), frameMat);
    leftJamb.position.x = -w / 2;
    group.add(leftJamb);
    const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, d + 0.06), frameMat);
    rightJamb.position.x = w / 2;
    group.add(rightJamb);
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.16, d + 0.12),
      makeMat('#E2E8F0', 0.2, 0.85)
    );
    handle.position.set(w * 0.32, -0.05, 0);
    group.add(handle);
  } else if (isGlazed) {
    // Window outer frame + center mullion + sill
    const mullionMat = makeMat(isSelected ? '#0F2537' : '#334155', 0.3, 0.45);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.08, d + 0.1), mullionMat);
    sill.position.y = -h / 2;
    group.add(sill);
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.07, d + 0.08), mullionMat);
    topBar.position.y = h / 2;
    group.add(topBar);
    const centerMullion = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, d + 0.04), mullionMat);
    group.add(centerMullion);
  } else if (lower.includes('slab')) {
    // Subtle structural edge rim on floor slab
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.04, Math.min(0.06, h * 0.35), d + 0.04),
      makeMat(isSelected ? '#0E7C7B' : '#94A3B8', 0.55, 0.15)
    );
    rim.position.y = h / 2 - Math.min(0.03, h * 0.18);
    group.add(rim);
  }

  // Crisp architectural edges
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(bodyGeom),
    new THREE.LineBasicMaterial({
      color: isSelected ? '#0F2537' : '#475569',
      transparent: true,
      opacity: isSelected ? 0.95 : 0.42,
      clippingPlanes: clipPlanes,
    })
  );
  group.add(edges);

  return { group, hitMesh: bodyMesh };
}

export function BimThreeViewer({
  version,
  elements,
  baselineVersion,
  liveIfcMeshes,
  selectedGlobalId,
  canEdit = true,
  isDirty = false,
  canUndo = false,
  savingEdit = false,
  onSelectElement,
  onUpdateElement,
  onAddElement,
  onDuplicateElement,
  onDeleteElement,
  onUndo,
  onSaveEditedVersion,
}: BimThreeViewerProps) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeTool, setActiveTool] = useState<BimEditTool>('select');
  const [showRawIfcMesh, setShowRawIfcMesh] = useState(true);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [sectionY, setSectionY] = useState(8);
  const [sectionX, setSectionX] = useState(12);
  const [sectionZ, setSectionZ] = useState(12);
  const [measurePoints, setMeasurePoints] = useState<[number, number, number][]>([]);
  const [addPreset, setAddPreset] = useState<AddElementPreset>('IfcWall');
  const [webglError, setWebglError] = useState<string | null>(null);

  // Refs for stable single-mount WebGL lifecycle
  const onSelectRef = useRef(onSelectElement);
  const activeToolRef = useRef<BimEditTool>(activeTool);
  useEffect(() => {
    onSelectRef.current = onSelectElement;
    activeToolRef.current = activeTool;
  }, [onSelectElement, activeTool]);

  const sceneCtxRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    modelRoot: THREE.Group;
    measureGroup: THREE.Group;
    interactables: THREE.Mesh[];
    clipPlanes: [THREE.Plane, THREE.Plane, THREE.Plane];
    isSoftwareGl: boolean;
    requestRender: () => void;
    applyCameraPreset: (preset: CameraPreset) => void;
  } | null>(null);

  const selectedElement =
    elements.find((e) => e.globalId === selectedGlobalId) || elements[0] || null;
  const hasLiveIfcMeshes = Boolean(liveIfcMeshes && liveIfcMeshes.length > 0);

  // 1. Mount WebGLRenderer & Scene ONCE
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      queueMicrotask(() => setWebglError('مرورگر فعلی از نمایش سه‌بعدی WebGL پشتیبانی نمی‌کند.'));
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 900, container.clientHeight || 620);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EBF2F6');
    scene.fog = new THREE.Fog('#EBF2F6', 32, 95);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      45,
      (container.clientWidth || 900) / (container.clientHeight || 620),
      0.1,
      250
    );
    camera.position.set(13, 10, 14);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.5, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 2.5;
    controls.maxDistance = 85;
    controls.update();

    // Balanced warm/cool studio lighting
    const hemi = new THREE.HemisphereLight('#F8FAFC', '#B6C5D1', 0.9);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#FFF8EC', 1.35);
    keyLight.position.set(14, 22, 12);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -16;
      keyLight.shadow.camera.right = 16;
      keyLight.shadow.camera.top = 16;
      keyLight.shadow.camera.bottom = -16;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#D8ECFF', 0.55);
    rimLight.position.set(-14, 10, -12);
    scene.add(rimLight);

    // Architectural drafting ground plane & grid
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: '#E2EBF0', roughness: 0.92, metalness: 0.02 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    if (!isSoftwareGl) ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(34, 34, '#94A3B8', '#CBD5E1');
    grid.position.y = -0.02;
    scene.add(grid);

    const axesHelper = new THREE.AxesHelper(2.2);
    axesHelper.position.set(-7.5, 0.02, -6);
    scene.add(axesHelper);

    const modelRoot = new THREE.Group();
    scene.add(modelRoot);
    const measureGroup = new THREE.Group();
    scene.add(measureGroup);

    const clipPlanes: [THREE.Plane, THREE.Plane, THREE.Plane] = [
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), 12),
      new THREE.Plane(new THREE.Vector3(0, -1, 0), 8),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), 12),
    ];

    // On-demand coalesced render scheduler with software-WebGL afterDraw pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const applyCameraPreset = (preset: CameraPreset) => {
      _tmpBox.setFromObject(modelRoot);
      if (_tmpBox.isEmpty()) {
        _tmpCenter.set(0, 1.5, 0);
        _tmpSize.set(10, 4, 8);
      } else {
        _tmpBox.getCenter(_tmpCenter);
        _tmpBox.getSize(_tmpSize);
      }
      const radius = Math.max(4, Math.hypot(_tmpSize.x, _tmpSize.y, _tmpSize.z) * 0.65);
      controls.target.copy(_tmpCenter);
      if (preset === 'top') {
        camera.position.set(_tmpCenter.x, _tmpCenter.y + radius * 1.9, _tmpCenter.z + 0.01);
      } else if (preset === 'front') {
        camera.position.set(_tmpCenter.x, _tmpCenter.y + radius * 0.25, _tmpCenter.z + radius * 1.85);
      } else if (preset === 'side') {
        camera.position.set(_tmpCenter.x + radius * 1.85, _tmpCenter.y + radius * 0.25, _tmpCenter.z);
      } else {
        camera.position.set(
          _tmpCenter.x + radius * 1.25,
          _tmpCenter.y + radius * 0.88,
          _tmpCenter.z + radius * 1.35
        );
      }
      controls.update();
      requestRender();
    };

    controls.addEventListener('change', requestRender);

    const ctxObj = {
      renderer,
      scene,
      camera,
      controls,
      modelRoot,
      measureGroup,
      interactables: [] as THREE.Mesh[],
      clipPlanes,
      isSoftwareGl,
      requestRender,
      applyCameraPreset,
    };
    sceneCtxRef.current = ctxObj;

    // Click raycasting (selection OR 2-point distance measurement)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const handlePointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(ctxObj.interactables, false);
      if (hits.length === 0) return;

      if (activeToolRef.current === 'measure') {
        const pt = hits[0].point;
        const p: [number, number, number] = [
          Math.round(pt.x * 100) / 100,
          Math.round(pt.y * 100) / 100,
          Math.round(pt.z * 100) / 100,
        ];
        setMeasurePoints((prev) => (prev.length >= 2 ? [p] : [...prev, p]));
        return;
      }

      const hitEl = hits[0].object.userData?.element as BimElementQuantity | undefined;
      if (hitEl && onSelectRef.current) {
        onSelectRef.current(hitEl);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(420, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      envTex.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
      renderer.dispose();
      sceneCtxRef.current = null;
    };
  }, []);

  // 2. Rebuild model geometry when elements / version / raw IFC meshes / selection / visibility change
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    // Clear previous model meshes & dispose resources
    while (ctx.modelRoot.children.length > 0) {
      const child = ctx.modelRoot.children[0];
      ctx.modelRoot.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
    }
    ctx.interactables = [];

    const useRawIfc = Boolean(hasLiveIfcMeshes && showRawIfcMesh && !isDirty);

    if (useRawIfc && liveIfcMeshes) {
      const elByExpress = new Map(elements.map((e) => [e.expressId, e]));
      for (const m of liveIfcMeshes) {
        const linkedEl = elByExpress.get(m.expressId);
        if (linkedEl && hiddenIds.includes(linkedEl.globalId)) continue;
        const isSel = Boolean(linkedEl && linkedEl.globalId === selectedGlobalId);

        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
        geom.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
        geom.setIndex(new THREE.BufferAttribute(m.indices, 1));
        geom.computeBoundingSphere();

        const [r, g, b, a] = m.color;
        const color = isSel ? new THREE.Color('#0E7C7B') : new THREE.Color(r, g, b);
        const mat = new THREE.MeshStandardMaterial({
          color,
          roughness: a < 0.9 ? 0.2 : 0.72,
          metalness: 0.08,
          transparent: a < 0.95,
          opacity: a < 0.95 ? Math.max(0.35, a) : 1,
          side: THREE.DoubleSide,
          clippingPlanes: ctx.clipPlanes,
        });
        const mesh = new THREE.Mesh(geom, mat);
        if (linkedEl) {
          mesh.userData = { element: linkedEl };
          ctx.interactables.push(mesh);
        }
        ctx.modelRoot.add(mesh);
      }
    } else {
      const baselineByGid = new Map((baselineVersion?.elements ?? []).map((e) => [e.globalId, e]));
      for (const el of elements) {
        if (hiddenIds.includes(el.globalId)) continue;
        const baseEl = baselineByGid.get(el.globalId);
        const isSelected = el.globalId === selectedGlobalId;
        const isRelocated = Boolean(
          baseEl &&
            Math.hypot(
              baseEl.position[0] - el.position[0],
              baseEl.position[1] - el.position[1],
              baseEl.position[2] - el.position[2]
            ) >= 0.05
        );
        const isQtyChanged = Boolean(baseEl && Math.abs(baseEl.value - el.value) > 0.01);
        const isAdded = Boolean(baselineVersion && !baseEl);

        const { group, hitMesh } = buildArchitecturalElementGroup(el, {
          isSelected,
          isRelocated,
          isQtyChanged,
          isAdded,
          clipPlanes: ctx.clipPlanes,
          isSoftwareGl: ctx.isSoftwareGl,
        });
        ctx.modelRoot.add(group);
        ctx.interactables.push(hitMesh);

        // Translucent ghost outline at baseline position when relocated
        if (isRelocated && baseEl) {
          const ghostGeom = new THREE.BoxGeometry(
            Math.max(0.14, baseEl.dimensions[0]),
            Math.max(0.14, baseEl.dimensions[1]),
            Math.max(0.14, baseEl.dimensions[2])
          );
          const ghostEdges = new THREE.LineSegments(
            new THREE.EdgesGeometry(ghostGeom),
            new THREE.LineBasicMaterial({
              color: '#EA580C',
              transparent: true,
              opacity: 0.78,
              clippingPlanes: ctx.clipPlanes,
            })
          );
          ghostEdges.position.set(baseEl.position[0], baseEl.position[1], baseEl.position[2]);
          ctx.modelRoot.add(ghostEdges);
        }
      }
    }

    ctx.requestRender();
  }, [elements, baselineVersion, liveIfcMeshes, hasLiveIfcMeshes, showRawIfcMesh, isDirty, selectedGlobalId, hiddenIds]);

  // 3. Auto-fit camera cleanly when switching model version
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.applyCameraPreset('fit');
  }, [version.id, hasLiveIfcMeshes]);

  // 4. Sync 3D Section Box clipping planes
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.clipPlanes[0].constant = sectionX;
    ctx.clipPlanes[1].constant = sectionY;
    ctx.clipPlanes[2].constant = sectionZ;
    ctx.requestRender();
  }, [sectionX, sectionY, sectionZ]);

  // 5. Render 2-point distance measurement markers & line
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    while (ctx.measureGroup.children.length > 0) {
      const ch = ctx.measureGroup.children[0];
      ctx.measureGroup.remove(ch);
      if (ch instanceof THREE.Mesh || ch instanceof THREE.Line) {
        ch.geometry?.dispose();
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
        else ch.material?.dispose();
      }
    }
    const sphereGeom = new THREE.SphereGeometry(0.12, 12, 12);
    const sphereMat = new THREE.MeshStandardMaterial({ color: '#E11D48', roughness: 0.3 });
    for (const pt of measurePoints) {
      const m = new THREE.Mesh(sphereGeom, sphereMat);
      m.position.set(pt[0], pt[1], pt[2]);
      ctx.measureGroup.add(m);
    }
    if (measurePoints.length === 2) {
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...measurePoints[0]),
        new THREE.Vector3(...measurePoints[1]),
      ]);
      const line = new THREE.Line(
        lineGeom,
        new THREE.LineBasicMaterial({ color: '#E11D48', linewidth: 2 })
      );
      ctx.measureGroup.add(line);
    }
    ctx.requestRender();
  }, [measurePoints]);

  const measuredDistance =
    measurePoints.length === 2
      ? Math.round(
          Math.hypot(
            measurePoints[1][0] - measurePoints[0][0],
            measurePoints[1][1] - measurePoints[0][1],
            measurePoints[1][2] - measurePoints[0][2]
          ) * 100
        ) / 100
      : null;

  const handleQuickAdd = () => {
    if (!onAddElement) return;
    const presetConfig: Record<
      AddElementPreset,
      { label: string; pos: [number, number, number]; dim: [number, number, number] }
    > = {
      IfcWall: { label: 'دیوار جدید معماری', pos: [0, 1.5, 1.6], dim: [4.2, 3.0, 0.22] },
      IfcColumn: { label: 'ستون سازه‌ای جدید', pos: [2.4, 1.5, 0], dim: [0.45, 3.0, 0.45] },
      IfcSlab: { label: 'دال / سکوی جدید', pos: [0, 0.14, 0], dim: [5.0, 0.26, 4.0] },
      IfcDoor: { label: 'درب جدید', pos: [0, 1.05, 3.6], dim: [1.1, 2.1, 0.18] },
      IfcWindow: { label: 'پنجره جدید نما', pos: [2.2, 1.8, 3.6], dim: [1.8, 1.3, 0.16] },
      IfcBeam: { label: 'تیر سقف جدید', pos: [0, 2.95, 0], dim: [6.0, 0.35, 0.3] },
    };
    const cfg = presetConfig[addPreset];
    const calc = computeElementTakeoffValue(addPreset, cfg.dim);
    const gid = `NEW_${Date.now().toString(36).toUpperCase()}`;
    onAddElement({
      globalId: gid,
      expressId: Math.floor(1000 + Math.random() * 8000),
      name: `${cfg.label} #${elements.length + 1}`,
      ifcType: addPreset,
      storey: 'طبقه همکف',
      quantityType: calc.quantityType,
      originalUnit: calc.originalUnit,
      normalizedUnit: calc.normalizedUnit,
      value: calc.value,
      source: 'geometry_derived',
      position: cfg.pos,
      dimensions: cfg.dim,
    });
  };

  const nudgeSelected = (dx: number, dy: number, dz: number) => {
    if (!selectedElement || !onUpdateElement) return;
    onUpdateElement(selectedElement.globalId, (el) => ({
      ...el,
      position: [
        Math.round((el.position[0] + dx) * 100) / 100,
        Math.round((el.position[1] + dy) * 100) / 100,
        Math.round((el.position[2] + dz) * 100) / 100,
      ],
    }));
  };

  const updateDimension = (axisIndex: 0 | 1 | 2, nextVal: number) => {
    if (!selectedElement || !onUpdateElement || !Number.isFinite(nextVal)) return;
    const clamped = Math.max(0.1, Math.min(80, Math.round(nextVal * 100) / 100));
    onUpdateElement(selectedElement.globalId, (el) => {
      const nextDims: [number, number, number] = [...el.dimensions] as [number, number, number];
      nextDims[axisIndex] = clamped;
      const calc = computeElementTakeoffValue(el.ifcType, nextDims);
      return {
        ...el,
        dimensions: nextDims,
        value: calc.value,
        quantityType: calc.quantityType,
        normalizedUnit: calc.normalizedUnit,
      };
    });
  };

  const updatePosition = (axisIndex: 0 | 1 | 2, nextVal: number) => {
    if (!selectedElement || !onUpdateElement || !Number.isFinite(nextVal)) return;
    const clamped = Math.max(-200, Math.min(200, Math.round(nextVal * 100) / 100));
    onUpdateElement(selectedElement.globalId, (el) => {
      const nextPos: [number, number, number] = [...el.position] as [number, number, number];
      nextPos[axisIndex] = clamped;
      return { ...el, position: nextPos };
    });
  };

  const toggleHidden = (gid: string) => {
    setHiddenIds((prev) =>
      prev.includes(gid) ? prev.filter((id) => id !== gid) : [...prev, gid]
    );
  };

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-[#EBF2F6] overflow-hidden shadow-sm ${
        isFullscreen ? 'fixed inset-3 z-50 flex flex-col shadow-2xl' : 'relative'
      }`}
    >
      {/* Top Architectural Toolbar (solid bg — zero backdrop-filter over WebGL) */}
      <div className="px-3.5 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-[#0F2537] flex-wrap">
          <Layers className="w-4 h-4 text-[#0E7C7B]" />
          <span>
            {version.modelName} — نسخه {toPersianDigits(version.versionNumber)}
          </span>
          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium">
            {version.sourceSoftware || version.schemaVersion}
          </span>
          {hasLiveIfcMeshes && !isDirty && (
            <button
              type="button"
              onClick={() => setShowRawIfcMesh((v) => !v)}
              className="px-2 py-0.5 rounded border border-[#0E7C7B]/40 bg-[#E6F6F3] text-[#0D7A72] text-[11px] font-semibold"
            >
              {showRawIfcMesh ? 'نمایش: هندسه خام IFC' : 'نمایش: المان‌های قابل‌ویرایش'}
            </button>
          )}
        </div>

        {/* Camera Presets + Fullscreen */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'fit', label: 'جاگذاری کامل' },
              { id: 'iso', label: 'ایزومتریک' },
              { id: 'top', label: 'بالا' },
              { id: 'front', label: 'جلو' },
              { id: 'side', label: 'جانبی' },
            ] as const
          ).map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => sceneCtxRef.current?.applyCameraPreset(cam.id)}
              className="px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-medium"
            >
              {cam.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSectionX(12);
              setSectionY(8);
              setSectionZ(12);
              setMeasurePoints([]);
              setHiddenIds([]);
              sceneCtxRef.current?.applyCameraPreset('fit');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-medium"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازنشانی</span>
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F2537] text-white text-[11px] font-semibold hover:bg-slate-800"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? 'خروج از تمام‌صفحه' : 'نمای تمام‌صفحه'}</span>
          </button>
        </div>
      </div>

      {/* BIM Editing Tool Ribbon */}
      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'select', label: 'انتخاب', icon: MousePointer2 },
              { id: 'move', label: 'جابجایی / ابعاد', icon: Move },
              { id: 'measure', label: 'اندازه‌گیری فاصله', icon: Ruler },
              { id: 'section', label: 'برش سه‌بعدی', icon: Scissors },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTool(t.id);
                  if (t.id !== 'measure') setMeasurePoints([]);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#0E7C7B] text-white border-[#0E7C7B]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}

          {canEdit && (
            <div className="flex items-center gap-1 pr-2 border-r border-slate-300">
              <select
                aria-label="نوع عنصر جدید"
                value={addPreset}
                onChange={(e) => setAddPreset(e.target.value as AddElementPreset)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
              >
                <option value="IfcWall">دیوار (Wall)</option>
                <option value="IfcColumn">ستون (Column)</option>
                <option value="IfcSlab">دال کف (Slab)</option>
                <option value="IfcDoor">درب (Door)</option>
                <option value="IfcWindow">پنجره (Window)</option>
                <option value="IfcBeam">تیر (Beam)</option>
              </select>
              <button
                type="button"
                onClick={handleQuickAdd}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F2537] text-white text-[11px] font-semibold hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن عنصر</span>
              </button>
            </div>
          )}
        </div>

        {/* Undo + Save Edited Model */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {hiddenIds.length > 0 && (
            <button
              type="button"
              onClick={() => setHiddenIds([])}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>نمایش همه ({toPersianDigits(hiddenIds.length)} مخفی)</span>
            </button>
          )}
          {canEdit && canUndo && onUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>واگرد</span>
            </button>
          )}
          {canEdit && isDirty && onSaveEditedVersion && (
            <button
              type="button"
              disabled={savingEdit}
              onClick={onSaveEditedVersion}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0E7C7B] text-white text-[11px] font-bold hover:bg-[#0A6261] disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingEdit ? 'در حال ذخیره...' : 'ذخیره مدل ویرایش‌شده (نسخه جدید)'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Dedicated Unobstructed Enlarged 3D WebGL Viewport */}
      {webglError ? (
        <div className="h-[620px] flex items-center justify-center p-6 text-xs text-slate-600">
          {webglError}
        </div>
      ) : (
        <div
          ref={canvasMountRef}
          data-testid="bim-webgl-viewport"
          className={`w-full cursor-grab active:cursor-grabbing ${
            isFullscreen ? 'flex-1 min-h-[65vh]' : 'h-[620px]'
          }`}
        />
      )}

      {/* Collapsible Bottom Inspector & Editor Dock (Zero side-panel occlusion) */}
      <div className="bg-white border-t border-slate-200 px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#0F2537] flex items-center gap-2 flex-wrap">
            <Box className="w-4 h-4 text-[#0E7C7B]" />
            <span>عنصر انتخاب‌شده:</span>
            {selectedElement ? (
              <>
                <span className="text-[#0E7C7B]">{selectedElement.name}</span>
                <span className="text-[11px] text-slate-500 font-mono" dir="ltr">
                  ({selectedElement.ifcType} · {toPersianDigits(selectedElement.value)} {selectedElement.normalizedUnit})
                </span>
              </>
            ) : (
              <span className="text-slate-400">روی یکی از اجزای مدل کلیک کنید</span>
            )}
            {activeTool === 'measure' && (
              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[11px] font-semibold">
                {measuredDistance !== null
                  ? `فاصله اندازه‌گیری‌شده: ${toPersianDigits(measuredDistance)} متر`
                  : measurePoints.length === 1
                    ? 'نقطه اول ثبت شد — روی نقطه دوم در مدل کلیک کنید'
                    : 'روی دو نقطه از مدل کلیک کنید تا فاصله دقیق محاسبه شود'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {canEdit && selectedElement && (
              <>
                <button
                  type="button"
                  onClick={() => toggleHidden(selectedElement.globalId)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[11px] text-slate-600 hover:bg-slate-50"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>مخفی</span>
                </button>
                {onDuplicateElement && (
                  <button
                    type="button"
                    onClick={() => onDuplicateElement(selectedElement.globalId)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[11px] text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>تکثیر</span>
                  </button>
                )}
                {onDeleteElement && (
                  <button
                    type="button"
                    onClick={() => onDeleteElement(selectedElement.globalId)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-200 text-[11px] text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-slate-600 hover:text-[#0F2537] font-semibold"
            >
              <span>{dockCollapsed ? 'بازکردن پنل ویرایش' : 'جمع‌کردن پنل'}</span>
              {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {!dockCollapsed && (
          <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-2.5 text-xs">
            {/* Live 3D Section Cut Sliders */}
            {activeTool === 'section' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 rounded-lg p-2.5 border border-slate-200">
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-700">
                    <span>برش افقی ارتفاع (Y)</span>
                    <span className="tabular-nums">{toPersianDigits(sectionY)} متر</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={8}
                    step={0.25}
                    value={sectionY}
                    onChange={(e) => setSectionY(Number(e.target.value))}
                    className="w-full accent-[#0E7C7B]"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-700">
                    <span>برش طولی (X)</span>
                    <span className="tabular-nums">{toPersianDigits(sectionX)} متر</span>
                  </div>
                  <input
                    type="range"
                    min={-8}
                    max={12}
                    step={0.5}
                    value={sectionX}
                    onChange={(e) => setSectionX(Number(e.target.value))}
                    className="w-full accent-[#0E7C7B]"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-700">
                    <span>برش عرضی (Z)</span>
                    <span className="tabular-nums">{toPersianDigits(sectionZ)} متر</span>
                  </div>
                  <input
                    type="range"
                    min={-8}
                    max={12}
                    step={0.5}
                    value={sectionZ}
                    onChange={(e) => setSectionZ(Number(e.target.value))}
                    className="w-full accent-[#0E7C7B]"
                  />
                </label>
              </div>
            )}

            {/* Selected Element Live Property Editor */}
            {selectedElement && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-3">
                  <label className="block text-[11px] text-slate-500 mb-1">نام عنصر</label>
                  <input
                    disabled={!canEdit}
                    value={selectedElement.name}
                    onChange={(e) =>
                      onUpdateElement?.(selectedElement.globalId, (el) => ({
                        ...el,
                        name: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>

                {/* Position X/Y/Z + Quick Nudge */}
                <div className="md:col-span-4 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">موقعیت مرکز X / Y / Z (متر)</span>
                    {canEdit && (
                      <div className="flex items-center gap-1 text-[10px]">
                        <button type="button" onClick={() => nudgeSelected(-0.5, 0, 0)} className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200">-X</button>
                        <button type="button" onClick={() => nudgeSelected(0.5, 0, 0)} className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200">+X</button>
                        <button type="button" onClick={() => nudgeSelected(0, 0, -0.5)} className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200">-Z</button>
                        <button type="button" onClick={() => nudgeSelected(0, 0, 0.5)} className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200">+Z</button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5" dir="ltr">
                    {([0, 1, 2] as const).map((idx) => (
                      <input
                        key={idx}
                        type="number"
                        step="0.25"
                        disabled={!canEdit}
                        value={selectedElement.position[idx]}
                        onChange={(e) => updatePosition(idx, Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs font-mono"
                      />
                    ))}
                  </div>
                </div>

                {/* Dimensions W / H / D */}
                <div className="md:col-span-3 space-y-1">
                  <span className="block text-[11px] text-slate-500">ابعاد طول / ارتفاع / ضخامت (متر)</span>
                  <div className="grid grid-cols-3 gap-1.5" dir="ltr">
                    {([0, 1, 2] as const).map((idx) => (
                      <input
                        key={idx}
                        type="number"
                        step="0.1"
                        min="0.1"
                        disabled={!canEdit}
                        value={selectedElement.dimensions[idx]}
                        onChange={(e) => updateDimension(idx, Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs font-mono"
                      />
                    ))}
                  </div>
                </div>

                {/* Live Calculated Takeoff */}
                <div className="md:col-span-2 bg-[#E6F6F3] rounded-lg px-3 py-1.5 border border-[#99DDD6]">
                  <span className="block text-[10px] text-[#0B5D56]">متره محاسبه‌شده</span>
                  <span className="font-bold text-sm text-[#0F2537] tabular-nums">
                    {toPersianDigits(selectedElement.value)} {selectedElement.normalizedUnit}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
