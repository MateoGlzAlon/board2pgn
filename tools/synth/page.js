import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { rng } from './rng.js'

let W = 1280, H = 720
const clamp = v => Math.min(1, Math.max(0, v))
const smooth = v => { v = clamp(v); return v * v * (3 - 2 * v) }
const mix = (a, b, u) => a + (b - a) * u
const V = (x, y, z) => new THREE.Vector3(x, y, z)

// Lathe profiles [radius, height]
const LATHE = {
  p: [[.29, 0], [.29, .07], [.25, .12], [.26, .16], [.17, .24], [.11, .42], [.10, .56], [.17, .60], [.17, .63], [.09, .66], [.15, .72], [.175, .80], [.15, .89], [.08, .95], [0, .965]],
  r: [[.33, 0], [.33, .09], [.28, .15], [.29, .19], [.20, .28], [.165, .5], [.165, .76], [.24, .84], [.25, .88], [.25, .98], [.17, .98], [.17, .93], [0, .93]],
  n: [[.33, 0], [.33, .09], [.28, .15], [.29, .19], [.23, .27], [.21, .33], [0, .34]],
  b: [[.32, 0], [.32, .09], [.27, .15], [.28, .19], [.18, .28], [.115, .55], [.10, .84], [.20, .89], [.20, .92], [.11, .95], [.17, 1.05], [.18, 1.14], [.13, 1.27], [.05, 1.36], [.055, 1.40], [.04, 1.44], [0, 1.45]],
  q: [[.37, 0], [.37, .10], [.31, .17], [.32, .22], [.20, .33], [.13, .65], [.12, 1.02], [.23, 1.08], [.23, 1.12], [.13, 1.15], [.16, 1.30], [.24, 1.46], [.19, 1.46], [.12, 1.50], [.07, 1.53], [.075, 1.58], [.04, 1.62], [0, 1.63]],
  k: [[.38, 0], [.38, .10], [.32, .17], [.33, .22], [.21, .34], [.14, .68], [.13, 1.10], [.25, 1.16], [.25, 1.20], [.14, 1.23], [.17, 1.36], [.22, 1.52], [.18, 1.57], [.06, 1.61], [0, 1.62]],
}
const GRIP = { p: .78, r: .86, n: .95, b: 1.1, q: 1.3, k: 1.36 } // height where the fingers grip

// Neck and head with elliptical sections: [y, z, x semi-axis, in-plane semi-axis]
function loft(sections) {
  const N = 28, pos = [], idx = []
  const dirs = sections.map((s, i) => {
    const a = sections[Math.max(0, i - 1)], b = sections[Math.min(sections.length - 1, i + 1)]
    return V(0, b[0] - a[0], b[1] - a[1]).normalize()
  })
  sections.forEach(([y, z, rx, rd], i) => {
    for (let k = 0; k < N; k++) {
      const a = k / N * Math.PI * 2, d = Math.sin(a) * rd
      pos.push(Math.cos(a) * rx, y - dirs[i].z * d, z + dirs[i].y * d)
    }
  })
  for (let i = 0; i < sections.length - 1; i++) for (let k = 0; k < N; k++) {
    const a = i * N + k, b = i * N + (k + 1) % N
    idx.push(a, a + N, b, b, a + N, b + N)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function solidKnight(add) {
  add(loft([[.28, .02, .22, .22], [.42, .05, .19, .22], [.60, .10, .155, .20], [.78, .12, .135, .18], [.93, .07, .12, .15], [1.03, 0, .10, .11], [1.07, -.03, .01, .01]]))
  add(loft([[1.02, .06, .01, .01], [1.0, .03, .10, .10], [.94, -.05, .125, .135], [.85, -.16, .11, .115], [.77, -.26, .085, .085], [.72, -.33, .08, .075], [.70, -.37, .05, .045], [.69, -.385, .005, .005]]))
  for (const s of [-1, 1]) {
    add(new THREE.ConeGeometry(.04, .15, 10), s * .065, 1.12, .02).rotation.z = -s * .2
    add(new THREE.SphereGeometry(.022, 8, 8), s * .115, .94, -.1)
  }
  add(loft([[1.09, .06, .01, .01], [1.04, .12, .035, .05], [.88, .25, .04, .05], [.68, .28, .04, .05], [.48, .25, .035, .045], [.40, .22, .005, .005]]))
}

function pieceMesh(type, material, solid) {
  const g = new THREE.Group()
  const add = (geo, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, material)
    m.position.set(x, y, z)
    m.castShadow = m.receiveShadow = true
    g.add(m)
    return m
  }
  add(new THREE.LatheGeometry(LATHE[type].map(p => new THREE.Vector2(...p)), 48))
  if (type === 'r') for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3
    add(new THREE.BoxGeometry(.13, .12, .08), Math.sin(a) * .21, 1.03, Math.cos(a) * .21).rotation.y = a
  }
  if (type === 'q') for (let i = 0; i < 9; i++) {
    const a = i * Math.PI * 2 / 9
    add(new THREE.SphereGeometry(.042, 10, 8), Math.sin(a) * .22, 1.48, Math.cos(a) * .22)
  }
  if (type === 'k') {
    add(new THREE.BoxGeometry(.06, .22, .05), 0, 1.71)
    add(new THREE.BoxGeometry(.17, .06, .05), 0, 1.73)
  }
  if (type === 'n' && solid) solidKnight(add)
  else if (type === 'n') {
    const s = new THREE.Shape()
    s.moveTo(-.17, 0)
    s.bezierCurveTo(-.27, .3, -.24, .62, -.06, .82)
    s.lineTo(-.03, .95); s.lineTo(.04, .83)
    s.bezierCurveTo(.13, .78, .22, .66, .33, .53)
    s.quadraticCurveTo(.36, .43, .27, .40)
    s.quadraticCurveTo(.15, .45, .07, .42)
    s.bezierCurveTo(.09, .30, .20, .18, .18, 0)
    const geo = new THREE.ExtrudeGeometry(s, { depth: .16, bevelEnabled: true, bevelSize: .035, bevelThickness: .06, bevelSegments: 4, curveSegments: 16 })
    geo.translate(0, 0, -.08)
    add(geo, 0, .31).rotation.y = Math.PI / 2 // muzzle towards -z
  }
  return g
}

