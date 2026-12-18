// The Review crew: Ikhsan's 3D Clawd (see scripts/clawd-glb.py) and its clones in one three.js
// canvas over the Review stage. story.ts choreographs them in stage pixels; the camera is
// orthographic in pixels too, so a pose's x/y is where the feet land on screen.

export type Pose = {
  x: number; // feet, stage px
  y: number;
  s: number; // 0 hides the clone
  yaw: number; // 0 faces the reader; down the page is toward the reader
  roll: number;
  hop: number; // model units
  prop: number; // 0..1, the carried prop pops in and out
  ticked: boolean;
  hi: boolean; // the waving pose
};

const TILT = Math.PI / 6; // seen from the front and 30 degrees above, like the Experience trail

export async function loadCrew(canvas: HTMLCanvasElement, n: number) {
  // Destructured awaits, as in clawd-trail.ts, so Rollup can tree-shake three and share it.
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { MeshoptDecoder } = await import("three/addons/libs/meshopt_decoder.module.js");
  const {
    BoxGeometry,
    DirectionalLight,
    Group,
    HemisphereLight,
    Mesh,
    MeshStandardMaterial,
    OrthographicCamera,
    Scene,
    WebGLRenderer,
  } = await import("three");
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [walk, hi] = await Promise.all(
    ["/models/clawd.glb", "/models/clawd-hi.glb"].map((url) => loader.loadAsync(url)),
  );

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x8a6a5a, 1.6));
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(1.5, 3, 2.5);
  scene.add(sun);
  const camera = new OrthographicCamera(0, 1, 0, -1, -4000, 4000);

  // Props in model units (Clawd is 1 tall, 1.5 wide, faces +Z), in the site palette.
  const unit = new BoxGeometry(1, 1, 1);
  const mat = (color: string, emissive = "#000000") =>
    new MeshStandardMaterial({ color, emissive, roughness: 0.75 });
  const [dark, rust, orange, paper, screen] = [
    mat("#521c0d"),
    mat("#b93a12"),
    mat("#ff9b45"),
    mat("#fff7ec"),
    mat("#ff9b45", "#ff7a2a"),
  ];
  const box = (
    m: InstanceType<typeof MeshStandardMaterial>,
    [w, h, d]: number[],
    [x, y, z]: number[],
    rz = 0,
  ) => {
    const b = new Mesh(unit, m);
    b.scale.set(w, h, d);
    b.position.set(x, y, z);
    b.rotation.z = rz;
    return b;
  };
  const laptop = () =>
    new Group().add(
      box(dark, [0.72, 0.05, 0.42], [0, 0.4, 1.06]), // base, held out in front
      box(dark, [0.72, 0.46, 0.04], [0, 0.64, 0.86]), // lid, screen facing out
      box(screen, [0.6, 0.36, 0.01], [0, 0.64, 0.885]),
    );
  const crate = () =>
    new Group().add(
      box(orange, [0.8, 0.5, 0.62], [0, 1.26, 0.05]), // carried on the head
      box(rust, [0.82, 0.04, 0.16], [0, 1.52, 0.05]),
    );
  const sign = () => {
    const tick = new Group().add(
      box(rust, [0.08, 0.2, 0.03], [-0.09, 1.46, 0.05], 0.7),
      box(rust, [0.08, 0.38, 0.03], [0.07, 1.53, 0.05], -0.6),
    );
    const g = new Group().add(
      box(dark, [0.05, 0.26, 0.05], [0, 1.1, 0]), // a checkbox on a stick, held up
      box(dark, [0.56, 0.56, 0.04], [0, 1.5, 0]),
      box(paper, [0.44, 0.44, 0.05], [0, 1.5, 0.01]),
      tick,
    );
    return { g, tick };
  };

  const crew = Array.from({ length: n }, (_, i) => {
    const root = new Group();
    const pitch = new Group();
    const sway = new Group();
    const yaw = new Group();
    pitch.rotation.x = TILT;
    root.add(pitch.add(sway.add(yaw)));
    const body = walk.scene.clone(); // shares geometry and materials
    yaw.add(body);
    const wave = i < 2 ? hi.scene.clone() : null; // the original, and the big Work Clawd when still
    if (wave) yaw.add(wave);
    const kind = i % 3;
    const s = kind === 1 ? sign() : null;
    const prop = s ? s.g : kind ? crate() : laptop();
    (s ? sway : yaw).add(prop); // the sign keeps facing the reader
    scene.add(root);
    return { root, pitch, sway, yaw, body, wave, prop, tick: s?.tick };
  });

  let w = 0;
  let h = 0;
  let drawn = "";
  /** Draws the poses (one per clone, `px` stage pixels per model unit); skips unchanged frames. */
  return (poses: Pose[], px: number) => {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    const key = cw + "," + ch + "," + px + poses.map((p) =>
      [p.x, p.y, p.s, p.yaw, p.roll, p.hop, p.prop].map((v) => v.toFixed(2)).join() + p.ticked + p.hi,
    );
    if (key === drawn) return;
    drawn = key;
    if (cw !== w || ch !== h) {
      renderer.setSize((w = cw), (h = ch), false);
      camera.right = w;
      camera.bottom = -h;
      camera.updateProjectionMatrix();
    }
    poses.forEach((p, i) => {
      const c = crew[i];
      c.root.visible = p.s > 0.01;
      c.root.position.set(p.x, -p.y, p.y); // lower on screen is nearer the reader
      c.pitch.scale.setScalar(px * Math.max(p.s, 0.01));
      c.sway.rotation.z = p.roll;
      c.sway.position.y = p.hop;
      c.yaw.rotation.y = p.yaw;
      c.body.visible = !p.hi || !c.wave;
      if (c.wave) c.wave.visible = p.hi;
      c.prop.visible = p.prop > 0.01;
      c.prop.scale.setScalar(Math.max(p.prop, 0.01));
      if (c.tick) c.tick.visible = p.ticked;
    });
    renderer.render(scene, camera);
  };
}
