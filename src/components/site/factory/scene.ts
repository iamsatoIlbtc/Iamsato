import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

/**
 * The Mine Hall: a decorative WebGL illustration of an industrial hall in the Cold War idiom.
 * It is NOT a data visualisation. Nothing in it reads from, or represents, live protocol state.
 */

export type FactoryOptions = {
  variant: "hero" | "strip";
  seed: number;
  reducedMotion: boolean;
  /** 0 = dead hall, 1 = full production. Default 1. */
  power?: number;
  /** Keep the furnace centred instead of pushing it right to make room for a headline. */
  centered?: boolean;
};

export type FactoryHandle = {
  dispose: () => void;
  /** Ease the hall towards a power level (0..1). */
  setPower: (p: number) => void;
  /** A one-off flash and burst of sparks, for feedback on a player action. */
  kick: () => void;
};

const PAL = {
  bg: 0x10100e,
  red: 0xa52c23,
  redHot: 0xd9462f,
  cream: 0xf1dcb3,
  bronze: 0x665047,
  green: 0x84b98a,
  gold: 0xd6a94a,
} as const;

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) draw(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function radialTexture(stops: [number, string][]): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, col] of stops) grad.addColorStop(o, col);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

/** Spur gear, axis along Z, teeth symmetric around angle i*step so meshing phase is easy to compute. */
function makeGear(
  teeth: number,
  pitchR: number,
  module: number,
  depth: number,
  lightHoles: number,
): THREE.BufferGeometry {
  const outer = pitchR + module * 0.95;
  const root = pitchR - module * 1.2;
  const step = (Math.PI * 2) / teeth;
  const shape = new THREE.Shape();
  let first = true;
  for (let i = 0; i < teeth; i++) {
    const c = i * step;
    const pts: [number, number][] = [
      [root, c - 0.27 * step],
      [outer, c - 0.15 * step],
      [outer, c + 0.15 * step],
      [root, c + 0.27 * step],
    ];
    for (const [r, a] of pts) {
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (first) {
        shape.moveTo(x, y);
        first = false;
      } else shape.lineTo(x, y);
    }
  }
  shape.closePath();
  const hub = new THREE.Path();
  hub.absarc(0, 0, pitchR * 0.16, 0, Math.PI * 2, true);
  shape.holes.push(hub);
  for (let i = 0; i < lightHoles; i++) {
    const a = (i / lightHoles) * Math.PI * 2;
    const p = new THREE.Path();
    p.absarc(
      Math.cos(a) * pitchR * 0.56,
      Math.sin(a) * pitchR * 0.56,
      pitchR * 0.17,
      0,
      Math.PI * 2,
      true,
    );
    shape.holes.push(p);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 1,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

function box(
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  rotZ = 0,
  rotY = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotZ) g.rotateZ(rotZ);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? new THREE.BufferGeometry();
}

/** A torii-style portal in red lacquer: round leaning columns, two tie beams and an upswept top beam. */
function makeTorii(width: number, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hw = width / 2;
  for (const s of [-1, 1]) {
    const col = new THREE.CylinderGeometry(0.5, 0.64, height + 0.2, 16);
    col.rotateZ(s * 0.028); // lean inward
    col.translate(s * hw, (height + 0.2) / 2, 0);
    parts.push(col);
    parts.push(box(1.7, 0.7, 1.7, s * hw, 0.35, 0)); // stone footing
  }
  parts.push(box(width + 1.8, 0.55, 0.55, 0, height * 0.72, 0)); // nuki
  parts.push(box(width + 0.4, 0.4, 0.5, 0, height - 0.7, 0)); // lamp tie beam
  parts.push(box(width + 4.4, 0.55, 0.95, 0, height + 0.5, 0)); // shimaki
  // Kasagi: the top beam, ends swept upward.
  const half = hw + 3.6;
  const top: [number, number][] = [];
  const bot: [number, number][] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 - 1;
    const sweep = Math.pow(Math.abs(t), 2.4) * 1.1;
    top.push([t * half, sweep + 0.78]);
    bot.push([t * half, sweep * 0.8]);
  }
  const shape = new THREE.Shape();
  shape.moveTo(bot[0][0], bot[0][1]);
  for (const [x, y] of top) shape.lineTo(x, y);
  for (let i = n; i >= 0; i--) shape.lineTo(bot[i][0], bot[i][1]);
  shape.closePath();
  const kasagi = new THREE.ExtrudeGeometry(shape, {
    depth: 1.15,
    bevelEnabled: false,
  });
  kasagi.translate(0, height + 0.75, -0.575);
  parts.push(kasagi);
  // mergeGeometries needs every part indexed or none of them.
  return merge(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

function hyperboloid(
  height: number,
  base: number,
  waist: number,
  top: number,
): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Narrowest at 70% of the height, flared at the top lip.
    const r =
      t < 0.7
        ? waist + (base - waist) * ((0.7 - t) / 0.7) ** 2
        : waist + (top - waist) * ((t - 0.7) / 0.3) ** 1.5;
    pts.push(new THREE.Vector2(r, t * height));
  }
  return new THREE.LatheGeometry(pts, 40);
}