function canvasTexture(size, draw) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  draw(c.getContext('2d'), size)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 16
  return t
}

function grain(ctx, x, y, w, h, strength, rand) {
  ctx.save()
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
  const phase = rand() * 9
  for (let i = 0; i < w / 5; i++) {
    const px = x + rand() * w, dark = rand() < .6
    ctx.strokeStyle = `rgba(${dark ? '20,8,0' : '255,235,205'},${rand() * strength * 1.6})`
    ctx.lineWidth = 1 + rand() * 4
    ctx.beginPath()
    for (let v = 0; v <= 8; v++) ctx.lineTo(px + Math.sin(v * .5 + phase + px * .004) * w * .02, y + h * v / 8)
    ctx.stroke()
  }
  ctx.restore()
}

// Fingers of a still picture: index, middle, ring, little finger and thumb. Without one of these the hand grips a piece.
const FINGERS = {
  open: [
    [[-.55, 1.45, .95], [-.6, 1.38, -.1], [-.62, 1.2, -.8], [-.6, .98, -1.4]], [[-.17, 1.5, .9], [-.16, 1.45, -.25], [-.15, 1.25, -1.05], [-.13, 1, -1.7]],
    [[.22, 1.5, 1], [.28, 1.42, -.1], [.32, 1.22, -.85], [.34, .98, -1.45]], [[.58, 1.4, 1.2], [.72, 1.32, .3], [.8, 1.15, -.3], [.84, .95, -.8]],
    [[-.55, 1.15, 1.9], [-1, 1.05, 1.35], [-1.3, .92, .8], [-1.45, .8, .25]],
  ],
  point: [
    [[-.55, 1.5, .95], [-.45, 1.4, 0], [-.4, 1, -.8], [-.36, .45, -1.4]], [[-.17, 1.6, .9], [-.02, 1.5, .05], [.06, 1, -.05], [.02, .75, .45]],
    [[.22, 1.55, 1], [.38, 1.45, .2], [.42, .95, .1], [.36, .72, .55]], [[.58, 1.4, 1.2], [.76, 1.3, .45], [.78, .9, .35], [.7, .72, .75]],
    [[-.55, 1.15, 1.9], [-.8, .95, 1.2], [-.5, .8, .6], [-.1, .75, .4]],
  ],
}

