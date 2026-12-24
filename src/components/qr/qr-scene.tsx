"use client";

/**
 * A QR-style code built from solid blocks: they fly in, settle into the code,
 * and the slab turns with the pointer or a drag. Decorative only, so it does
 * not encode anything and is hidden from assistive technology.
 */
import { useEffect, useRef, useState } from "react";
import type * as Three from "three";

const SIZE = 21;

/** Finder squares in three corners, a fixed pseudo-random fill elsewhere. */
function modules() {
  const cells: { x: number; y: number; finder: boolean; seed: number }[] = [];
  let state = 1988;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const corner = [[0, 0], [SIZE - 7, 0], [0, SIZE - 7]].find(
        ([cx, cy]) => x >= cx - 1 && x <= cx + 7 && y >= cy - 1 && y <= cy + 7,
      );
      let on = random() > 0.52;
      let finder = false;
      if (corner) {
        const dx = x - corner[0];
        const dy = y - corner[1];
        const inside = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        const ring = dx === 0 || dx === 6 || dy === 0 || dy === 6;
        const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
        on = finder = inside && (ring || core);
      }
      if (on) cells.push({ x, y, finder, seed: random() });
    }
  }
  return cells;
}

/** Any CSS color (including oklch) as sRGB, via a one-pixel canvas. */
function cssColor(name: string, fallback: string): string {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) return fallback;
  context.fillStyle = fallback;
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

export function QrScene({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let cleanup = () => {};

    const start = async () => {
      const THREE: typeof Three = await import("three");
      if (disposed) return;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab";
      element.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
      camera.position.set(0, 0, 50);

      scene.add(new THREE.HemisphereLight(0xffffff, 0x222233, 1.5));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(-14, 18, 26);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 });
      sun.shadow.radius = 4;
      scene.add(sun);
      const rim = new THREE.PointLight(0xffffff, 500, 80);
      rim.position.set(16, -10, 12);
      scene.add(rim);

      const slab = new THREE.Group();
      scene.add(slab);
      const plateMaterial = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 });
      const plateGeometry = new THREE.BoxGeometry(SIZE + 2.4, SIZE + 2.4, 1.2);
      const plate = new THREE.Mesh(plateGeometry, plateMaterial);
      plate.position.z = -0.6;
      plate.receiveShadow = true;
      slab.add(plate);

      const cells = modules();
      const blockGeometry = new THREE.BoxGeometry(0.86, 0.86, 1);
      const blockMaterial = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.25 });
      const accentMaterial = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.3 });
      const groups = [false, true].map((finder) => {
        const list = cells.filter((cell) => cell.finder === finder);
        const mesh = new THREE.InstancedMesh(blockGeometry, finder ? accentMaterial : blockMaterial, list.length);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        slab.add(mesh);
        return { mesh, list };
      });

      const paint = () => {
        const dark = document.documentElement.classList.contains("dark");
        const accent = cssColor("--primary", "#ff355e");
        plateMaterial.color.set(dark ? "#10161f" : "#fffaf5");
        blockMaterial.color.set(dark ? "#d9e6f5" : "#1b1517");
        accentMaterial.color.set(accent);
        rim.color.set(accent);
      };
      paint();

      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const dummy = new THREE.Object3D();
      const pointer = { x: 0, y: 0 };
      const drag = { active: false, x: 0, y: 0, spinX: 0, spinY: 0 };
      let began = 0;

      const draw = (now: number) => {
        began ||= now;
        const t = still ? 10 : (now - began) / 1000;
        for (const { mesh, list } of groups) {
          list.forEach((cell, index) => {
            // Each block starts scattered and lands at its own moment.
            const p = Math.min(1, Math.max(0, (t - cell.seed * 0.9) / 1.3));
            const away = (1 - p) ** 3;
            const wave = still ? 0 : Math.sin(t * 1.4 + (cell.x + cell.y) * 0.33) * 0.22;
            const height = (cell.finder ? 2.3 : 0.7 + cell.seed * 1.5) + wave;
            const x = cell.x - (SIZE - 1) / 2;
            const y = (SIZE - 1) / 2 - cell.y;
            dummy.position.set(x * (1 + away * 1.4), y * (1 + away * 1.4), height / 2 + away * (8 + cell.seed * 26));
            dummy.rotation.set(away * cell.seed * 6, away * (1 - cell.seed) * 6, 0);
            dummy.scale.set(1, 1, height);
            dummy.updateMatrix();
            mesh.setMatrixAt(index, dummy.matrix);
          });
          mesh.instanceMatrix.needsUpdate = true;
        }
        if (!drag.active) {
          drag.spinX *= 0.95;
          drag.spinY *= 0.95;
        }
        const sway = still ? 0 : Math.sin(t * 0.45) * 0.16;
        const targetX = -0.62 + pointer.y * 0.22 + drag.spinX;
        const targetY = 0.34 + sway + pointer.x * 0.35 + drag.spinY;
        const ease = still ? 1 : 0.08;
        slab.rotation.x += (targetX - slab.rotation.x) * ease;
        slab.rotation.y += (targetY - slab.rotation.y) * ease;
        slab.rotation.z = -0.12;
        slab.position.y = still ? 0 : Math.sin(t * 0.9) * 0.35;
        renderer.render(scene, camera);
      };

      let frame = 0;
      let visible = true;
      const loop = (now: number) => {
        draw(now);
        frame = visible && !still ? requestAnimationFrame(loop) : 0;
      };
      const wake = () => {
        if (still) draw(performance.now());
        else if (!frame && visible) frame = requestAnimationFrame(loop);
      };

      const resize = new ResizeObserver(() => {
        const { clientWidth: w, clientHeight: h } = element;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Keep the whole slab in view in narrow boxes too.
        camera.position.z = 54 / Math.min(1, w / h);
        camera.updateProjectionMatrix();
        wake();
      });
      resize.observe(element);
      const sight = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        wake();
      });
      sight.observe(element);
      const theme = new MutationObserver(() => {
        paint();
        wake();
      });
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

      const move = (event: PointerEvent) => {
        if (still || event.pointerType !== "mouse") return;
        pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
        pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      };
      const down = (event: PointerEvent) => {
        Object.assign(drag, { active: true, x: event.clientX, y: event.clientY });
        renderer.domElement.setPointerCapture(event.pointerId);
      };
      const slide = (event: PointerEvent) => {
        if (!drag.active) return;
        drag.spinY += (event.clientX - drag.x) * 0.008;
        drag.spinX += (event.clientY - drag.y) * 0.006;
        drag.x = event.clientX;
        drag.y = event.clientY;
        wake();
      };
      const up = () => {
        drag.active = false;
      };
      window.addEventListener("pointermove", move, { passive: true });
      renderer.domElement.addEventListener("pointerdown", down);
      renderer.domElement.addEventListener("pointermove", slide);
      renderer.domElement.addEventListener("pointerup", up);
      renderer.domElement.addEventListener("pointercancel", up);
      wake();

      cleanup = () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        sight.disconnect();
        theme.disconnect();
        window.removeEventListener("pointermove", move);
        groups.forEach(({ mesh }) => mesh.dispose());
        [plateGeometry, blockGeometry, plateMaterial, blockMaterial, accentMaterial].forEach((item) => item.dispose());
        renderer.dispose();
        renderer.domElement.remove();
      };
    };

    start().catch(() => setFailed(true));
    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  // Without WebGL the column simply closes up.
  if (failed) return null;
  return <div ref={host} aria-hidden data-testid="qr-scene" className={className} />;
}
