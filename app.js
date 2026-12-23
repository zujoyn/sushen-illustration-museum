(() => {
  "use strict";

  const works = Array.isArray(window.WORKS) ? window.WORKS : [];
  const workMap = new Map(works.map((work) => [work.id, work]));
  const hallIds = ["01", "03", "05", "02", "04", "11", "12"];
  const digitalIds = ["06", "08", "13", "07", "09", "10", "14"];
  const canvas = document.getElementById("world");
  const preloader = document.getElementById("preloader");
  const loadingBar = document.getElementById("loadingBar");
  const loadingText = document.getElementById("loadingText");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isTouch = matchMedia("(pointer: coarse)").matches;

  if (!window.THREE) {
    loadingText.textContent = "三维引擎加载失败，请检查 vendor/three.min.js";
    return;
  }

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.35 : 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.physicallyCorrectLights = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#c8d8d3");
  scene.fog = new THREE.FogExp2("#c8d8d3", 0.013);
  const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.08, 180);
  camera.rotation.order = "YXZ";
  camera.position.set(0, 1.68, 25);

  const colliders = [];
  const clickable = [];
  const animated = [];
  const doorLeaves = [];
  const clock = new THREE.Clock();
  const raycaster = new THREE.Raycaster();
  const center = new THREE.Vector2(0, 0);
  const textureLoader = new THREE.TextureLoader();
  const tmpVec = new THREE.Vector3();
  let yaw = 0;
  let pitch = 0;
  let exploring = false;
  let overlayOpen = false;
  let hoveredArt = null;
  let doorOpen = 0;
  let walkPhase = 0;
  let toastTimer;
  let audioContext, audioGain;
  let soundOn = false;

  const keys = Object.create(null);
  const move = { x: 0, y: 0 };
  const look = { active: false, id: null, x: 0, y: 0, distance: 0 };

  function canvasTexture(size, draw, repeatX = 1, repeatY = 1) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    draw(ctx, size);
    const texture = new THREE.CanvasTexture(c);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }

  function noise(ctx, s, amount, alpha = 0.05) {
    for (let i = 0; i < amount; i++) {
      const v = Math.random() > 0.5 ? 255 : 0;
      ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  }

  const floorTexture = canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = "#a7aaa0"; ctx.fillRect(0, 0, s, s);
    const tile = s / 4;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const shade = 154 + Math.floor(Math.random() * 18);
      ctx.fillStyle = `rgb(${shade},${shade + 3},${shade - 3})`;
      ctx.fillRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
      ctx.strokeStyle = "rgba(55,62,55,.16)"; ctx.strokeRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
    }
    noise(ctx, s, 15000, 0.045);
  }, 7, 16);

  const wallTexture = canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = "#e5e4d9"; ctx.fillRect(0, 0, s, s); noise(ctx, s, 7000, 0.028);
  }, 4, 2);

  const woodTexture = canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = "#5a4030"; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = `rgba(${Math.random() > .5 ? "25,15,8" : "170,125,80"},${Math.random() * .11})`;
      ctx.lineWidth = Math.random() * 2; ctx.beginPath();
      const x = Math.random() * s; ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + Math.random() * 13, s * .3, x - Math.random() * 11, s * .7, x + Math.random() * 8, s); ctx.stroke();
    }
  }, 2, 2);

  const roofTexture = canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = "#414b47"; ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      ctx.fillStyle = `rgb(${53 + Math.random() * 15},${64 + Math.random() * 15},${61 + Math.random() * 15})`;
      ctx.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
      ctx.strokeStyle = "rgba(190,200,190,.13)"; ctx.beginPath(); ctx.moveTo(x * 32, y * 32 + 31); ctx.lineTo(x * 32 + 32, y * 32 + 31); ctx.stroke();
    }
  }, 5, 3);

  const leafTexture = canvasTexture(128, (ctx, s) => {
    ctx.clearRect(0, 0, s, s); ctx.fillStyle = "#46683b";
    ctx.beginPath(); ctx.moveTo(64, 4); ctx.bezierCurveTo(116, 35, 107, 92, 64, 124); ctx.bezierCurveTo(21, 92, 12, 35, 64, 4); ctx.fill();
    ctx.strokeStyle = "rgba(205,221,150,.35)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(64, 10); ctx.lineTo(64, 119); ctx.stroke();
  });

  const stoneTexture = canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = "#858d81"; ctx.fillRect(0, 0, s, s); noise(ctx, s, 12000, .08);
  });

  const mats = {
    floor: new THREE.MeshStandardMaterial({ map: floorTexture, roughness: .84, metalness: .02 }),
    wall: new THREE.MeshStandardMaterial({ map: wallTexture, roughness: .93 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTexture, roughness: .72 }),
    darkWood: new THREE.MeshStandardMaterial({ color: "#392c23", roughness: .78 }),
    roof: new THREE.MeshStandardMaterial({ map: roofTexture, roughness: .86, side: THREE.DoubleSide }),
    stone: new THREE.MeshStandardMaterial({ map: stoneTexture, roughness: .95 }),
    bamboo: new THREE.MeshStandardMaterial({ color: "#647b43", roughness: .85 }),
    leaf: new THREE.MeshStandardMaterial({ map: leafTexture, alphaTest: .35, side: THREE.DoubleSide, roughness: .9 }),
    black: new THREE.MeshStandardMaterial({ color: "#17211d", roughness: .72 }),
    gold: new THREE.MeshStandardMaterial({ color: "#b79b62", roughness: .42, metalness: .5 }),
    light: new THREE.MeshStandardMaterial({ color: "#fff5d9", emissive: "#ffe8b0", emissiveIntensity: 1.7 }),
    blueLight: new THREE.MeshStandardMaterial({ color: "#a7e3e6", emissive: "#59cbd8", emissiveIntensity: 2.2 })
  };

  function box(w, h, d, x, y, z, material, collide = false, parent = scene) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
    if (collide) colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
    return mesh;
  }

  function cylinder(rt, rb, h, x, y, z, material, segments = 10, parent = scene) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segments), material);
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }

  function roof(width, depth, x, y, z, rise = 1.35) {
    const w = width / 2, d = depth / 2, ridge = width * .32;
    const vertices = new Float32Array([
      -w,0,-d, w,0,-d, ridge,rise,0, -w,0,-d, ridge,rise,0, -ridge,rise,0,
      w,0,d, -w,0,d, -ridge,rise,0, w,0,d, -ridge,rise,0, ridge,rise,0,
      -w,0,d, -w,0,-d, -ridge,rise,0,
      w,0,-d, w,0,d, ridge,rise,0,
      -w,0,-d, -w,0,d, w,0,d, -w,0,-d, w,0,d, w,0,-d
    ]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(vertices, 3)); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mats.roof); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
    box(width + .3, .18, .22, x, y + .02, z - d, mats.darkWood);
    box(width + .3, .18, .22, x, y + .02, z + d, mats.darkWood);
    return mesh;
  }

  function latticePanel(width, height, x, y, z, rotationY = 0, parent = scene) {
    const group = new THREE.Group(); group.position.set(x, y, z); group.rotation.y = rotationY; parent.add(group);
    box(.11, height, .11, -width / 2, 0, 0, mats.darkWood, false, group);
    box(.11, height, .11, width / 2, 0, 0, mats.darkWood, false, group);
    box(width, .11, .11, 0, height / 2, 0, mats.darkWood, false, group);
    box(width, .11, .11, 0, -height / 2, 0, mats.darkWood, false, group);
    const count = Math.max(4, Math.floor(width / .26));
    const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(.035, height - .12, .045), mats.wood, count);
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) { m.makeTranslation(-width / 2 + .1 + i * (width - .2) / (count - 1), 0, 0); slats.setMatrixAt(i, m); }
    slats.castShadow = true; group.add(slats);
    return group;
  }

  function sign(text, sub, width, height, x, y, z, rotationY = 0, dark = false) {
    const c = document.createElement("canvas"); c.width = 1024; c.height = Math.round(1024 * height / width);
    const ctx = c.getContext("2d");
    ctx.fillStyle = dark ? "#1c2924" : "#e9e4d6"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = dark ? "#aa9060" : "#65715f"; ctx.lineWidth = 8; ctx.strokeRect(14, 14, c.width - 28, c.height - 28);
    ctx.fillStyle = dark ? "#e6d3a4" : "#344238"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `${Math.round(c.height * .39)}px "Songti SC", serif`; ctx.fillText(text, c.width / 2, c.height * .43);
    ctx.font = `${Math.round(c.height * .075)}px sans-serif`; ctx.fillText(sub, c.width / 2, c.height * .76);
    const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: tex, roughness: .8, side: THREE.DoubleSide }));
    mesh.position.set(x, y, z); mesh.rotation.y = rotationY; scene.add(mesh); return mesh;
  }

  function addLighting() {
    scene.add(new THREE.HemisphereLight("#e9f2ed", "#59604a", 1.05));
    const sun = new THREE.DirectionalLight("#fff1d2", 3.1);
    sun.position.set(-18, 28, 18); sun.castShadow = true;
    // 天井墙面面积大、距离阴影相机较远，低精度阴影图会产生斜向自斑。
    // 提高阴影贴图精度，并沿墙面法线偏移采样，避免墙面把阴影投到自己身上。
    sun.shadow.mapSize.set(isTouch ? 2048 : 4096, isTouch ? 2048 : 4096);
    Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 38, bottom: -42, near: 1, far: 90 });
    sun.shadow.bias = -.0001; sun.shadow.normalBias = .09; scene.add(sun);
    const fill = new THREE.DirectionalLight("#b8d4d7", .55); fill.position.set(15, 10, -35); scene.add(fill);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(110, 24, 12), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color("#7faebc") }, bottom: { value: new THREE.Color("#e4e8d8") } },
      vertexShader: "varying vec3 vP; void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
      fragmentShader: "uniform vec3 top;uniform vec3 bottom;varying vec3 vP;void main(){float h=clamp(normalize(vP).y*.8+.25,0.,1.);gl_FragColor=vec4(mix(bottom,top,h),1.);}"
    })); scene.add(sky);
  }

  function addGround() {
    box(80, .3, 120, 0, -.2, -18, mats.floor);
    box(5.4, .12, 28, 0, .01, 22, mats.stone);
    for (let i = 0; i < 18; i++) box(4.7, .02, .035, 0, .08, 10 + i * 1.55, mats.darkWood);
    const waterNormal = canvasTexture(256, (ctx, s) => {
      ctx.fillStyle = "#8080ff"; ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 2200; i++) { const v = 110 + Math.random() * 35; ctx.fillStyle = `rgb(${v},${v},255)`; ctx.fillRect(Math.random() * s, Math.random() * s, 2, 1); }
    }, 8, 8);
    const waterMat = new THREE.MeshPhysicalMaterial({ color: "#6d9990", roughness: .14, metalness: .18, transparent: true, opacity: .76, normalMap: waterNormal, normalScale: new THREE.Vector2(.22, .22), clearcoat: 1, clearcoatRoughness: .12 });
    for (const x of [-9.2, 9.2]) {
      box(6.6, .14, 10.5, x, .02, 20.5, mats.stone);
      const water = new THREE.Mesh(new THREE.PlaneGeometry(5.9, 9.8, 1, 1), waterMat);
      water.rotation.x = -Math.PI / 2; water.position.set(x, .12, 20.5); water.receiveShadow = true; scene.add(water);
      animated.push((t) => { waterNormal.offset.x = t * .008; waterNormal.offset.y = t * .005; });
    }
  }

  function addBamboo() {
    const count = isTouch ? 65 : 110;
    const stalk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.045, .065, 1, 6), mats.bamboo, count);
    const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(.65, 1.2), mats.leaf, count * 3);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scale = new THREE.Vector3();
    const spots = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (11.4 + Math.random() * 4.6), z = 10 + Math.random() * 24;
      const h = 3.4 + Math.random() * 3.2; spots.push([x, z, h]);
      pos.set(x, h / 2, z); e.set(0, 0, (Math.random() - .5) * .07); q.setFromEuler(e); scale.set(1, h, 1);
      m.compose(pos, q, scale); stalk.setMatrixAt(i, m);
      for (let j = 0; j < 3; j++) {
        pos.set(x + (Math.random() - .5) * 1.1, h * (.55 + j * .16), z + (Math.random() - .5) * 1.1);
        e.set((Math.random() - .5) * .7, Math.random() * Math.PI * 2, (Math.random() - .5) * 1.1); q.setFromEuler(e); scale.setScalar(.65 + Math.random() * .45);
        m.compose(pos, q, scale); leaves.setMatrixAt(i * 3 + j, m);
      }
    }
    stalk.castShadow = true; leaves.castShadow = true; scene.add(stalk, leaves);
    const uniforms = { uTime: { value: 0 }, uWind: { value: .55 } };
    mats.bamboo.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime; shader.uniforms.uWind = uniforms.uWind;
      shader.vertexShader = "uniform float uTime;uniform float uWind;\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n#ifdef USE_INSTANCING\ntransformed.x += sin(uTime*1.25+instanceMatrix[3].x*.8+instanceMatrix[3].z*.5)*pow(max(position.y+.5,0.),2.)*.028*uWind;\n#endif");
    };
    mats.leaf.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime; shader.uniforms.uWind = uniforms.uWind;
      shader.vertexShader = "uniform float uTime;uniform float uWind;\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n#ifdef USE_INSTANCING\ntransformed.x += sin(uTime*1.5+instanceMatrix[3].x+instanceMatrix[3].z)*.11*uWind;\n#endif");
    };
    animated.push((t) => { uniforms.uTime.value = t; });
  }

  function addTrees() {
    const foliageMats = ["#4f6d43", "#5e7c4b", "#708957"].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }));
    const spots = [[-15, 14, 1.2], [15, 6, 1], [-15, -27, 1.2], [14, -29, 1.1], [-8, -31, .85], [8, -31, .8]];
    spots.forEach(([x, z, s], index) => {
      cylinder(.18 * s, .32 * s, 4.4 * s, x, 2.2 * s, z, mats.darkWood, 7);
      for (let j = 0; j < 5; j++) {
        const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry((1.25 + Math.random() * .6) * s, 1), foliageMats[(index + j) % 3]);
        mesh.position.set(x + (Math.random() - .5) * 2.2 * s, (4 + Math.random() * 1.5) * s, z + (Math.random() - .5) * 2 * s);
        mesh.scale.y = .72; mesh.castShadow = true; scene.add(mesh);
      }
    });
    // 天井松树
    cylinder(.16, .3, 5.4, 4.8, 2.7, -29.5, mats.darkWood, 8);
    for (let i = 0; i < 7; i++) {
      const branch = cylinder(.06, .13, 2.4, 4.8 + Math.sin(i * 2.4) * .7, 3.4 + i * .25, -29.5 + Math.cos(i * 2.4) * .7, mats.darkWood, 6);
      branch.rotation.z = Math.sin(i * 2.4) * .75; branch.rotation.x = Math.cos(i * 2.4) * .75;
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.0 + Math.random() * .45, 1), foliageMats[i % 3]);
      crown.position.set(4.8 + Math.sin(i * 2.4) * 1.4, 4.2 + i * .18, -29.5 + Math.cos(i * 2.4) * 1.4); crown.scale.y = .38; crown.castShadow = true; scene.add(crown);
    }
  }

  function addRocks() {
    const mat = new THREE.MeshStandardMaterial({ color: "#6f776e", roughness: 1, flatShading: true });
    const spots = [[-6.4, 17.5, 1.2], [6.7, 22.8, .9], [-6.8, -27.8, 1.35], [3.1, -28.8, .8], [7.4, -30, .75]];
    spots.forEach(([x, z, s]) => {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), mat); rock.position.set(x, s * .42, z); rock.scale.set(1.2, .75, .85); rock.rotation.set(Math.random(), Math.random(), Math.random()); rock.castShadow = true; scene.add(rock);
    });
  }

  function addMuseum() {
    // 前庭外墙与月洞门
    box(11, 5.4, .55, -7.5, 2.7, 10, mats.wall, true);
    box(11, 5.4, .55, 7.5, 2.7, 10, mats.wall, true);
    box(4, 1.25, .55, 0, 4.78, 10, mats.wall, false);
    const moon = new THREE.Mesh(new THREE.TorusGeometry(2.16, .14, 8, 64), mats.darkWood); moon.position.set(0, 2.34, 9.68); moon.castShadow = true; scene.add(moon);
    roof(27, 4.8, 0, 5.4, 10, 1.25);
    sign("溯神话", "SU SHEN · DIGITAL ILLUSTRATION", 3.2, .82, 0, 4.78, 9.68);
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group(); hinge.position.set(side * 1.86, 0, 9.62); scene.add(hinge);
      const leaf = box(1.82, 3.95, .13, -side * .91, 1.98, 0, mats.wood, false, hinge);
      for (let i = 0; i < 5; i++) box(.035, 3.5, .16, -side * (.18 + i * .36), 1.98, .02, mats.darkWood, false, hinge);
      box(1.65, .07, .17, -side * .91, .65, .02, mats.darkWood, false, hinge);
      box(1.65, .07, .17, -side * .91, 3.3, .02, mats.darkWood, false, hinge);
      cylinder(.045, .045, .18, -side * 1.55, 1.85, .13, mats.gold, 10, hinge).rotation.x = Math.PI / 2;
      doorLeaves.push({ hinge, side });
    }

    // 主展厅
    box(.45, 6.4, 22, -8, 3.2, -1.3, mats.wall, true);
    box(.45, 6.4, 22, 8, 3.2, -1.3, mats.wall, true);
    box(3.4, 6.4, .45, -6.3, 3.2, -12.2, mats.wall, true);
    box(3.4, 6.4, .45, 6.3, 3.2, -12.2, mats.wall, true);
    box(3.2, 1.8, .45, 0, 5.5, -12.2, mats.wall, false);
    roof(19, 24, 0, 6.4, -1.3, 1.5);
    for (let z = 7; z > -12; z -= 3.8) {
      box(16, .22, .24, 0, 6.08, z, mats.darkWood);
      box(2.7, .08, .65, 0, 6.0, z - .35, mats.light);
      const spot = new THREE.SpotLight("#ffe8bd", 18, 13, .52, .65, 1.4); spot.position.set(0, 5.8, z - .35); spot.target.position.set(0, 1.8, z - 1.2); scene.add(spot, spot.target);
    }
    sign("瀚海秘境", "VOL. 01 · NATURE AND THE DEEP", 4.8, 1.25, 0, 4.8, -11.94);
    box(4.2, .42, .85, -3.8, .34, -2.5, mats.wood, true);
    box(4.2, .42, .85, 3.8, .34, -2.5, mats.wood, true);

    // 曲廊
    for (const side of [-1, 1]) {
      box(.35, 1.0, 10, side * 3.1, .5, -17.2, mats.wall, true);
      for (let z = -12.5; z >= -22; z -= 1.55) latticePanel(1.35, 3.5, side * 3.1, 2.85, z, Math.PI / 2);
      box(.25, .25, 10, side * 3.1, 4.7, -17.2, mats.darkWood);
    }
    roof(8, 11, 0, 4.85, -17.2, 1.0);
    sign("移步换景", "FROM THE DEEP TO THE WORLD", 2.5, .75, 0, 3.6, -22.0);

    // 天井庭院
    box(8.5, 3.7, .45, -6.75, 1.85, -36, mats.wall, true);
    box(8.5, 3.7, .45, 6.75, 1.85, -36, mats.wall, true);
    box(2, 2.0, .45, 0, 2.7, -36, mats.wall, false);
    box(.45, 3.7, 14, -11, 1.85, -29, mats.wall, true);
    box(.45, 3.7, 14, 11, 1.85, -29, mats.wall, true);
    box(12, .12, 7, -1, .02, -28.5, mats.stone);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(3.3, 48), new THREE.MeshPhysicalMaterial({ color: "#72988f", roughness: .12, metalness: .22, transparent: true, opacity: .78, clearcoat: 1 }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(-1.2, .11, -28.5); scene.add(pool);
    roof(24, 2.0, 0, 3.7, -35.8, .65);

    // 数字展厅
    box(.45, 6.6, 18, -8, 3.3, -45, mats.black, true);
    box(.45, 6.6, 18, 8, 3.3, -45, mats.black, true);
    box(16, 6.6, .45, 0, 3.3, -54, mats.black, true);
    box(4.7, 6.6, .45, -5.65, 3.3, -36, mats.black, true);
    box(4.7, 6.6, .45, 5.65, 3.3, -36, mats.black, true);
    box(3.4, 2.0, .45, 0, 5.6, -36, mats.black, false);
    roof(19, 20, 0, 6.6, -45, 1.4);
    for (let z = -38; z > -53; z -= 3.5) {
      box(14.5, .05, .06, 0, 6.25, z, mats.blueLight);
      const light = new THREE.PointLight("#7adce1", 9, 9, 1.7); light.position.set(0, 5.7, z); scene.add(light);
    }
    sign("尘世回响", "VOL. 02 · CIVILIZATION AND MYTH", 4.8, 1.25, 0, 4.9, -53.74, 0, true);
    for (const x of [-5.5, 5.5]) latticePanel(2.2, 4.2, x, 2.3, -52.8, 0);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(13, 15), new THREE.MeshPhysicalMaterial({ color: "#183f42", roughness: .08, metalness: .55, transparent: true, opacity: .55 }));
    water.rotation.x = -Math.PI / 2; water.position.set(0, .04, -45); scene.add(water);
    animated.push((t) => { water.material.opacity = .5 + Math.sin(t * .7) * .045; });
  }

  function addArtwork(work, x, y, z, rotationY, width = 1.9) {
    const ratio = work.height && work.width ? work.height / work.width : 1;
    const height = width * ratio;
    const group = new THREE.Group(); group.position.set(x, y, z); group.rotation.y = rotationY; scene.add(group);
    const frame = box(width + .14, height + .14, .09, 0, 0, 0, mats.darkWood, false, group);
    const texture = textureLoader.load(work.file, () => { if (window.__museumReady) renderer.render(scene, camera); });
    texture.encoding = THREE.sRGBEncoding; texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const artMat = new THREE.MeshStandardMaterial({ map: texture, roughness: .74, metalness: .02, emissive: "#ffffff", emissiveMap: texture, emissiveIntensity: .08 });
    const art = new THREE.Mesh(new THREE.PlaneGeometry(width, height), artMat); art.position.z = .052; art.userData.work = work; group.add(art);
    clickable.push(art); frame.userData.work = work; clickable.push(frame);
    const labelCanvas = document.createElement("canvas"); labelCanvas.width = 512; labelCanvas.height = 100;
    const ctx = labelCanvas.getContext("2d"); ctx.fillStyle = "#e8e4d8"; ctx.fillRect(0, 0, 512, 100); ctx.fillStyle = "#3b473d"; ctx.font = '30px "Songti SC",serif'; ctx.textAlign = "center"; ctx.fillText(`${work.id}  ${work.title}`, 256, 61);
    const labelTex = new THREE.CanvasTexture(labelCanvas); labelTex.encoding = THREE.sRGBEncoding;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(1.0, .195), new THREE.MeshStandardMaterial({ map: labelTex, roughness: .9 })); label.position.set(0, -height / 2 - .23, .055); group.add(label);
    return group;
  }

  function addArtworks() {
    hallIds.forEach((id, i) => {
      const work = workMap.get(id); if (!work) return;
      const side = i < 4 ? -1 : 1; const z = 5.3 - (i % 4) * 4.35;
      addArtwork(work, side * 7.74, 2.45, z, -side * Math.PI / 2, id === "05" ? 2.25 : 1.8);
    });
    digitalIds.forEach((id, i) => {
      const work = workMap.get(id); if (!work) return;
      const side = i < 4 ? -1 : 1; const z = -39.2 - (i % 4) * 4.0;
      addArtwork(work, side * 7.74, 2.55, z, -side * Math.PI / 2, id === "14" ? 2.1 : 1.8);
    });
  }

  function addAtmosphere() {
    const count = isTouch ? 220 : 450;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { positions[i * 3] = (Math.random() - .5) * 35; positions[i * 3 + 1] = .4 + Math.random() * 7; positions[i * 3 + 2] = 28 - Math.random() * 86; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: "#e8e4bd", size: .035, transparent: true, opacity: .52, depthWrite: false, blending: THREE.AdditiveBlending }));
    scene.add(dust); animated.push((t) => { dust.rotation.y = Math.sin(t * .035) * .025; dust.position.y = Math.sin(t * .22) * .08; });
    const fireGeo = new THREE.BufferGeometry(); const fp = new Float32Array(60 * 3);
    for (let i = 0; i < 60; i++) { fp[i * 3] = (Math.random() - .5) * 13; fp[i * 3 + 1] = .5 + Math.random() * 4; fp[i * 3 + 2] = -37 - Math.random() * 16; }
    fireGeo.setAttribute("position", new THREE.BufferAttribute(fp, 3));
    const fire = new THREE.Points(fireGeo, new THREE.PointsMaterial({ color: "#85f0ed", size: .055, transparent: true, opacity: .75, blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(fire);
    animated.push((t) => { fire.material.opacity = .55 + Math.sin(t * 1.4) * .18; fire.position.y = Math.sin(t * .5) * .12; });
  }

  function collides(x, z, radius = .27) {
    if (x < -19 || x > 19 || z > 31 || z < -55) return true;
    return colliders.some((b) => x > b.minX - radius && x < b.maxX + radius && z > b.minZ - radius && z < b.maxZ + radius);
  }

  function movePlayer(dt) {
    let forward = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + move.y;
    let strafe = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + move.x;
    const len = Math.hypot(forward, strafe); if (len > 1) { forward /= len; strafe /= len; }
    const speed = (keys.ShiftLeft || keys.ShiftRight ? 5.0 : 2.65) * dt;
    const dx = (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * speed;
    const dz = (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * speed;
    if (!collides(camera.position.x + dx, camera.position.z)) camera.position.x += dx;
    if (!collides(camera.position.x, camera.position.z + dz)) camera.position.z += dz;
    if (len > .05) walkPhase += dt * (keys.ShiftLeft ? 11 : 7);
    camera.position.y = 1.68 + (len > .05 && !reduceMotion ? Math.sin(walkPhase) * .018 : 0);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    const targetDoor = camera.position.z < 14.4 && camera.position.z > 7.4 ? 1 : 0;
    doorOpen += (targetDoor - doorOpen) * Math.min(1, dt * 3.5);
    doorLeaves.forEach(({ hinge, side }) => { hinge.rotation.y = side * doorOpen * 1.38; });
    updateLocation();
    updateHover();
  }

  function updateLocation() {
    const z = camera.position.z;
    const name = z > 10 ? "馆前庭院" : z > -12 ? "瀚海秘境" : z > -22 ? "竹影曲廊" : z > -36 ? "天井序厅" : "尘世回响";
    const el = document.getElementById("locationName");
    if (el.textContent !== name) el.textContent = name;
    const index = z > 10 ? 0 : z > -12 ? 1 : z > -22 ? 2 : z > -36 ? 3 : 4;
    document.querySelectorAll("[data-place]").forEach((button, i) => button.classList.toggle("active", i === index));
  }

  function updateHover() {
    raycaster.setFromCamera(center, camera);
    const hits = raycaster.intersectObjects(clickable, false);
    const next = hits.length && hits[0].distance < 5.2 ? hits[0].object.userData.work : null;
    if (next !== hoveredArt) {
      hoveredArt = next;
      document.getElementById("interactionHint").classList.toggle("show", !!hoveredArt && exploring && !overlayOpen);
      document.getElementById("interactionHint").querySelector("b").textContent = hoveredArt ? `《${hoveredArt.title}》 · 点击查看` : "走近作品，点击查看";
      canvas.style.cursor = hoveredArt ? "pointer" : exploring ? "grab" : "default";
    }
  }

  function startExploring() {
    exploring = true; document.body.classList.add("exploring"); document.getElementById("introCard").classList.add("hidden");
    document.getElementById("controlsHint").style.opacity = ".25";
    showToast("沿青石步道向前，月洞门将为你打开");
    if (audioContext && audioContext.state === "suspended") audioContext.resume();
  }

  const places = [
    { p: [0, 1.68, 25], y: 0, name: "馆前庭院" },
    { p: [0, 1.68, 6.4], y: 0, name: "卷一 · 瀚海秘境" },
    { p: [0, 1.68, -17.1], y: 0, name: "曲廊 · 移步换景" },
    { p: [0, 1.68, -25.0], y: 0, name: "天井序厅" },
    { p: [0, 1.68, -39.3], y: 0, name: "卷二 · 尘世回响" }
  ];

  function goPlace(index) {
    const place = places[index]; if (!place) return;
    startExploring(); closeTopOverlay(); camera.position.set(...place.p); yaw = place.y; pitch = 0; camera.rotation.set(pitch, yaw, 0); updateLocation(); showToast(place.name);
  }

  function showToast(text, duration = 2400) {
    const toast = document.getElementById("toast"); toast.textContent = text; toast.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), duration);
  }

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), .05); const t = clock.elapsedTime;
    if (exploring && !overlayOpen) movePlayer(dt);
    animated.forEach((fn) => fn(t));
    renderer.render(scene, camera);
  }

  function resize() {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
  }

  function setupControls() {
    addEventListener("resize", resize);
    addEventListener("keydown", (e) => {
      keys[e.code] = true;
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code) && exploring && !overlayOpen) e.preventDefault();
      if (e.code === "KeyE" && hoveredArt && !overlayOpen) openArtwork(hoveredArt.id, camera.position.z > -12 ? hallIds : digitalIds);
      if (e.code === "Escape" && document.pointerLockElement) document.exitPointerLock();
    });
    addEventListener("keyup", (e) => { keys[e.code] = false; });
    addEventListener("blur", () => { Object.keys(keys).forEach((key) => keys[key] = false); look.active = false; });

    canvas.addEventListener("pointerdown", (e) => {
      if (overlayOpen) return;
      look.active = true; look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; look.distance = 0;
      canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing";
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!look.active || e.pointerId !== look.id || overlayOpen) return;
      const dx = e.clientX - look.x, dy = e.clientY - look.y; look.distance += Math.abs(dx) + Math.abs(dy);
      yaw -= dx * .0032; pitch -= dy * .0028; pitch = Math.max(-1.25, Math.min(1.25, pitch));
      look.x = e.clientX; look.y = e.clientY;
      if (!exploring && look.distance > 18) startExploring();
    });
    const release = (e) => {
      if (e.pointerId !== look.id) return;
      const wasClick = look.distance < 7; look.active = false; look.id = null; canvas.style.cursor = hoveredArt ? "pointer" : "grab";
      if (wasClick) {
        if (!exploring) startExploring();
        else if (hoveredArt) openArtwork(hoveredArt.id, camera.position.z > -12 ? hallIds : digitalIds);
      }
    };
    canvas.addEventListener("pointerup", release); canvas.addEventListener("pointercancel", () => { look.active = false; });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("dblclick", () => { if (exploring && canvas.requestPointerLock) canvas.requestPointerLock(); });
    document.addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === canvas && exploring && !overlayOpen) { yaw -= e.movementX * .0022; pitch = Math.max(-1.25, Math.min(1.25, pitch - e.movementY * .0022)); }
    });

    const stick = document.getElementById("joystick"), knob = document.getElementById("joystickKnob");
    let stickId = null;
    const updateStick = (e) => {
      const r = stick.getBoundingClientRect(); let x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      const d = Math.hypot(x, y), max = r.width * .32; if (d > max) { x *= max / d; y *= max / d; }
      move.x = x / max; move.y = -y / max; knob.style.transform = `translate(${x}px,${y}px)`;
    };
    stick.addEventListener("pointerdown", (e) => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); updateStick(e); });
    stick.addEventListener("pointermove", (e) => { if (e.pointerId === stickId) updateStick(e); });
    const stopStick = () => { stickId = null; move.x = move.y = 0; knob.style.transform = ""; };
    stick.addEventListener("pointerup", stopStick); stick.addEventListener("pointercancel", stopStick);
  }

  function renderGuide(filter = "all") {
    const grid = document.getElementById("guideGrid"); grid.innerHTML = "";
    const list = filter === "all" ? works : works.filter((work) => work.volume.startsWith(filter));
    list.forEach((work) => {
      const card = document.createElement("button"); card.type = "button"; card.className = "guide-card";
      card.innerHTML = `<div class="guide-thumb"><img src="${work.file}" alt="${work.title}" loading="lazy"></div><div class="guide-card-meta"><b>${work.id}</b><span>${work.title}</span></div>`;
      card.addEventListener("click", () => { closeOverlay("guideOverlay", false); openArtwork(work.id, list.map((item) => item.id)); }); grid.appendChild(card);
    });
  }

  let currentArtList = works.map((work) => work.id), currentArtIndex = 0, lastFocused = null;
  function openOverlay(id) {
    const el = document.getElementById(id); if (!el) return;
    lastFocused = document.activeElement; overlayOpen = true; if (document.pointerLockElement) document.exitPointerLock();
    el.classList.add("open"); el.setAttribute("aria-hidden", "false");
    const target = el.querySelector(".close-button") || el.querySelector("button"); if (target) setTimeout(() => target.focus({ preventScroll: true }), 80);
    document.getElementById("interactionHint").classList.remove("show");
  }
  function closeOverlay(id, restoreFocus = true) {
    const el = document.getElementById(id); if (!el) return;
    el.classList.remove("open"); el.setAttribute("aria-hidden", "true");
    if (id === "videoOverlay") { const video = document.getElementById("showcaseVideo"); video.pause(); video.currentTime = 0; }
    if (!document.querySelector(".overlay.open")) overlayOpen = false;
    if (restoreFocus && lastFocused && lastFocused.focus) lastFocused.focus({ preventScroll: true });
  }
  function closeTopOverlay() {
    const list = [...document.querySelectorAll(".overlay.open")]; if (!list.length) return false;
    closeOverlay(list[list.length - 1].id); return true;
  }
  function restartCaption() {
    const caption = document.getElementById("artworkCaption"); caption.classList.remove("is-revealing", "instant"); void caption.offsetWidth; caption.classList.add("is-revealing");
  }
  function openArtwork(id, list = currentArtList) {
    const work = workMap.get(id); if (!work) return;
    currentArtList = list.length ? list : works.map((item) => item.id); currentArtIndex = Math.max(0, currentArtList.indexOf(id));
    const image = document.getElementById("artworkImage"); image.src = work.file; image.alt = `《${work.title}》——${work.desc}`;
    document.getElementById("artworkTitle").textContent = work.title; document.getElementById("artworkVolume").textContent = work.volume;
    document.getElementById("artworkDesc").textContent = work.desc; document.getElementById("artworkIndex").textContent = `${work.id} / 14`;
    document.getElementById("videoBtn").hidden = work.id !== "08"; document.getElementById("artworkCaption").scrollTop = 0;
    restartCaption(); openOverlay("artworkOverlay");
  }
  function adjacentArtwork(direction) {
    currentArtIndex = (currentArtIndex + direction + currentArtList.length) % currentArtList.length;
    const id = currentArtList[currentArtIndex], work = workMap.get(id), image = document.getElementById("artworkImage");
    image.src = work.file; image.alt = `《${work.title}》——${work.desc}`;
    document.getElementById("artworkTitle").textContent = work.title; document.getElementById("artworkVolume").textContent = work.volume;
    document.getElementById("artworkDesc").textContent = work.desc; document.getElementById("artworkIndex").textContent = `${work.id} / 14`;
    document.getElementById("videoBtn").hidden = work.id !== "08"; document.getElementById("artworkCaption").scrollTop = 0; restartCaption();
  }

  function setupUI() {
    document.getElementById("enterBtn").addEventListener("click", startExploring);
    document.getElementById("homeBtn").addEventListener("click", () => goPlace(0));
    document.getElementById("guideBtn").addEventListener("click", () => { renderGuide("all"); openOverlay("guideOverlay"); });
    document.getElementById("aboutBtn").addEventListener("click", () => openOverlay("aboutOverlay"));
    document.querySelectorAll("[data-place]").forEach((button) => button.addEventListener("click", () => goPlace(Number(button.dataset.place))));
    document.querySelectorAll(".filter").forEach((button) => button.addEventListener("click", () => {
      document.querySelectorAll(".filter").forEach((item) => item.classList.toggle("active", item === button)); renderGuide(button.dataset.filter);
    }));
    document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", (e) => { e.stopPropagation(); closeOverlay(button.dataset.close); }));
    document.querySelectorAll(".overlay").forEach((overlay) => overlay.addEventListener("click", (e) => { if (e.target === overlay) closeOverlay(overlay.id); }));
    document.getElementById("artworkOverlay").addEventListener("click", (e) => { if (!e.target.closest("button,video,a")) document.getElementById("artworkCaption").classList.add("instant"); });
    document.getElementById("artPrevBtn").addEventListener("click", () => adjacentArtwork(-1));
    document.getElementById("artNextBtn").addEventListener("click", () => adjacentArtwork(1));
    document.getElementById("videoBtn").addEventListener("click", () => { openOverlay("videoOverlay"); const v = document.getElementById("showcaseVideo"); v.currentTime = 0; const p = v.play(); if (p && p.catch) p.catch(() => {}); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && closeTopOverlay()) { e.preventDefault(); return; }
      if (document.getElementById("artworkOverlay").classList.contains("open") && ["ArrowLeft", "ArrowRight"].includes(e.key)) { e.preventDefault(); adjacentArtwork(e.key === "ArrowRight" ? 1 : -1); }
    });
    document.getElementById("soundBtn").addEventListener("click", toggleSound);
  }

  async function toggleSound() {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)(); audioGain = audioContext.createGain(); audioGain.gain.value = 0; audioGain.connect(audioContext.destination);
      const buffer = audioContext.createBuffer(1, audioContext.sampleRate * 3, audioContext.sampleRate); const data = buffer.getChannelData(0);
      let last = 0; for (let i = 0; i < data.length; i++) { last = (last + Math.random() * .04 - .02) / 1.02; data[i] = last * 3; }
      const source = audioContext.createBufferSource(); source.buffer = buffer; source.loop = true;
      const filter = audioContext.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 850;
      source.connect(filter); filter.connect(audioGain); source.start();
      const tone = audioContext.createOscillator(); tone.frequency.value = 174; const tg = audioContext.createGain(); tg.gain.value = .012; tone.connect(tg); tg.connect(audioGain); tone.start();
    }
    await audioContext.resume(); soundOn = !soundOn; audioGain.gain.setTargetAtTime(soundOn ? .22 : 0, audioContext.currentTime, .5);
    document.getElementById("soundBtn").textContent = soundOn ? "响" : "声"; showToast(soundOn ? "环境声已开启" : "环境声已关闭");
  }

  async function init() {
    setupUI(); setupControls(); renderGuide();
    addLighting(); addGround(); addBamboo(); addTrees(); addRocks(); addMuseum();
    loadingBar.style.width = "68%"; loadingText.textContent = "正在悬挂十四幅作品…";
    await new Promise((resolve) => setTimeout(resolve, 30));
    addArtworks(); addAtmosphere();
    const manager = new THREE.LoadingManager(); manager.onLoad = () => finish(); manager.onProgress = (_url, loaded, total) => { loadingBar.style.width = `${68 + loaded / total * 30}%`; };
    textureLoader.manager = manager;
    // TextureLoader 使用的 manager 在首次加载前设置；重新触发以确保进度准确。
    works.forEach((work) => textureLoader.load(work.file));
    setTimeout(finish, 4500);
    animate();
  }

  window.__museumDebug = { scene, camera, renderer, clickable, colliders, goPlace, openArtwork, get position() { return camera.position.toArray(); }, get yaw() { return yaw; } };

  let finished = false;
  function finish() {
    if (finished) return; finished = true; window.__museumReady = true;
    loadingBar.style.width = "100%"; loadingText.textContent = "美术馆已就绪";
    renderer.compile(scene, camera); renderer.render(scene, camera);
    setTimeout(() => { preloader.classList.add("loaded"); setTimeout(() => preloader.remove(), 950); }, 300);
  }

  init();
})();