// Right hand: origin at the grip point, the arm goes towards +z.
function handMesh(cfg) {
  const g = new THREE.Group()
  const skin = new THREE.MeshPhysicalMaterial({ color: cfg.skin, roughness: .62, sheen: .3, sheenColor: '#ff9a7a' })
  const nail = new THREE.MeshStandardMaterial({ color: new THREE.Color(cfg.skin).lerp(new THREE.Color('#ffd9cc'), .45), roughness: .35 })
  const cloth = new THREE.MeshStandardMaterial({ color: cfg.sleeve, roughness: .95 })
  const add = (geo, mat, pos, scale) => {
    const m = new THREE.Mesh(geo, mat)
    if (pos) m.position.copy(pos)
    if (scale) m.scale.copy(scale)
    m.castShadow = m.receiveShadow = true
    g.add(m)
    return m
  }
  const finger = (pts, r) => {
    pts = pts.map(p => V(...p))
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 14), skin)
    for (const p of [pts[0], pts.at(-1)]) add(new THREE.SphereGeometry(r, 16, 12), skin, p)
    add(new THREE.SphereGeometry(r * 1.08, 16, 12), skin, pts[1])
    const tip = pts.at(-1).clone().lerp(pts.at(-2), .12)
    add(new THREE.SphereGeometry(r * .72, 12, 10), nail, tip.add(V(0, r * .35, -r * .5)))
  }
  const RADIUS = [.165, .17, .16, .135, .19]
  if (cfg.fingers) FINGERS[cfg.fingers].forEach((pts, i) => finger(pts, RADIUS[i]))
  else {
    finger([[-.55, 1.5, .95], [-.42, 1.45, -.05], [-.22, .75, -.42], [-.06, .06, -.3]], .165)
    finger([[-.17, 1.6, .9], [.02, 1.5, -.15], [.2, .75, -.42], [.2, .05, -.2]], .17)
    finger([[.22, 1.55, 1], [.42, 1.45, .1], [.58, .95, -.1], [.5, .6, .25]], .16)
    finger([[.58, 1.4, 1.2], [.78, 1.3, .45], [.85, .95, .3], [.75, .72, .6]], .135)
    finger([[-.55, 1.15, 1.9], [-.85, .85, 1.2], [-.55, .4, .65], [-.14, .04, .3]], .19)
  }
  const limb = (a, b, ra, rb, mat, flat = 1) => {
    const d = b.clone().sub(a)
    const m = add(new THREE.CylinderGeometry(rb, ra, d.length(), 28, 1), mat, a.clone().add(b).multiplyScalar(.5), V(1, 1, flat))
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize())
  }
  const wrist = V(.05, 1.75, 2.9), cuff = V(.1, 2.5, 5), far = V(.4, 6.2, 19)
  const palm = add(new THREE.SphereGeometry(1, 32, 24), skin, V(0, 1.42, 1.65), V(.86, .42, 1.15))
  palm.rotation.x = -.22
  limb(V(.02, 1.5, 1.9), wrist, .62, .5, skin, .72)
  add(new THREE.SphereGeometry(.5, 24, 16), skin, wrist, V(1, .74, 1))
  limb(wrist, cuff, .5, .68, skin, .85)
  limb(cuff, far, .86, 1.25, cloth)
  add(new THREE.TorusGeometry(.8, .09, 12, 32), cloth, cuff).lookAt(far)
  return g
}

