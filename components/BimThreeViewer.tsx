'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RotateCcw, ChevronUp, ChevronDown, Layers } from 'lucide-react';
import type { BimElementQuantity, BimModelVersion } from '@/lib/types';
import { toPersianDigits } from '@/lib/jalali';

interface BimThreeViewerProps {
  version: BimModelVersion;
  baselineVersion?: BimModelVersion;
  selectedGlobalId?: string | null;
  onSelectElement?: (element: BimElementQuantity) => void;
}

export function BimThreeViewer({
  version,
  baselineVersion,
  selectedGlobalId,
  onSelectElement,
}: BimThreeViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const selectedElement =
    version.elements.find((e) => e.globalId === selectedGlobalId) || version.elements[0] || null;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      queueMicrotask(() =>
        setWebglError('مرورگر فعلی از نمایش سه‌بعدی WebGL پشتیبانی نمی‌کند.')
      );
      return;
    }

    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|Software/i.test(rendererStr);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(container.clientWidth || 720, container.clientHeight || 420);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EDF4F7');

    // Architectural neutral environment via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(
      45,
      (container.clientWidth || 720) / (container.clientHeight || 420),
      0.1,
      120
    );
    camera.position.set(10.5, 8.2, 11.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.4, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 4;
    controls.maxDistance = 30;
    controls.update();

    // Lighting
    const hemi = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 0.85);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight('#fffbf0', 1.25);
    dir.position.set(12, 18, 10);
    if (!isSoftwareGl) {
      dir.castShadow = true;
      dir.shadow.mapSize.set(1024, 1024);
    }
    scene.add(dir);

    // Architectural grid & plinth
    const grid = new THREE.GridHelper(22, 22, '#94a3b8', '#cbd5e1');
    grid.position.y = -0.14;
    scene.add(grid);

    const interactables: THREE.Mesh[] = [];
    const baselineByGid = new Map((baselineVersion?.elements ?? []).map((e) => [e.globalId, e]));

    // Build IFC elements cleanly with architectural palette
    for (const el of version.elements) {
      const [w, h, d] = el.dimensions;
      const [x, y, z] = el.position;
      const baseEl = baselineByGid.get(el.globalId);
      const isSelected = el.globalId === selectedGlobalId;
      const isRelocated =
        baseEl &&
        Math.hypot(baseEl.position[0] - x, baseEl.position[1] - y, baseEl.position[2] - z) >= 0.05;
      const isQtyChanged = baseEl && Math.abs(baseEl.value - el.value) > 0.01;
      const isAdded = baselineVersion && !baseEl;

      let baseColor = '#CBD5E1';
      if (el.ifcType === 'IfcSlab') baseColor = '#D6E0E7';
      else if (el.ifcType === 'IfcOpeningElement') baseColor = '#38BDF8';
      else if (isSelected) baseColor = '#0E7C7B';
      else if (isRelocated) baseColor = '#D97706';
      else if (isQtyChanged || isAdded) baseColor = '#0D9488';
      else baseColor = '#B4C6D4';

      const geom = new THREE.BoxGeometry(Math.max(0.15, w), Math.max(0.15, h), Math.max(0.15, d));
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: el.ifcType === 'IfcOpeningElement' ? 0.25 : 0.68,
        metalness: el.ifcType === 'IfcOpeningElement' ? 0.15 : 0.05,
        transparent: el.ifcType === 'IfcOpeningElement',
        opacity: el.ifcType === 'IfcOpeningElement' ? 0.55 : 1,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(x, y, z);
      mesh.userData = { element: el };
      if (!isSoftwareGl) {
        mesh.castShadow = el.ifcType !== 'IfcSlab';
        mesh.receiveShadow = true;
      }
      scene.add(mesh);
      interactables.push(mesh);

      // Clean wireframe edges for architectural clarity
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geom),
        new THREE.LineBasicMaterial({
          color: isSelected ? '#0F2537' : '#475569',
          transparent: true,
          opacity: isSelected ? 0.95 : 0.45,
        })
      );
      edges.position.copy(mesh.position);
      scene.add(edges);

      // Show translucent ghost outline at baseline position when element was relocated
      if (isRelocated && baseEl) {
        const ghostGeom = new THREE.BoxGeometry(
          Math.max(0.15, baseEl.dimensions[0]),
          Math.max(0.15, baseEl.dimensions[1]),
          Math.max(0.15, baseEl.dimensions[2])
        );
        const ghostEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(ghostGeom),
          new THREE.LineBasicMaterial({ color: '#EA580C', transparent: true, opacity: 0.75 })
        );
        ghostEdges.position.set(baseEl.position[0], baseEl.position[1], baseEl.position[2]);
        scene.add(ghostEdges);
      }
    }

    // On-demand render scheduler (fast and software-WebGL safe)
    let frameRequested = false;
    const renderScene = () => {
      frameRequested = false;
      controls.update();
      renderer.render(scene, camera);
    };
    const requestRender = () => {
      if (!frameRequested) {
        frameRequested = true;
        window.requestAnimationFrame(renderScene);
      }
    };

    controls.addEventListener('change', requestRender);
    resetViewRef.current = () => {
      camera.position.set(10.5, 8.2, 11.5);
      controls.target.set(0, 1.4, 0);
      controls.update();
      requestRender();
    };

    // Pointer click raycasting for element selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const hitEl = hits[0].object.userData?.element as BimElementQuantity | undefined;
        if (hitEl && onSelectElement) {
          onSelectElement(hitEl);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(300, container.clientWidth);
      const h = Math.max(300, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    // Initial synchronous draw so headless verification captures immediately
    renderScene();

    return () => {
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      pmrem.dispose();
      envTex.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
      renderer.dispose();
    };
  }, [version, baselineVersion, selectedGlobalId, onSelectElement]);

  return (
    <div className="relative rounded-xl border border-slate-200 bg-[#EDF4F7] overflow-hidden">
      {/* Compact top bar — solid background, no backdrop-filter over WebGL */}
      <div className="px-3.5 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[#0F2537]">
          <Layers className="w-4 h-4 text-[#0E7C7B]" />
          <span>
            {version.modelName} — نسخه {toPersianDigits(version.versionNumber)} ({version.schemaVersion})
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0D9488] inline-block" /> تغییر متراژ / جدید
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706] inline-block" /> جابجایی مکانی
          </span>
          <button
            type="button"
            onClick={() => resetViewRef.current?.()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازنشانی نما</span>
          </button>
        </div>
      </div>

      {/* Interactive 3D Viewport */}
      {webglError ? (
        <div className="h-[390px] flex items-center justify-center p-6 text-xs text-slate-600">
          {webglError}
        </div>
      ) : (
        <div ref={containerRef} className="w-full h-[390px] cursor-grab active:cursor-grabbing" />
      )}

      {/* Collapsible Bottom Inspector Dock (solid bg, never obscuring full canvas) */}
      <div className="bg-white border-t border-slate-200 px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-[#0F2537] flex items-center gap-2 flex-wrap">
            <span>عنصر انتخاب‌شده:</span>
            {selectedElement ? (
              <>
                <span className="text-[#0E7C7B]">{selectedElement.name}</span>
                <span className="text-[11px] text-slate-500 font-mono" dir="ltr">
                  ({selectedElement.ifcType} · {selectedElement.globalId.slice(0, 10)}…)
                </span>
              </>
            ) : (
              <span className="text-slate-400">روی یکی از اجزای مدل کلیک کنید</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-slate-600 hover:text-[#0F2537]"
          >
            <span>{dockCollapsed ? 'نمایش جزئیات' : 'جمع‌کردن'}</span>
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {!dockCollapsed && selectedElement && (
          <div className="mt-2 pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div>
              <span className="text-slate-500 block text-[11px]">مقدار متره</span>
              <span className="font-bold text-[#0F2537] tabular-nums">
                {toPersianDigits(selectedElement.value)} {selectedElement.normalizedUnit}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">طبقه / موقعیت</span>
              <span className="font-medium text-slate-700">{selectedElement.storey}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">منبع استخراج</span>
              <span className="font-medium text-[#0D7A72]">
                {selectedElement.source === 'ifc_model'
                  ? 'مدل IFC'
                  : selectedElement.source === 'geometry_derived'
                    ? 'محاسبه‌شده از هندسه'
                    : 'اصلاح دستی'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">مختصات مرکز (متر)</span>
              <span className="font-mono text-[11px] text-slate-600" dir="ltr">
                ({selectedElement.position.join(', ')})
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
