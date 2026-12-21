// Repetición en 3D: la pista con su relieve, la trazada de cada vuelta y un punto por coche.
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { atTime, type TracePoint } from '../lib/trackmap.js'
import { Segmented } from '../components'
import type { ReplayLap } from './Replay'

type Camera = 'free' | 'top' | 'follow'
const LIFTS: [string, string][] = [['1', '×1'], ['3', '×3'], ['6', '×6']]
const ROAD = 14 // metros de ancho del asfalto

const height = (p: TracePoint) => (Number.isFinite(p.y) ? p.y : 0)

/** Cinta a lo largo de una trazada: el asfalto o la línea de una vuelta. */
function ribbon(points: TracePoint[], width: number, up: number) {
  const n = points.length
  const position = new Float32Array(n * 6)
  const left: number[] = []
  const right: number[] = []
  for (let i = 0; i < n; i++) {
    const p = points[i]
    const a = points[Math.max(0, i - 2)]
    const b = points[Math.min(n - 1, i + 2)]
    let dx = b.x - a.x
    let dz = b.z - a.z
    const length = Math.hypot(dx, dz) || 1
    dx /= length
    dz /= length
    const nx = (-dz * width) / 2
    const nz = (dx * width) / 2
    const y = height(p) + up
    position.set([p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz], i * 6)
    left.push(p.x + nx, y, p.z + nz)
    right.push(p.x - nx, y, p.z - nz)
  }
  const index: number[] = []
  for (let i = 0; i < n - 1; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return { geometry, left, right }
}

function edge(coords: number[], color: number) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
  return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }))
}

/** Un punto de color con un borde blanco, para que se vea sobre cualquier fondo. */
function makeDot(color: string) {
  const dot = new THREE.Group()
  dot.add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color })))
  dot.add(new THREE.Mesh(new THREE.SphereGeometry(1.3, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide })))
  return dot
}

const isDark = () => {
  const chosen = document.documentElement.dataset.theme
  return chosen ? chosen === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}

interface Controller { preset(mode: Camera): void }