export function mountFactory(
  host: HTMLElement,
  opts: FactoryOptions,
): FactoryHandle | null {
  const hero = opts.variant === "hero";
  const rng = mulberry32(opts.seed);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !opts.reducedMotion && hero,
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    return null;
  }
  const maxDpr = hero ? 1.75 : 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(PAL.bg, 1);
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAL.bg);
  scene.fog = new THREE.FogExp2(PAL.bg, hero ? 0.0155 : 0.022);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

  // Bloom (hero only): makes the furnace, lamps, LEDs and beacons bleed light into the fog.
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  if (hero) {
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: opts.reducedMotion ? 0 : 4,
    });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.7, 0.85);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  const draw = () =>
    composer ? composer.render() : renderer.render(scene, camera);

  // ------------------------------------------------------------------ materials
  const steel = new THREE.MeshStandardMaterial({
    color: 0x2c2723,
    roughness: 0.55,
    metalness: 0.75,
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x1b1815,
    roughness: 0.7,
    metalness: 0.6,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: PAL.bronze,
    roughness: 0.5,
    metalness: 0.85,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: PAL.red,
    roughness: 0.6,
    metalness: 0.3,
  });
  const lacquer = new THREE.MeshStandardMaterial({
    color: 0x6e1f19,
    roughness: 0.42,
    metalness: 0.2,
  });
  const concrete = new THREE.MeshStandardMaterial({
    color: 0x1d1a17,
    roughness: 0.9,
    metalness: 0.1,
  });

  const disposables: { dispose: () => void }[] = [
    steel,
    darkSteel,
    bronzeMat,
    redMat,
    lacquer,
    concrete,
  ];
  const track = <T extends { dispose: () => void }>(o: T): T => {
    disposables.push(o);
    return o;
  };

  // ------------------------------------------------------------------ lights
  const hemi = new THREE.HemisphereLight(0x6a5448, 0x0a0908, 0.9);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(PAL.cream, 0.55);
  key.position.set(8, 16, 18);
  scene.add(key);
  const rim = new THREE.DirectionalLight(PAL.redHot, 1.1);
  rim.position.set(-6, 10, -30);
  scene.add(rim);

  const furnaceLight = new THREE.PointLight(PAL.redHot, 2600, 90, 1.6);
  furnaceLight.position.set(0, 4, -38);
  scene.add(furnaceLight);
  // Washes the back-wall gears so they read through the fog.
  const gearLight = new THREE.PointLight(PAL.redHot, 1400, 60, 1.4);
  gearLight.position.set(-3, 13, -38);
  scene.add(gearLight);

  // ------------------------------------------------------------------ floor and walls
  const floor = new THREE.Mesh(
    track(new THREE.PlaneGeometry(320, 320)),
    concrete,
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const grid = new THREE.GridHelper(200, 100, PAL.bronze, 0x2a231f);
  const gridMats = Array.isArray(grid.material)
    ? grid.material
    : [grid.material];
  for (const m of gridMats) {
    m.transparent = true;
    m.opacity = 0.35;
    disposables.push(m);
  }
  grid.position.y = 0.02;
  disposables.push(grid.geometry);
  scene.add(grid);

  const wall = new THREE.Mesh(
    track(new THREE.BoxGeometry(160, 60, 1)),
    new THREE.MeshStandardMaterial({ color: 0x151311, roughness: 0.95 }),
  );
  wall.position.set(0, 24, -50);
  disposables.push(wall.material as THREE.Material);
  scene.add(wall);

  // Constructivist plane: a red disc pierced by a long cream wedge.
  const disc = new THREE.Mesh(
    track(new THREE.CircleGeometry(15, 72)),
    track(new THREE.MeshBasicMaterial({ color: 0x7a211b })),
  );
  disc.position.set(11, 17, -49.3);
  scene.add(disc);
  const wedgeShape = new THREE.Shape();
  wedgeShape.moveTo(-38, 2);
  wedgeShape.lineTo(34, 22);
  wedgeShape.lineTo(-38, 5.2);
  wedgeShape.closePath();
  const wedge = new THREE.Mesh(
    track(new THREE.ShapeGeometry(wedgeShape)),
    track(new THREE.MeshBasicMaterial({ color: 0x8c7b5c })),
  );
  wedge.position.set(0, 0, -49.2);
  scene.add(wedge);

  // ------------------------------------------------------------------ gears on the back wall
  const mod = 0.45;
  const gearDepth = 1.1;
  const A = { n: 28, pr: (28 * mod) / 2 };
  const B = { n: 14, pr: (14 * mod) / 2 };
  const C = { n: 20, pr: (20 * mod) / 2 };
  const stepA = (Math.PI * 2) / A.n;
  const stepB = (Math.PI * 2) / B.n;
  const stepC = (Math.PI * 2) / C.n;
  const phiA = 0;
  const phiB = Math.PI - 0.5 * stepB; // tooth of A at angle 0 meets a gap of B at angle PI
  // Contact direction on B toward C: choose an angle where B has a tooth.
  const thetaBC = phiB - 5 * stepB;
  const phiC = thetaBC + Math.PI - 0.5 * stepC;
  const aPos = new THREE.Vector3(-11, 13, -47.5);
  const bPos = aPos.clone().add(new THREE.Vector3(A.pr + B.pr, 0, 0));
  const cPos = bPos
    .clone()
    .add(
      new THREE.Vector3(
        Math.cos(thetaBC) * (B.pr + C.pr),
        Math.sin(thetaBC) * (B.pr + C.pr),
        0,
      ),
    );
  void stepA;

  const gearGeoA = track(makeGear(A.n, A.pr, mod, gearDepth, 6));
  const gearGeoB = track(makeGear(B.n, B.pr, mod, gearDepth, 5));
  const gearGeoC = track(makeGear(C.n, C.pr, mod, gearDepth, 5));
  const gearA = new THREE.Mesh(gearGeoA, bronzeMat);
  const gearB = new THREE.Mesh(gearGeoB, steel);
  const gearC = new THREE.Mesh(gearGeoC, bronzeMat);
  gearA.position.copy(aPos);
  gearB.position.copy(bPos);
  gearC.position.copy(cPos);
  scene.add(gearA, gearB, gearC);
  const axleGeo = track(new THREE.CylinderGeometry(0.5, 0.5, 2.4, 16));
  for (const p of [aPos, bPos, cPos]) {
    const axle = new THREE.Mesh(axleGeo, darkSteel);
    axle.rotation.x = Math.PI / 2;
    axle.position.copy(p);
    scene.add(axle);
  }
  const omegaA = 0.1;
  const omegaB = (-omegaA * A.n) / B.n;
  const omegaC = (-omegaB * B.n) / C.n;

  // ------------------------------------------------------------------ furnace
  const furnace = new THREE.Group();
  furnace.position.set(0, 0, -44);
  const furnaceFrame = new THREE.Mesh(
    track(
      merge([
        box(2.2, 10, 2.4, -6.6, 5, 0),
        box(2.2, 10, 2.4, 6.6, 5, 0),
        box(15.4, 2.4, 2.4, 0, 10.2, 0),
        box(15.4, 1.0, 3, 0, 0.5, 0.2),
      ]),
    ),
    steel,
  );
  furnace.add(furnaceFrame);
  const glowTex = track(
    radialTexture([
      [0, "rgba(255,236,190,1)"],
      [0.25, "rgba(246,150,70,0.95)"],
      [0.6, "rgba(190,60,40,0.55)"],
      [1, "rgba(120,20,15,0)"],
    ]),
  );
  const mouth = new THREE.Mesh(
    track(new THREE.PlaneGeometry(11, 9)),
    track(
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    ),
  );
  mouth.position.set(0, 5, 0.3);
  furnace.add(mouth);
  const halo = new THREE.Sprite(
    track(
      new THREE.SpriteMaterial({
        map: glowTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.35,
        fog: false,
      }),
    ),
  );
  halo.scale.set(34, 26, 1);
  halo.position.set(0, 6, 1);
  furnace.add(halo);
  scene.add(furnace);

  // ------------------------------------------------------------------ slogan banner
  // Constructivist hoarding on the back wall. Text is drawn to a canvas once the display font is ready.
  const BANNER_W = 2048;
  const BANNER_H = 512;
  function drawBanner(g: CanvasRenderingContext2D, family: string) {
    g.fillStyle = "#a52c23";
    g.fillRect(0, 0, BANNER_W, BANNER_H);
    // Cream diagonal wedge and black bar: the compositional hook of the plate.
    g.fillStyle = "#f1dcb3";
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(300, 0);
    g.lineTo(0, BANNER_H);
    g.closePath();
    g.fill();
    g.fillStyle = "#10100e";
    g.fillRect(300, BANNER_H - 96, BANNER_W - 300, 96);
    // Headline, squeezed to fit its field.
    const text = "REWARD FOLLOWS VERIFICATION";
    g.font = `900 300px ${family}`;
    g.textBaseline = "alphabetic";
    const maxW = BANNER_W - 400;
    const w = g.measureText(text).width;
    g.save();
    g.translate(360, 322);
    g.scale(Math.min(1, maxW / w), 1);
    g.fillStyle = "#f1dcb3";
    g.fillText(text, 0, 0);
    g.restore();
    // Sub-line in the black bar.
    g.font = `800 62px ${family}`;
    g.fillStyle = "#f1dcb3";
    g.fillText("21 MILLION.  INFINITE QUESTIONS.", 360, BANNER_H - 30);
  }
  const bannerTex = track(
    canvasTexture(BANNER_W, BANNER_H, (g) =>
      drawBanner(g, "Impact, sans-serif"),
    ),
  );
  bannerTex.anisotropy = 8;
  {
    const probe = document.createElement("span");
    probe.style.cssText =
      "position:absolute;visibility:hidden;font-family:var(--font-display)";
    document.body.appendChild(probe);
    const family = getComputedStyle(probe).fontFamily || "Impact, sans-serif";
    probe.remove();
    let alive = true;
    void document.fonts.load(`900 100px ${family}`).then(() => {
      if (!alive) return;
      const g = bannerTex.image.getContext(
        "2d",
      ) as CanvasRenderingContext2D | null;
      if (g) {
        drawBanner(g, family);
        bannerTex.needsUpdate = true;
        if (opts.reducedMotion) renderStill();
      }
    });
    disposables.push({ dispose: () => void (alive = false) });
  }
  const bannerMat = track(
    new THREE.MeshBasicMaterial({
      map: bannerTex,
      fog: false,
      color: new THREE.Color(0.75, 0.75, 0.75),
    }),
  );
  const banner = new THREE.Mesh(
    track(new THREE.PlaneGeometry(17, 4.25)),
    bannerMat,
  );
  // Hung from the last gantry beam on a pivot at its top edge so it can sway.
  const bannerPivot = new THREE.Group();
  bannerPivot.position.set(8.4, 11 - 1.4, -37.2);
  banner.position.set(0, -2.2, 0);
  bannerPivot.add(banner);
  scene.add(bannerPivot);

  // ------------------------------------------------------------------ the ronin
  // A lone wanderer far down the hall, drawn as a silhouette: wide kasa hat, wind-blown cloak and
  // scarf, wide trousers mid-stride, a sword hilt at the hip and a staff with a gold lantern.
  // Never a face, never a likeness. The lantern is the first thing to wake when the hall powers up.
  const ronin = new THREE.Group();
  const roninMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x090807,
      roughness: 0.95,
      metalness: 0,
    }),
  );
  const outline = (pts: [number, number][], depth: number, z = 0) => {
    const shape = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    shape.closePath();
    const geo = track(
      new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }),
    );
    geo.translate(0, 0, z - depth / 2);
    const m = new THREE.Mesh(geo, roninMat);
    ronin.add(m);
    return m;
  };
  // Body: hat, shoulders, flaring cloak with a ragged hem, scarf streaming left, stepping legs.
  outline(
    [
      [0, 3.58],
      [0.45, 3.46],
      [0.9, 3.2],
      [1.34, 2.86], // kasa, right
      [0.3, 2.8],
      [0.22, 2.6],
      [0.55, 2.5],
      [0.72, 2.3], // neck and shoulder
      [0.92, 1.8],
      [1.05, 1.3],
      [1.2, 0.9],
      [1.02, 0.82], // cloak, right
      [0.98, 0.74],
      [0.8, 0.72],
      [0.84, 0.0],
      [0.4, 0.0], // right leg
      [0.34, 0.5],
      [0.0, 0.6],
      [-0.28, 0.5],
      [-0.6, 0.0], // crotch, left leg out
      [-1.08, 0.0],
      [-0.98, 0.48],
      [-1.05, 0.7],
      [-1.32, 0.78], // left foot and hem
      [-1.5, 0.95],
      [-1.28, 1.5],
      [-1.0, 2.0],
      [-0.74, 2.3], // cloak, left (wind)
      [-1.1, 2.62],
      [-1.8, 2.78],
      [-2.3, 2.58],
      [-1.7, 2.46], // scarf streaming
      [-1.1, 2.4],
      [-0.55, 2.5],
      [-0.22, 2.6],
      [-0.3, 2.8], // neck
      [-1.34, 2.86],
      [-0.9, 3.2],
      [-0.45, 3.46], // kasa, left
    ],
    0.5,
  );
  // Sword, worn through the sash: only the tip and the hilt clear the cloak.
  outline(
    [
      [-0.62, 1.58],
      [-0.55, 1.5],
      [1.5, 0.82],
      [1.52, 0.9],
    ],
    0.3,
    0.05,
  );
  outline(
    [
      [-0.75, 1.66],
      [-0.6, 1.72],
      [-0.38, 1.5],
      [-0.52, 1.44],
    ],
    0.32,
    0.06,
  );
  // Staff in the right hand, planted, with a hook for the lantern.
  const staffGeo = track(new THREE.CylinderGeometry(0.035, 0.045, 3.7, 8));
  const staff = new THREE.Mesh(staffGeo, roninMat);
  staff.position.set(1.78, 1.85, 0.05);
  staff.rotation.z = -0.03;
  ronin.add(staff);
  const lanternPivot = new THREE.Group();
  lanternPivot.position.set(1.74, 3.6, 0.05);
  const lanternMat = track(
    new THREE.MeshBasicMaterial({ color: PAL.gold, fog: false }),
  );
  const lanternMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.2, 14, 12)),
    lanternMat,
  );
  lanternMesh.position.y = -0.42;
  lanternPivot.add(lanternMesh);
  const lanternLight = new THREE.PointLight(PAL.gold, 70, 18, 1.8);
  lanternLight.position.y = -0.42;
  lanternPivot.add(lanternLight);
  ronin.add(lanternPivot);
  ronin.scale.setScalar(1.55);
  ronin.position.set(1.3, 0, -26);
  ronin.rotation.y = 0.25;
  scene.add(ronin);
  const goldCol = new THREE.Color(PAL.gold);

  // ------------------------------------------------------------------ gantries, lamps, rails
  const hallW = 22;
  const hallH = 11;
  const gantryGeo = track(makeTorii(hallW, hallH));
  const gantryZ = [10, -2, -14, -26, -38];
  for (const z of gantryZ) {
    const g = new THREE.Mesh(gantryGeo, lacquer);
    g.position.z = z;
    scene.add(g);
  }
  const railGeo = track(
    merge([
      box(0.5, 0.6, 90, -hallW / 2, hallH + 0.1, -12),
      box(0.5, 0.6, 90, hallW / 2, hallH + 0.1, -12),
      box(0.5, 0.6, 90, 0, hallH + 0.1, -12),
    ]),
  );
  scene.add(new THREE.Mesh(railGeo, steel));

  // Hanging lamps (sway as pendulums).
  type Lamp = { group: THREE.Group; phase: number; amp: number };
  const lamps: Lamp[] = [];
  // Paper chochin lanterns: ribbed, warm, with black caps.
  const chochinTex = track(
    canvasTexture(256, 128, (g) => {
      g.fillStyle = "#e6a15f";
      g.fillRect(0, 0, 256, 128);
      g.fillStyle = "rgba(90,30,15,0.5)";
      for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 2, 128);
      g.fillStyle = "#a52c23";
      g.fillRect(0, 10, 256, 8);
      g.fillRect(0, 110, 256, 8);
    }),
  );
  const chochinGeo = track(new THREE.SphereGeometry(0.62, 20, 14));
  chochinGeo.scale(0.8, 1.2, 0.8);
  const chochinMat = track(
    new THREE.MeshBasicMaterial({ map: chochinTex, fog: false }),
  );
  const capGeo = track(new THREE.CylinderGeometry(0.3, 0.26, 0.14, 14));
  const cordGeo = track(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 6));
  const lampXs = [-5.5, 0, 5.5];
  gantryZ.slice(0, 4).forEach((z, zi) => {
    lampXs.forEach((x, xi) => {
      const grp = new THREE.Group();
      grp.position.set(x, hallH - 0.7, z);
      const cord = new THREE.Mesh(cordGeo, darkSteel);
      cord.position.y = -1.3;
      const body = new THREE.Mesh(chochinGeo, chochinMat);
      body.position.y = -3.3;
      const capT = new THREE.Mesh(capGeo, darkSteel);
      capT.position.y = -2.58;
      const capB = new THREE.Mesh(capGeo, darkSteel);
      capB.position.y = -4.02;
      grp.add(cord, body, capT, capB);
      scene.add(grp);
      lamps.push({
        group: grp,
        phase: zi * 1.7 + xi * 0.9,
        amp: 0.025 + rng() * 0.025,
      });
    });
  });
  const lampLights: THREE.PointLight[] = [];
  for (const z of [-2, -26]) {
    const l = new THREE.PointLight(0xf6c98a, 150, 38, 1.8);
    l.position.set(0, hallH - 3.6, z);
    scene.add(l);
    lampLights.push(l);
  }

  // Overhead trolley carrying a crate along the centre rail.
  const trolley = new THREE.Group();
  const trolleyBody = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.6, 0.7, 2.2)),
    redMat,
  );
  const cable = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.04, 0.04, 4, 6)),
    darkSteel,
  );
  cable.position.y = -2.3;
  const hung = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.5, 1.5, 1.5)),
    track(
      new THREE.MeshStandardMaterial({
        color: PAL.cream,
        roughness: 0.6,
        metalness: 0.2,
      }),
    ),
  );
  hung.position.y = -4.9;
  const hungLed = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.4, 0.12, 0.4)),
    track(new THREE.MeshBasicMaterial({ color: PAL.green, fog: false })),
  );
  hungLed.position.y = -4.1;
  trolley.add(trolleyBody, cable, hung, hungLed);
  trolley.position.set(0, hallH - 0.1, 0);
  scene.add(trolley);

  // Nobori: tall vertical banners, one character each: way, proof, knowledge, gold.
  const CJK =
    '"Hiragino Mincho ProN","Yu Mincho","Noto Serif CJK JP","MS Mincho",serif';
  type Nobori = { pivot: THREE.Group; phase: number };
  const noboris: Nobori[] = [];
  const noboriMats: THREE.MeshBasicMaterial[] = [];
  const noboriGeo = track(new THREE.PlaneGeometry(1.7, 6.2));
  const noboriSpec: [string, number, number][] = [
    ["道", -9.3, -14],
    ["証", 9.3, -14],
    ["知", -9.3, -26],
    ["金", 9.3, -26],
  ];
  for (const [ch, x, z] of noboriSpec) {
    const tex = track(
      canvasTexture(128, 464, (g) => {
        g.fillStyle = "#a52c23";
        g.fillRect(0, 0, 128, 464);
        g.strokeStyle = "#f1dcb3";
        g.lineWidth = 4;
        g.strokeRect(10, 10, 108, 444);
        g.fillStyle = "#f1dcb3";
        g.font = `900 92px ${CJK}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(ch, 64, 190);
        g.fillRect(54, 300, 20, 4);
        g.fillRect(54, 330, 20, 4);
        g.fillRect(54, 360, 20, 4);
      }),
    );
    const mat = track(
      new THREE.MeshBasicMaterial({
        map: tex,
        fog: false,
        side: THREE.DoubleSide,
      }),
    );
    noboriMats.push(mat);
    const pivot = new THREE.Group();
    pivot.position.set(x, hallH - 0.9, z);
    const m = new THREE.Mesh(noboriGeo, mat);
    m.position.y = -3.1;
    pivot.add(m);
    scene.add(pivot);
    noboris.push({ pivot, phase: x + z });
  }

  // Ink-wash mountains painted on the back wall, behind the gears and the furnace.
  const mountainTex = track(
    canvasTexture(2048, 512, (g) => {
      const sky = g.createLinearGradient(0, 0, 0, 512);
      sky.addColorStop(0, "#0e0d0c");
      sky.addColorStop(1, "#2b201b");
      g.fillStyle = sky;
      g.fillRect(0, 0, 2048, 512);
      const layers = [
        { base: 250, amp: 120, col: "#33271f" },
        { base: 320, amp: 100, col: "#241b16" },
        { base: 390, amp: 80, col: "#171210" },
      ];
      layers.forEach((L, li) => {
        g.beginPath();
        g.moveTo(0, 512);
        let y = L.base;
        for (let x = 0; x <= 2048; x += 16) {
          y += (rng() - 0.5) * 26;
          y = Math.min(L.base + 30, Math.max(L.base - L.amp, y));
          const peak =
            Math.max(0, Math.sin((x / 2048) * Math.PI * (3 + li * 1.4))) *
            L.amp;
          g.lineTo(x, y - peak * 0.6);
        }
        g.lineTo(2048, 512);
        g.closePath();
        g.fillStyle = L.col;
        g.fill();
        const mist = g.createLinearGradient(0, L.base - 20, 0, L.base + 90);
        mist.addColorStop(0, "rgba(241,220,179,0)");
        mist.addColorStop(0.5, "rgba(241,220,179,0.07)");
        mist.addColorStop(1, "rgba(241,220,179,0)");
        g.fillStyle = mist;
        g.fillRect(0, L.base - 20, 2048, 110);
      });
    }),
  );
  const mountains = new THREE.Mesh(
    track(new THREE.PlaneGeometry(150, 37.5)),
    track(new THREE.MeshBasicMaterial({ map: mountainTex, color: 0xbbbbbb })),
  );
  mountains.position.set(0, 18.5, -49.4);
  scene.add(mountains);

  // ------------------------------------------------------------------ conveyors
  const beltLen = 58;
  const beltCenterZ = -15;
  const zMin = beltCenterZ - beltLen / 2;
  const zMax = beltCenterZ + beltLen / 2;
  const beltTop = 1.15;
  const chevron = track(
    canvasTexture(64, 64, (g) => {
      g.fillStyle = "#1a1714";
      g.fillRect(0, 0, 64, 64);
      g.strokeStyle = "#665047";
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(8, 56);
      g.lineTo(32, 36);
      g.lineTo(56, 56);
      g.moveTo(8, 28);
      g.lineTo(32, 8);
      g.lineTo(56, 28);
      g.stroke();
      g.fillStyle = "#a52c23";
      g.fillRect(0, 0, 4, 64);
      g.fillRect(60, 0, 4, 64);
    }),
  );
  chevron.wrapS = chevron.wrapT = THREE.RepeatWrapping;
  chevron.repeat.set(1, beltLen / 2.4);
  chevron.anisotropy = 4;

  const supportsGeo = track(
    merge(
      Array.from({ length: 20 }, (_, i) =>
        box(
          2.3,
          beltTop - 0.2,
          0.3,
          0,
          (beltTop - 0.2) / 2,
          zMin + (i + 0.5) * (beltLen / 20),
        ),
      ),
    ),
  );
  const railsGeo = track(
    merge([
      box(0.18, 0.5, beltLen, -1.0, beltTop + 0.1, beltCenterZ),
      box(0.18, 0.5, beltLen, 1.0, beltTop + 0.1, beltCenterZ),
    ]),
  );
  const beltBedGeo = track(new THREE.BoxGeometry(2.2, 0.3, beltLen));
  const beltSurfGeo = track(new THREE.PlaneGeometry(1.84, beltLen));
  const beltMat = track(
    new THREE.MeshStandardMaterial({
      map: chevron,
      roughness: 0.75,
      metalness: 0.3,
    }),
  );

  const lanes = [
    { x: -3.4, dir: 1 },
    { x: 3.4, dir: -1 },
  ];
  for (const lane of lanes) {
    const bed = new THREE.Mesh(beltBedGeo, darkSteel);
    bed.position.set(lane.x, beltTop - 0.2, beltCenterZ);
    const surf = new THREE.Mesh(beltSurfGeo, beltMat);
    surf.rotation.x = -Math.PI / 2;
    surf.position.set(lane.x, beltTop - 0.03, beltCenterZ);
    const sup = new THREE.Mesh(supportsGeo, steel);
    sup.position.x = lane.x;
    const rails = new THREE.Mesh(railsGeo, bronzeMat);
    rails.position.x = lane.x;
    scene.add(bed, surf, sup, rails);
  }

  const crateCount = hero ? 22 : 14;
  const crateGeo = track(new THREE.BoxGeometry(1, 1, 1));
  const crateMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.35,
    }),
  );
  const crates = new THREE.InstancedMesh(crateGeo, crateMat, crateCount * 2);
  const ledGeo = track(new THREE.BoxGeometry(0.3, 0.1, 0.3));
  const ledMat = track(
    new THREE.MeshBasicMaterial({ color: PAL.green, fog: false }),
  );
  const leds = new THREE.InstancedMesh(ledGeo, ledMat, crateCount * 2);
  type Crate = { lane: number; z: number; size: number; hasLed: boolean };
  const crateState: Crate[] = [];
  const crateColors = [PAL.cream, PAL.bronze, PAL.red, 0x3a332d];
  for (let l = 0; l < 2; l++) {
    for (let i = 0; i < crateCount; i++) {
      const idx = l * crateCount + i;
      crateState.push({
        lane: l,
        z: zMin + ((i + rng() * 0.6) / crateCount) * beltLen,
        size: 0.8 + rng() * 0.45,
        hasLed: rng() > 0.45,
      });
      crates.setColorAt(
        idx,
        new THREE.Color(crateColors[Math.floor(rng() * crateColors.length)]),
      );
    }
  }
  scene.add(crates, leds);
  const mtx = new THREE.Matrix4();
  const qIdent = new THREE.Quaternion();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3();
  const crateSpeed = 1.6;

  function updateCrates(dt: number) {
    crateState.forEach((c, idx) => {
      const dir = lanes[c.lane].dir;
      c.z += dir * crateSpeed * dt;
      if (c.z > zMax) c.z = zMin;
      if (c.z < zMin) c.z = zMax;
      vPos.set(lanes[c.lane].x, beltTop + c.size / 2, c.z);
      vScale.set(c.size, c.size, c.size * 1.15);
      mtx.compose(vPos, qIdent, vScale);
      crates.setMatrixAt(idx, mtx);
      vPos.y = beltTop + c.size + 0.05;
      vScale.set(c.hasLed ? 1 : 0, 1, c.hasLed ? 1 : 0);
      mtx.compose(vPos, qIdent, vScale);
      leds.setMatrixAt(idx, mtx);
    });
    crates.instanceMatrix.needsUpdate = true;
    leds.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ skyline: towers, stacks, beacons
  const towerGeo = track(hyperboloid(34, 10, 6.2, 7));
  const towerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x24201c,
      roughness: 0.9,
      metalness: 0.1,
      side: THREE.DoubleSide,
    }),
  );
  const towerSpots: [number, number][] = [
    [-26, -62],
    [22, -68],
    [-6, -90],
  ];
  for (const [x, z] of towerSpots) {
    const t = new THREE.Mesh(towerGeo, towerMat);
    t.position.set(x, 0, z);
    scene.add(t);
  }
  const stackGeoA = track(new THREE.CylinderGeometry(1.5, 1.9, 5, 14));
  const stackGeoB = track(new THREE.CylinderGeometry(1.4, 1.5, 5, 14));
  const stackSpots: [number, number][] = [
    [-38, -58],
    [-34, -64],
    [34, -60],
  ];
  const beaconGeo = track(new THREE.SphereGeometry(0.55, 10, 8));
  const beaconMats: THREE.MeshBasicMaterial[] = [];
  const beaconBase = new THREE.Color(PAL.redHot);
  const beaconPositions: THREE.Vector3[] = [];
  for (const [x, z] of stackSpots) {
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(
        i % 2 ? stackGeoB : stackGeoA,
        i % 2 ? redMat : steel,
      );
      m.position.set(x, 2.5 + i * 5, z);
      scene.add(m);
    }
    const bm = track(
      new THREE.MeshBasicMaterial({ color: PAL.redHot, fog: false }),
    );
    beaconMats.push(bm);
    const b = new THREE.Mesh(beaconGeo, bm);
    b.position.set(x, 46.5, z);
    scene.add(b);
    beaconPositions.push(b.position);
  }

  // ------------------------------------------------------------------ smoke and sparks
  const smokeCount = hero ? 260 : 120;
  const smokeSrc: THREE.Vector3[] = [
    ...towerSpots.map(([x, z]) => new THREE.Vector3(x, 34, z)),
    ...stackSpots.map(([x, z]) => new THREE.Vector3(x, 46, z)),
  ];
  const smokePos = new Float32Array(smokeCount * 3);
  const smokeCol = new Float32Array(smokeCount * 3);
  const smokeAge = new Float32Array(smokeCount);
  const smokeLife = new Float32Array(smokeCount);
  const smokeSrcIdx = new Uint8Array(smokeCount);
  const smokeInk = new THREE.Color(0x4a423c);
  const bgCol = new THREE.Color(PAL.bg);
  function respawnSmoke(i: number, preAge: number) {
    const s = smokeSrcIdx[i];
    const src = smokeSrc[s];
    smokeLife[i] = 14 + rng() * 10;
    smokeAge[i] = preAge * smokeLife[i];
    const a = smokeAge[i];
    smokePos[i * 3] = src.x + (rng() - 0.5) * 4 + a * 0.55;
    smokePos[i * 3 + 1] = src.y + a * 1.6;
    smokePos[i * 3 + 2] = src.z + (rng() - 0.5) * 4;
  }
  for (let i = 0; i < smokeCount; i++) {
    smokeSrcIdx[i] = Math.floor(rng() * smokeSrc.length);
    respawnSmoke(i, rng());
  }
  const smokeGeo = track(new THREE.BufferGeometry());
  smokeGeo.setAttribute("position", new THREE.BufferAttribute(smokePos, 3));
  smokeGeo.setAttribute("color", new THREE.BufferAttribute(smokeCol, 3));
  const smokeTex = track(
    radialTexture([
      [0, "rgba(255,255,255,0.9)"],
      [0.5, "rgba(255,255,255,0.35)"],
      [1, "rgba(255,255,255,0)"],
    ]),
  );
  const smoke = new THREE.Points(
    smokeGeo,
    track(
      new THREE.PointsMaterial({
        size: 12,
        map: smokeTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    ),
  );
  smoke.frustumCulled = false;
  scene.add(smoke);

  const sparkCount = hero ? 140 : 60;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkCol = new Float32Array(sparkCount * 3);
  const sparkVel = new Float32Array(sparkCount * 3);
  const sparkAge = new Float32Array(sparkCount);
  const sparkLife = new Float32Array(sparkCount);
  function respawnSpark(i: number, preAge: number) {
    sparkLife[i] = 1.6 + rng() * 2.2;
    sparkAge[i] = preAge * sparkLife[i];
    sparkPos[i * 3] = (rng() - 0.5) * 8;
    sparkPos[i * 3 + 1] = 1.5 + rng() * 4;
    sparkPos[i * 3 + 2] = -41.5 + rng();
    sparkVel[i * 3] = (rng() - 0.5) * 3.2;
    sparkVel[i * 3 + 1] = 2.5 + rng() * 5;
    sparkVel[i * 3 + 2] = 2 + rng() * 5;
    const a = sparkAge[i];
    sparkPos[i * 3] += sparkVel[i * 3] * a;
    sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * a - 4 * a * a;
    sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * a;
  }
  for (let i = 0; i < sparkCount; i++) respawnSpark(i, rng());
  const sparkGeo = track(new THREE.BufferGeometry());
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute("color", new THREE.BufferAttribute(sparkCol, 3));
  const sparks = new THREE.Points(
    sparkGeo,
    track(
      new THREE.PointsMaterial({
        size: 0.22,
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    ),
  );
  sparks.frustumCulled = false;
  scene.add(sparks);
  const sparkHot = new THREE.Color(0xffb15a);

  // ------------------------------------------------------------------ camera setup
  const stripCam = {
    x: (rng() - 0.5) * 14,
    y: 1.8 + rng() * 3.6,
    z: 6 + rng() * 9,
    tx: 0,
    ty: 3 + rng() * 4,
  };
  stripCam.tx = stripCam.x * 0.25 + (rng() - 0.5) * 6;

  const look = new THREE.Vector3();
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  function onPointer(e: PointerEvent) {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  }
  // Scroll dolly: while the hero is on screen, the camera pushes deeper into the hall.
  let scrollTarget = 0;
  let scrollSmooth = 0;
  function onScroll() {
    scrollTarget = Math.min(
      1,
      Math.max(0, window.scrollY / Math.max(1, host.clientHeight)),
    );
  }
  if (hero && !opts.reducedMotion) {
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    scrollSmooth = scrollTarget;
  }

  let width = 1;
  let height = 1;
  function resize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
      // composer.setSize writes pixel styles; keep the canvas CSS-driven.
      canvas.style.width = "100%";
      canvas.style.height = "100%";
    }
    camera.aspect = width / height;
    camera.fov = camera.aspect < 1 ? 72 : hero ? 48 : 52;
    if (hero && !opts.centered && camera.aspect > 1.1) {
      // Push the furnace right of centre so the headline owns the left half.
      camera.setViewOffset(width, height, -width * 0.16, 0, width, height);
    } else if (hero && opts.centered) {
      // Lift the hall so the furnace and the wanderer sit above the control panel.
      camera.setViewOffset(width, height, 0, height * 0.16, width, height);
    } else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ per-frame update
  let time = 0;
  // Machine time runs slower when the hall is underpowered, so gears and belts spin up and wind down.
  let mt = 0;
  let power = Math.min(1, Math.max(0, opts.power ?? 1));
  let powerTarget = power;
  let flash = 0;
  const hemiBase = hemi.intensity;
  const keyBase = key.intensity;
  const rimBase = rim.intensity;
  const bannerBase = new THREE.Color(0.75, 0.75, 0.75);
  const ledBase = new THREE.Color(PAL.green);
  function update(dt: number) {
    time += dt;
    power += (powerTarget - power) * Math.min(1, dt * 2.2);
    if (Math.abs(powerTarget - power) < 0.001) power = powerTarget;
    flash = Math.max(0, flash - dt * 1.6);
    // Dim, never fully black, so the hall reads even when asleep.
    const lit = 0.04 + 0.96 * power * power;
    const run = 0.03 + 0.97 * power;
    mt += dt * run;

    hemi.intensity = hemiBase * (0.08 + 0.92 * lit);
    key.intensity = keyBase * lit;
    rim.intensity = rimBase * (0.04 + 0.96 * lit) + flash * 0.8;
    gearLight.intensity = 1400 * (0.05 + 0.95 * lit) + flash * 900;
    bannerMat.color.copy(bannerBase).multiplyScalar(0.015 + 0.985 * lit);
    ledMat.color.copy(ledBase).multiplyScalar(0.15 + 0.85 * power);

    // Gears.
    gearA.rotation.z = phiA + omegaA * mt;
    gearB.rotation.z = phiB + omegaB * mt;
    gearC.rotation.z = phiC + omegaC * mt;

    // Belts.
    chevron.offset.y = (mt * crateSpeed) / 2.4;
    updateCrates(dt * run);

    // Furnace flicker.
    const flick =
      0.82 +
      0.18 * Math.sin(time * 9.1) * Math.sin(time * 3.7 + 1.3) +
      0.06 * Math.sin(time * 23);
    const fire = 0.08 + 0.92 * power * power;
    furnaceLight.intensity = 2600 * flick * fire + flash * 3200;
    (mouth.material as THREE.MeshBasicMaterial).opacity =
      (0.85 + 0.15 * flick) * (0.25 + 0.75 * fire);
    (halo.material as THREE.SpriteMaterial).opacity =
      (0.26 + 0.14 * flick) * fire + flash * 0.3;

    // Lamps sway.
    for (const l of lamps) {
      l.group.rotation.z = Math.sin(time * 0.7 + l.phase) * l.amp;
      l.group.rotation.x = Math.cos(time * 0.55 + l.phase) * l.amp * 0.7;
    }
    for (const ll of lampLights)
      ll.intensity =
        150 * lit * (0.96 + 0.04 * Math.sin(time * 41 + ll.position.z));

    // The lantern wakes first: dim at zero power, bright at full.
    const glow = 0.3 + 0.7 * power;
    lanternLight.intensity =
      80 * glow * (0.93 + 0.07 * Math.sin(time * 13)) + flash * 40;
    lanternMat.color.copy(goldCol).multiplyScalar(0.55 + 1.2 * glow + flash);
    lanternPivot.rotation.z = Math.sin(time * 1.1) * 0.09;
    ronin.rotation.z = Math.sin(time * 0.6) * 0.006;

    for (const n of noboris) {
      n.pivot.rotation.z = Math.sin(time * 0.8 + n.phase) * 0.035;
      n.pivot.rotation.x = Math.cos(time * 0.6 + n.phase) * 0.02;
    }
    for (const m of noboriMats) m.color.setScalar(0.04 + 0.96 * lit * 0.8);

    bannerPivot.rotation.z = Math.sin(time * 0.5) * 0.025;
    bannerPivot.rotation.y = -0.18 + Math.sin(time * 0.33) * 0.03;

    // Trolley glides along the centre rail.
    trolley.position.z = -14 + Math.sin(mt * 0.16) * 26;
    hung.rotation.y = Math.sin(time * 0.4) * 0.12;

    // Beacons.
    const pulse = 0.35 + 0.65 * Math.max(0, Math.sin(time * 2.1));
    beaconMats.forEach((m, i) =>
      m.color
        .copy(beaconBase)
        .multiplyScalar(
          (0.25 + pulse * (0.75 + 0.25 * Math.sin(i))) * (0.1 + 0.9 * power),
        ),
    );
    void beaconPositions;

    // Smoke.
    const sdt = dt * (0.2 + 0.8 * power);
    for (let i = 0; i < smokeCount; i++) {
      smokeAge[i] += sdt;
      if (smokeAge[i] > smokeLife[i]) respawnSmoke(i, 0);
      smokePos[i * 3] += sdt * 0.55;
      smokePos[i * 3 + 1] += sdt * 1.6;
      const f = smokeAge[i] / smokeLife[i];
      const fade = Math.sin(Math.min(1, f) * Math.PI) * (0.25 + 0.75 * power);
      smokeCol[i * 3] = bgCol.r + (smokeInk.r - bgCol.r) * fade;
      smokeCol[i * 3 + 1] = bgCol.g + (smokeInk.g - bgCol.g) * fade;
      smokeCol[i * 3 + 2] = bgCol.b + (smokeInk.b - bgCol.b) * fade;
    }
    smokeGeo.attributes.position.needsUpdate = true;
    smokeGeo.attributes.color.needsUpdate = true;

    // Sparks.
    for (let i = 0; i < sparkCount; i++) {
      sparkAge[i] += dt;
      if (sparkAge[i] > sparkLife[i]) respawnSpark(i, 0);
      sparkVel[i * 3 + 1] -= 4 * dt * 2;
      sparkPos[i * 3] += sparkVel[i * 3] * dt;
      sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt;
      sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt;
      if (sparkPos[i * 3 + 1] < 0.05) {
        sparkPos[i * 3 + 1] = 0.05;
        sparkVel[i * 3 + 1] *= -0.3;
      }
      const f =
        (1 - Math.min(1, sparkAge[i] / sparkLife[i])) *
        Math.max(0, Math.min(1, (power - 0.15) * 1.4 + flash));
      sparkCol[i * 3] = sparkHot.r * f;
      sparkCol[i * 3 + 1] = sparkHot.g * f * f;
      sparkCol[i * 3 + 2] = sparkHot.b * f * f * f;
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;

    // Camera.
    if (hero) {
      mouse.sx += (mouse.x - mouse.sx) * Math.min(1, dt * 2.2);
      mouse.sy += (mouse.y - mouse.sy) * Math.min(1, dt * 2.2);
      scrollSmooth += (scrollTarget - scrollSmooth) * Math.min(1, dt * 3);
      const d = scrollSmooth * scrollSmooth * (3 - 2 * scrollSmooth); // smoothstep
      camera.position.set(
        Math.sin(time * 0.11) * 1.6 * (1 - d) + mouse.sx * 2.2 * (1 - 0.6 * d),
        4.1 - mouse.sy * 0.7 + Math.sin(time * 0.17) * 0.25 - d * 2.3,
        17 + Math.sin(time * 0.07) * 2.5 - d * 22,
      );
      look.set(
        mouse.sx * 1.2 * (1 - d),
        5 + mouse.sy * -0.5 - d * 1.2,
        -30 - d * 8,
      );
      if (bloom)
        bloom.strength = (0.55 + d * 0.45) * (0.5 + 0.5 * power) + flash * 0.6;
    } else {
      camera.position.set(
        stripCam.x + Math.sin(time * 0.13) * 1.2,
        stripCam.y + Math.sin(time * 0.21) * 0.2,
        stripCam.z + Math.sin(time * 0.09) * 1.5,
      );
      look.set(stripCam.tx, stripCam.ty, -30);
    }
    camera.lookAt(look);
  }

  // ------------------------------------------------------------------ loop control
  let visible = true;
  let tabVisible = !document.hidden;
  let raf = 0;
  let last = 0;
  const frameInterval = hero ? 0 : 1 / 30;
  let acc = 0;

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    acc += dt;
    if (acc < frameInterval) return;
    update(acc);
    acc = 0;
    draw();
  }
  function syncLoop() {
    const run = visible && tabVisible && !opts.reducedMotion;
    if (run && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }
  function renderStill() {
    draw();
  }

  resize();
  if (opts.reducedMotion) {
    // One composed still frame, no animation.
    update(0);
    time = 0;
    update(6);
    renderStill();
  } else {
    update(0.016);
  }

  const ro = new ResizeObserver(() => {
    resize();
    if (opts.reducedMotion || !raf) renderStill();
  });
  ro.observe(host);
  const io = new IntersectionObserver(
    (entries) => {
      visible = entries.some((e) => e.isIntersecting);
      syncLoop();
    },
    { threshold: 0 },
  );
  io.observe(host);
  const onVis = () => {
    tabVisible = !document.hidden;
    syncLoop();
  };
  document.addEventListener("visibilitychange", onVis);
  syncLoop();

  return {
    setPower(p: number) {
      powerTarget = Math.min(1, Math.max(0, p));
      if (opts.reducedMotion) {
        // No animation loop: jump straight to the new level and draw one still frame.
        power = powerTarget;
        update(0.016);
        renderStill();
      }
    },
    kick() {
      flash = 1;
      if (opts.reducedMotion) {
        update(0.016);
        renderStill();
      }
    },
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      for (const d of disposables) d.dispose();
      crates.dispose();
      leds.dispose();
      composer?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