window.setup = (cfg, plan) => {
  const rand = rng(cfg.seed + 1000)
  const hard = cfg.hard
  ;[W, H] = cfg.size ?? [1280, 720]
  const visits = [...plan.steps, ...(plan.feints ?? [])].sort((a, b) => a.start - b.start)
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(W, H)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  const out = Object.assign(document.createElement('canvas'), { width: W, height: H })
  const ctx = out.getContext('2d')

  const scene = new THREE.Scene()
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture
  scene.environmentIntensity = cfg.light.ambient
  const key = new THREE.DirectionalLight(cfg.light.color, cfg.light.intensity)
  key.position.set(...cfg.light.key)
  key.castShadow = true
  key.shadow.mapSize.set(4096, 4096)
  key.shadow.radius = cfg.light.softness
  key.shadow.normalBias = .02
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 45 })
  scene.add(key)

  // Table and board (playing surface at y = 0)
  const tableTex = canvasTexture(2048, (c, s) => {
    c.fillStyle = cfg.table; c.fillRect(0, 0, s, s)
    grain(c, 0, 0, s, s, cfg.tableGrain ?? .03, rand)
  })
  const table = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: tableTex, roughness: .6 }))
  table.rotation.x = -Math.PI / 2
  const half = cfg.board.half ?? 4.6, thick = cfg.board.thick ?? .35
  table.position.y = -thick
  table.receiveShadow = true
  scene.add(table)

  const boardTex = canvasTexture(cfg.board.pixels ?? 4096, (c, s) => {
    const u = s / (2 * half), o = (half - 4) * u
    c.fillStyle = cfg.board.frame; c.fillRect(0, 0, s, s)
    grain(c, 0, 0, s, s, cfg.board.grain, rand)
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const x = o + f * u, y = o + r * u
      c.fillStyle = (r + f) % 2 ? cfg.board.dark : cfg.board.light
      c.fillRect(x, y, u + 1, u + 1)
      c.fillStyle = `rgba(0,0,0,${rand() * .07})`
      c.fillRect(x, y, u + 1, u + 1)
      grain(c, x, y, u, u, cfg.board.grain, rand)
    }
    const { line, letters } = cfg.board
    if (line) {
      c.strokeStyle = line; c.lineWidth = u * .04
      c.strokeRect(o - u * .06, o - u * .06, u * 8.12, u * 8.12)
    }
    if (letters) {
      c.fillStyle = letters; c.font = `${u * Math.min(.3, (half - 4) * .7)}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'
      for (let i = 0; i < 8; i++) for (const e of [(half - 4) / 2 * u, s - (half - 4) / 2 * u]) {
        c.fillText('abcdefgh'[i], o + (i + .5) * u, e)
        c.fillText(8 - i, e, o + (i + .5) * u)
      }
    }
  })
  const gloss = { roughness: cfg.board.roughness ?? .5 }
  const side = new THREE.MeshStandardMaterial({ color: cfg.board.frame, ...gloss })
  const top = new THREE.MeshStandardMaterial({ map: boardTex, ...gloss })
  const board = new THREE.Mesh(new THREE.BoxGeometry(2 * half, thick, 2 * half), [side, side, top, side, side, side])
  board.position.y = -thick / 2
  board.castShadow = board.receiveShadow = true
  scene.add(board)

  const mats = Object.fromEntries(['white', 'black'].map(k => [k[0], new THREE.MeshPhysicalMaterial({
    color: cfg.pieces[k], roughness: cfg.pieces.roughness, clearcoat: cfg.pieces.coat ?? .35, clearcoatRoughness: .3,
  })]))
  const size = cfg.pieces.scale ?? 1
  const meshes = plan.pieces.map(p => {
    const m = pieceMesh(p.type, mats[p.color], cfg.pieces.solid ?? !!hard)
    m.scale.setScalar(size)
    m.position.set(p.x, 0, p.z)
    m.rotation.y = p.rot
    if (Math.abs(p.x) > half) m.position.y = -thick
    scene.add(m)
    return m
  })
  const hand = handMesh(cfg)
  scene.add(hand)

  const { elevation, azimuth, distance, fov, target } = cfg.camera
  const cam = new THREE.PerspectiveCamera(fov, W / H, .5, 100)
  const el = elevation * Math.PI / 180, az = azimuth * Math.PI / 180
  cam.position.set(
    target[0] + distance * Math.cos(el) * Math.sin(az),
    target[1] + distance * Math.sin(el),
    target[2] + distance * Math.cos(el) * Math.cos(az))
  cam.lookAt(...target)
  if (cfg.camera.turn) cam.rotateY(cfg.camera.turn[0]).rotateX(cfg.camera.turn[1]).rotateZ(cfg.camera.turn[2])
  cam.updateMatrixWorld()
  const aim = cam.quaternion.clone()

  // Vibration and knock: camera turns that amount to (dx, dy) px at the centre.
  const pxAngle = 2 * Math.tan(fov * Math.PI / 360) / H
  const turn = (dx, dy, roll = 0) => {
    cam.quaternion.copy(aim)
    cam.rotateY(dx * pxAngle)
    cam.rotateX(dy * pxAngle)
    cam.rotateZ(roll)
    cam.updateMatrixWorld()
  }
  const bumped = t => {
    if (!hard?.bump || plan.bumpAt === null || t < plan.bumpAt) return [0, 0]
    const s = t - plan.bumpAt, ring = 1 - Math.exp(-s * 9) * Math.cos(s * 38)
    return hard.bump.map(v => v * ring)
  }
  const shakeCam = t => {
    if (!hard) return
    const [bx, by] = bumped(t), a = hard.shake
    turn(bx + a * (.5 * Math.sin(t * 2.1) + .3 * Math.sin(t * 13.7 + 1) + .2 * Math.sin(t * 31 + 2)),
      by + a * (.5 * Math.sin(t * 1.7 + 4) + .3 * Math.sin(t * 16.3 + 3) + .2 * Math.sin(t * 27 + 5)),
      a * 3e-4 * Math.sin(t * 2.9))
  }

  // Lens: output pixel p (in half diagonals) reads p·(1+k·r²)/(1+k).
  const k = hard?.lens ?? 0
  const lensTarget = k && new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 })
  const lensScene = new THREE.Scene()
  if (k) lensScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { src: { value: lensTarget.texture }, k: { value: k }, aspect: { value: W / H } },
    vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `uniform sampler2D src; uniform float k, aspect; varying vec2 p;
      void main() {
        float r2 = (p.x * p.x * aspect * aspect + p.y * p.y) / (aspect * aspect + 1.);
        gl_FragColor = vec4(texture2D(src, p * (1. + k * r2) / (1. + k) * .5 + .5).rgb, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    depthTest: false,
  })))
  const lensCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1)
  const distort = p => { // inverse, by fixed-point iteration
    let x = p.x, y = p.y
    for (let i = 0; i < 40; i++) {
      const s = (1 + k) / (1 + k * (x * x * W * W + y * y * H * H) / (W * W + H * H))
      x = p.x * s; y = p.y * s
    }
    return { x, y }
  }

  // Someone walks between the light and the board: only their soft-edged shadow is seen.
  const person = new THREE.Mesh(new THREE.PlaneGeometry(10, 26), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }))
  person.castShadow = true
  person.visible = false
  person.frustumCulled = false
  person.customDepthMaterial = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'varying vec2 q; void main() { q = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 q;
      float blob(vec2 c, vec2 r) { return 1. - smoothstep(.65, 1.15, length((q - c) / r)); }
      void main() {
        float a = max(max(blob(vec2(0., 5.), vec2(1.5, 1.9)), blob(vec2(0., 3.), vec2(1.1, 2.))), blob(vec2(0., -3.), vec2(3.6, 6.2)));
        if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) >= a) discard;
        gl_FragColor = vec4(1.);
      }`,
  })
  if (hard) scene.add(person)
  const toLight = key.position.clone().normalize()
  const across = V(0, 1, 0).cross(toLight).normalize(), along = toLight.clone().cross(across)
  const movePerson = t => {
    const s = plan.passes?.find(p => t >= p.t && t < p.t + p.dur)
    person.visible = !!s
    if (!s) return
    const u = (t - s.t) / s.dur * 2 - 1 // slows down towards the middle
    person.position.copy(toLight).multiplyScalar(8)
      .addScaledVector(across, s.dir * 18 * (.35 * u + .65 * u ** 3) + s.stop * (1 - u * u))
      .addScaledVector(along, s.height)
    person.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, along, toLight))
  }

  const ground = x => Math.abs(x) > half ? -thick : 0
  const gripAt = (c, pose) => V(pose.x, ground(pose.x) + GRIP[plan.pieces[c.id].type] * size, pose.z)

  function pose(t) {
    // Everything is computed from scratch: a frame depends only on t.
    plan.pieces.forEach((p, i) => { meshes[i].position.set(p.x, ground(p.x), p.z); meshes[i].rotation.y = p.rot })
    hand.visible = false
    for (const s of visits) {
      if (t < s.start) break
      let handPos = null
      const dir = s.color === 'w' ? 1 : -1
      const first = s.carries[0], last = s.carries.at(-1)
      const above = p => V(p.x, 2.1, p.z)
      const entry = s.feint ? above(s.over[0]) : gripAt(first, first.from)
      if (s.hover) entry.y += .9
      const leave = s.feint ? above(s.over[1]) : gripAt(last, last.to)
      const rest = p => V(p.x * .6 + dir * 2, 4, dir * 18)
      const reach = (p, u) => { // u=0 out of frame, u=1 gripping
        const e = smooth(u)
        const v = rest(p).lerp(p, e)
        v.y += 1.2 * Math.sin(Math.PI * e)
        return v
      }
      if (t < s.enterEnd) handPos = reach(entry, (t - s.start) / (s.enterEnd - s.start))
      else if (t >= s.exitStart && t < s.end) handPos = reach(leave, 1 - (t - s.exitStart) / (s.end - s.exitStart))
      s.carries.forEach((c, i) => {
        if (t < c.t0) return
        const u = clamp((t - c.t0) / (c.t1 - c.t0)), e = smooth(u)
        const y = c.lift * Math.min(1, Math.sin(Math.PI * u) * 1.7) * (u < 1 ? 1 : 0)
        const m = meshes[c.id]
        m.position.set(mix(c.from.x, c.to.x, e), mix(ground(c.from.x), ground(c.to.x), e) + y, mix(c.from.z, c.to.z, e))
        m.rotation.y = mix(c.from.rot, c.to.rot, e)
        if (t < s.exitStart) {
          handPos = m.position.clone()
          handPos.y += GRIP[plan.pieces[c.id].type] * size
          const n = s.carries[i + 1]
          if (n && t > c.t1) {
            const v = smooth((t - c.t1 - .08) / (n.t0 - c.t1 - .16))
            handPos.lerp(gripAt(n, n.from), v)
            handPos.y += 1.1 * Math.sin(Math.PI * v)
          }
        }
      })
      if (s.feint && t >= s.enterEnd && t < s.exitStart) handPos = entry.lerp(leave, smooth((t - s.enterEnd) / (s.exitStart - s.enterEnd) * 3 - 1))
      if (!s.feint && t >= s.enterEnd && t < first.t0) handPos = entry.lerp(gripAt(first, first.from), s.hover ? smooth((t - first.t0 + .35) / .3) : 1)
      for (const n of s.nudges ?? []) {
        if (t < n.t0) continue
        const e = smooth((t - n.t0) / (n.t1 - n.t0))
        meshes[n.id].position.set(mix(n.from.x, n.to.x, e), 0, mix(n.from.z, n.to.z, e))
        meshes[n.id].rotation.y = mix(n.from.rot, n.to.rot, e)
      }
      if (handPos) {
        hand.visible = true
        if (hard) handPos.add(V(.012 * Math.sin(t * 9), .01 * Math.sin(t * 11 + 1), .012 * Math.sin(t * 7 + 2))) // hand tremor
        hand.position.copy(handPos)
        hand.rotation.y = Math.atan2(dir * 2.5 - handPos.x * .5, dir * 11 - handPos.z * .4)
      }
    }
  }

  // Slow drift plus an auto exposure that reacts late to the hand.
  const phase = rand() * 6
  const exposure = t => {
    if (hard) {
      // Abrupt auto exposure: it jumps when the hand comes or goes, and also for no reason.
      let g = 1
      for (const s of visits) g += hard.autoExposure * .7 * (smooth((t - s.start - .35) / .25) - smooth((t - s.end - .2) / .3))
      let prev = 1
      for (const j of plan.gains) if (t >= j.t) { g += (j.gain - prev) * smooth((t - j.t) / .2); prev = j.gain }
      return cfg.light.exposure * g
    }
    let h = 0
    for (const s of plan.steps) h += smooth((t - s.start - .4) / .8) * (1 - smooth((t - s.end) / .9))
    return cfg.light.exposure * (1 + .025 * Math.sin(t * .37 + phase) + .012 * Math.sin(t * 1.9) + .045 * h)
  }

  const project = () => [[-4, -4], [4, -4], [4, 4], [-4, 4]].map(([x, z]) => {
    const p = distort(V(x, 0, z).project(cam))
    return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H].map(v => Math.round(v * 100) / 100)
  })
  const corners = project()
  let bump
  if (hard?.bump) {
    turn(...hard.bump)
    bump = { t: Math.round(plan.bumpAt * 100) / 100, corners: project() }
    turn(0, 0)
  }

  window.renderFrame = (i, fps) => {
    const t = i / fps
    renderer.toneMappingExposure = exposure(t)
    const moving = visits.some(s => t >= s.start - .1 && t <= s.end + .1) || (plan.bumpAt && Math.abs(t - plan.bumpAt - .3) < .4)
    movePerson(t)
    const n = moving ? 8 : 1 // motion blur: 1/30 s shutter
    for (let j = 0; j < n; j++) {
      pose(t + j / n / 30)
      shakeCam(t + j / n / 30)
      if (k) renderer.setRenderTarget(lensTarget)
      renderer.render(scene, cam)
      if (k) {
        renderer.setRenderTarget(null)
        renderer.render(lensScene, lensCam)
      }
      ctx.globalAlpha = 1 / (j + 1)
      ctx.drawImage(renderer.domElement, 0, 0)
    }
    return out.toDataURL('image/jpeg', .96).slice(23)
  }
  if (cfg.still) scene.remove(hand), stills({ cfg, scene, cam, renderer, lensTarget, lensScene, lensCam, mats, thick, movePerson })
  return { corners, bump }
}

// Single pictures. window.shoot(shot) places the pieces and hands of `shot` and returns { jpg, cov }.
function stills({ cfg, scene, cam, renderer, lensTarget, lensScene, lensCam, mats, thick, movePerson }) {
  const { size, tall } = cfg.pieces
  scene.background = new THREE.Color(cfg.background)
  if (cfg.fill) {
    const l = new THREE.DirectionalLight(cfg.fill.color, cfg.fill.intensity)
    l.position.set(...cfg.fill.key)
    scene.add(l)
  }
  for (const p of cfg.props) {
    const m = new THREE.Mesh(p.round ? new THREE.CylinderGeometry(p.w / 2, p.w / 2, p.h, 32) : new THREE.BoxGeometry(p.w, p.h, p.d), new THREE.MeshStandardMaterial({ color: p.color, roughness: p.roughness }))
    m.position.set(p.x, p.h / 2 - thick, p.z)
    m.rotation.y = p.rot
    m.castShadow = m.receiveShadow = true
    scene.add(m)
  }
  if (cfg.pieces.grain) for (const [k, m] of Object.entries(mats)) { // wood
    const base = '#' + m.color.getHexString()
    m.map = canvasTexture(512, (c, s) => { c.fillStyle = base; c.fillRect(0, 0, s, s); grain(c, 0, 0, s, s, cfg.pieces.grain * (k === 'b' ? .3 : 1), rng(cfg.seed + 2000)) })
    m.color.set('#fff')
  }
  const pool = {}, hands = new THREE.Group()
  scene.add(hands)
  const take = (key, make) => {
    const list = pool[key] ??= { used: 0, all: [] }
    const m = list.all[list.used] ??= make()
    list.used++
    m.visible = true
    return m
  }
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: Math.round(H * 640 / W) })
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const sum = Object.assign(document.createElement('canvas'), { width: W, height: H }), add = sum.getContext('2d')

  // Distance from the camera to the hands, seen without anything else.
  const dw = 480, dh = Math.round(H * dw / W)
  const far = new THREE.WebGLRenderTarget(dw, dh, { type: THREE.FloatType })
  const distance = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'varying float d; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); d = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying float d; void main() { gl_FragColor = vec4(d, 0., 0., 1.); }',
  })
  // A hand hides most of a square, or most of the piece on it: '1'. About half: '?'.
  function covered(shot) {
    if (!shot.hands.length) return '0'.repeat(64)
    const others = scene.children.filter(o => o !== hands && o.visible), background = scene.background, map = new Float32Array(dw * dh * 4)
    for (const o of others) o.visible = false
    scene.background = null
    scene.overrideMaterial = distance
    renderer.setRenderTarget(far)
    renderer.setClearColor(0, 0)
    renderer.clear()
    renderer.render(scene, cam)
    renderer.readRenderTargetPixels(far, 0, 0, dw, dh, map)
    renderer.setRenderTarget(null)
    scene.overrideMaterial = null
    scene.background = background
    for (const o of others) o.visible = true
    const inverse = cam.matrixWorldInverse
    const share = points => points.filter(p => {
      const depth = -p.clone().applyMatrix4(inverse).z, q = p.project(cam)
      const i = Math.floor((q.x + 1) / 2 * dw), j = Math.floor((q.y + 1) / 2 * dh)
      const d = i >= 0 && j >= 0 && i < dw && j < dh ? map[(j * dw + i) * 4] : 0
      return d > 0 && d < depth - .05
    }).length / points.length
    let out = ''
    for (let s = 0; s < 64; s++) {
      const x = s % 8 - 3.5, z = (s >> 3) - 3.5, square = [], body = []
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) square.push(V(x + a * .2, 0, z + b * .2))
      const p = shot.pieces.find(p => p.sq === s)
      if (p) for (let a = 1; a <= 6; a++) for (const w of [-1, 0, 1]) { // across the view, so the whole width of the piece counts
        const side = V(1, 0, 0).applyQuaternion(cam.quaternion).multiplyScalar(w * .15 * size)
        body.push(V(p.x, p.y + LATHE[p.type].at(-1)[1] * size * tall * a / 6.5, p.z).add(side))
      }
      const most = Math.max(share(square), body.length ? share(body) : 0)
      out += most > .6 ? '1' : most < .35 ? '0' : '?'
    }
    return out
  }

  window.shoot = async shot => {
    for (const l of Object.values(pool)) { l.used = 0; for (const m of l.all) m.visible = false }
    for (const p of shot.pieces) {
      const m = take(p.color + p.type, () => { const m = pieceMesh(p.type, mats[p.color], cfg.pieces.solid); m.scale.set(size, size * tall, size); scene.add(m); return m })
      m.position.set(p.x, p.y ?? 0, p.z)
      m.rotation.set(0, p.rot, 0)
      p.mesh = m
    }
    for (const h of shot.hands) {
      h.mesh = take(`hand${h.who}${h.fingers}`, () => { const m = handMesh({ ...cfg.people[h.who], fingers: h.fingers }); hands.add(m); return m })
      h.mesh.scale.set(h.left ? -h.size : h.size, h.size, h.size)
      h.mesh.rotation.set(h.tilt[0], h.rot, h.tilt[1], 'YXZ')
      const held = shot.pieces.find(p => p.heldBy === h.id)
      if (held) h.y = held.y + GRIP[held.type] * size * tall
    }
    renderer.toneMappingExposure = cfg.light.exposure * shot.gain
    movePerson(shot.person ?? -1)
    const place = u => {
      for (const h of shot.hands) h.mesh.position.set(h.x + h.v[0] * u, h.y + h.v[1] * u, h.z + h.v[2] * u)
      for (const p of shot.pieces) if (p.heldBy !== undefined) {
        const { v } = shot.hands.find(h => h.id === p.heldBy)
        p.mesh.position.set(p.x + v[0] * u, p.y + v[1] * u, p.z + v[2] * u)
      }
    }
    place(0)
    const cov = covered(shot)
    const n = shot.hands.some(h => h.v.some(Boolean)) ? 8 : 1
    for (let j = 0; j < n; j++) {
      place(n > 1 ? j / (n - 1) - .5 : 0)
      if (lensTarget) renderer.setRenderTarget(lensTarget)
      renderer.render(scene, cam)
      if (lensTarget) {
        renderer.setRenderTarget(null)
        renderer.render(lensScene, lensCam)
      }
      add.globalAlpha = 1 / (j + 1)
      add.drawImage(renderer.domElement, 0, 0)
    }
    // What a phone and a video file do to the picture: soft focus, white balance, contrast, noise and compression
    const w = canvas.width, h = canvas.height, rand = rng(shot.seed)
    ctx.imageSmoothingQuality = 'high'
    ctx.filter = shot.blur > .15 ? `blur(${shot.blur}px)` : 'none'
    ctx.drawImage(sum, 0, 0, w, h)
    ctx.filter = 'none'
    const img = ctx.getImageData(0, 0, w, h), d = img.data
    if (shot.sharpen) { // as phones do: light and dark edges round everything
      ctx.filter = 'blur(1.2px)'
      ctx.drawImage(sum, 0, 0, w, h)
      ctx.filter = 'none'
      const soft = ctx.getImageData(0, 0, w, h).data
      for (let i = 0; i < d.length; i++) d[i] += shot.sharpen * (d[i] - soft[i])
    }
    for (let i = 0; i < d.length; i += 4) {
      const light = (rand() + rand() + rand() - 1.5) * 2 * shot.noise
      for (let c = 0; c < 3; c++) d[i + c] = 255 * (d[i + c] / 255 * shot.tint[c]) ** shot.gamma + light + (rand() - .5) * shot.noise
    }
    ctx.putImageData(img, 0, 0)
    const blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', shot.quality))
    ctx.drawImage(await createImageBitmap(blob), 0, 0)
    return { jpg: canvas.toDataURL('image/jpeg', .95).slice(23), cov }
  }
}