export default function Replay3D({ laps, t }: { laps: ReplayLap[]; t: number }) {
  const host = useRef<HTMLDivElement>(null)
  const control = useRef<Controller | null>(null)
  const live = useRef({ t, camera: 'free' as Camera, lift: 3 })
  const [camera, setCamera] = useState<Camera>('free')
  const [lift, setLift] = useState('3')
  const [failed, setFailed] = useState(false)
  live.current.t = t
  live.current.camera = camera
  live.current.lift = Number(lift)
  const relief = laps[0].points.some((p) => Number.isFinite(p.y) && p.y !== 0)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch {
      setFailed(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    el.appendChild(renderer.domElement)

    const reference = laps[0].points
    const scene = new THREE.Scene()
    const world = new THREE.Group() // lo que se estira al exagerar el relieve
    scene.add(world)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8aa0, 1.15))
    const sun = new THREE.DirectionalLight(0xffffff, 1.9)
    sun.position.set(300, 600, 200)
    scene.add(sun)

    const asphalt = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide })
    const road = ribbon(reference, ROAD, 0)
    world.add(new THREE.Mesh(road.geometry, asphalt))
    world.add(edge(road.left, 0xffffff), edge(road.right, 0xffffff))

    // la trazada de cada vuelta (la primera, más gruesa; la segunda encima, más fina) en dos grosores:
    // uno para verla de lejos y otro, mucho más fino, para cuando la cámara está cerca
    const lineSets = [[4, 2.2], [1.3, 0.7]].map(([first, second]) => laps.map((l, i) => {
      const line = ribbon(l.points, i ? second : first, i ? 0.5 : 0.25)
      const mesh = new THREE.Mesh(line.geometry, new THREE.MeshBasicMaterial({ color: l.color, side: THREE.DoubleSide }))
      world.add(mesh)
      return mesh
    }))

    const xs = reference.map((p) => p.x)
    const zs = reference.map((p) => p.z)
    const ys = reference.map(height)
    const [minX, maxX] = [Math.min(...xs), Math.max(...xs)]
    const [minZ, maxZ] = [Math.min(...zs), Math.max(...zs)]
    const [minY, maxY] = [Math.min(...ys), Math.max(...ys)]
    const cx = (minX + maxX) / 2
    const cz = (minZ + maxZ) / 2
    const radius = Math.max(maxX - minX, maxZ - minZ) / 2 + 60

    let grid: THREE.GridHelper | null = null
    const applyTheme = () => {
      const dark = isDark()
      scene.background = new THREE.Color(dark ? 0x17171a : 0xe9e9ee)
      asphalt.color.set(dark ? 0x4b4b54 : 0x5b5b66)
      if (grid) { world.remove(grid); grid.geometry.dispose(); (grid.material as THREE.Material).dispose() }
      grid = new THREE.GridHelper(radius * 3, 30, dark ? 0x3a3a42 : 0xc4c4cc, dark ? 0x2a2a30 : 0xd6d6dc)
      grid.position.set(cx, minY - 2, cz)
      world.add(grid)
    }
    applyTheme()
    const watcher = new MutationObserver(applyTheme)
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const query = matchMedia('(prefers-color-scheme: dark)')
    query.addEventListener('change', applyTheme)

    const dots = laps.map((l) => makeDot(l.color))
    dots.forEach((d) => scene.add(d))

    const view = new THREE.PerspectiveCamera(45, 1, 1, radius * 14)
    const controls = new OrbitControls(view, renderer.domElement)
    controls.enableDamping = true
    controls.maxPolarAngle = Math.PI * 0.495

    const heading = new THREE.Vector3()
    const wanted = new THREE.Vector3()
    const gaze = new THREE.Vector3()
    const before = new THREE.Vector3()
    let snap = true
    // los puntos van por encima de las líneas, que también se estiran con el relieve
    const lifted = (y: number, k: number) => (Number.isFinite(y) ? y : 0) * k + 0.5 * k + 1.5
    const place = (dot: THREE.Group, points: TracePoint[], ms: number, k: number) => {
      const p = atTime(points, ms)
      const a = atTime(points, ms - 120)
      const b = atTime(points, ms + 120)
      dot.position.set(p.x, lifted(p.y, k), p.z)
      heading.set(b.x - a.x, lifted(b.y, k) - lifted(a.y, k), b.z - a.z)
    }

    control.current = {
      preset(mode) {
        controls.enabled = mode !== 'follow'
        controls.enableRotate = mode === 'free'
        const k = live.current.lift
        const cy = ((minY + maxY) / 2) * k
        if (mode === 'free') view.position.set(cx + radius * 0.9, cy + radius * 0.85, cz + radius * 1.1)
        if (mode === 'top') view.position.set(cx, cy + radius * 2.4, cz + 1)
        if (mode !== 'follow') { controls.target.set(cx, cy, cz); controls.update() }
        snap = true
      },
    }

    const resize = () => {
      const w = el.clientWidth || 900
      const h = el.clientHeight || 480
      renderer.setSize(w, h, false)
      view.aspect = w / h
      view.updateProjectionMatrix()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()
    control.current.preset(live.current.camera)

    renderer.setAnimationLoop(() => {
      const { t: ms, camera: mode, lift: k } = live.current
      world.scale.y = k
      const near = mode === 'follow' || view.position.distanceTo(dots[0].position) < 150
      lineSets[0].forEach((m) => { m.visible = !near })
      lineSets[1].forEach((m) => { m.visible = near })
      laps.forEach((l, i) => {
        if (i === 0) before.copy(dots[0].position)
        place(dots[i], l.points, ms, k)
        if (i === 0 && before.distanceTo(dots[0].position) > 80) snap = true // un salto en el tiempo: la cámara no tiene que viajar
        // de lejos los puntos crecen para poder seguirlos; de cerca son pequeños
        dots[i].scale.setScalar(Math.max(0.6, Math.min(8, view.position.distanceTo(dots[i].position) / 100)))
        if (i === 0 && mode === 'follow') {
          // cámara detrás del primer punto, mirando hacia donde va
          if (heading.lengthSq() > 1e-4) heading.normalize(); else heading.set(0, 0, 1)
          wanted.copy(dots[0].position).addScaledVector(heading, -32)
          wanted.y += 12
          if (snap) { view.position.copy(wanted); snap = false } else view.position.lerp(wanted, 0.12)
          gaze.copy(dots[0].position).addScaledVector(heading, 30)
          gaze.y += 2
          view.lookAt(gaze)
        }
      })
      if (mode !== 'follow') controls.update()
      renderer.render(scene, view)
    })

    return () => {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      watcher.disconnect()
      query.removeEventListener('change', applyTheme)
      controls.dispose()
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else mat?.dispose()
      })
      renderer.dispose()
      renderer.domElement.remove()
      control.current = null
    }
  }, [laps])

  useEffect(() => { control.current?.preset(camera) }, [camera])

  if (failed) return <div className="empty">Este navegador no puede mostrar gráficos 3D. Usa la vista 2D.</div>
  return (
    <>
      <div className="toolbar">
        <Segmented<Camera> value={camera} onChange={setCamera}
          options={[['free', 'Cámara libre'], ['top', 'Desde arriba'], ['follow', 'Sigue a tu punto']]} />
        <label>Relieve <Segmented value={lift} onChange={setLift} options={LIFTS} /></label>
      </div>
      <div ref={host} className="replay3d" role="img" aria-label="Repetición de la vuelta en 3D" />
      <p className="hint">
        {relief
          ? 'Arrastra para girar, rueda para acercar y botón derecho para desplazarte. El relieve se exagera para que se note; cámbialo con «Relieve».'
          : 'Esta sesión no guardó la altura de la pista, así que se ve plana. Las sesiones nuevas sí la guardan.'}
      </p>
    </>
  )
}
