// 정밀 건물·교량. 건물의 원본 윤곽은 검색, 보행 충돌, 주변 상가 방향 계산에 계속 쓴다.
// GLB의 좌표는 Y-up 미터. 건물은 중심점 지면, 교량은 HD 도로와 동일한 절대 높이를 쓴다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
// Claude V5.1 track releases (orchestrator-approved, Meshopt+KTX2 through the V5.1 bridge).
import { ClaudeReleases } from '../../../../pipelines/seoul_v5/claude/bridge/releases';

export type CityIcon = {
  key: string; name: string; x: number; z: number;
  source: [number, number, number, number, number][];
  piers: number[][]; version: [string, string];
  axis?: [number, number, number, number, number];
  river?: { level:number; runs:[number,number,number][] };
};
type Terrain = {
  ensure(x: number, z: number, x1: number, z1: number): Promise<void>;
  at(x: number, z: number): number;
};
type State = {
  spec: CityIcon; bridge: boolean;
  view?: THREE.Group; level?: number; pending?: Promise<void>;
  unavailable: Set<number>; retired: boolean;
};

function release(view: THREE.Group) {
  view.removeFromParent();
  const mats = new Set<THREE.Material>();
  view.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
  });
  // All meshes use vertex colours, without textures shared with other tiles.
  for (const m of mats) m.dispose();
}

export class SeoulLandmarks {
  private loader = new GLTFLoader();
  private features: State[] = [];
  private owned = new Map<string, State[]>();
  readonly ready: Promise<void>;
  private river = new Map<number, number>();
  private reading = true;
  private disposed = false;
  private center = new THREE.Vector2();
  private focus?: THREE.Vector3;
  private eye?: THREE.Vector3;
  private bindings = new WeakMap<number[], CityIcon>();
  private made = 0;
  private freed = 0;
  private claude?: ClaudeReleases;
  constructor(private group: THREE.Group, private ground: Terrain, buildings: boolean, bridges: boolean) {
    if (buildings && new URLSearchParams(location.search).get('claudeV5') !== '0') this.claude = new ClaudeReleases(group, ground);
    this.ready = Promise.all([buildings ? this.read('buildings') : null, bridges ? this.read('bridges') : null])
      .then(() => { this.reading = false; });
  }
  private async read(layer: string) {
    try {
      const r = await fetch('/seoul-landmarks/' + layer + '.json');
      if (!r.ok) throw Error(String(r.status));
      const specs: CityIcon[] = await r.json();
      if (this.disposed) return;
      for (const spec of specs) {
        const state: State = {spec, bridge: layer === 'bridges', unavailable: new Set(), retired: false};
        this.features.push(state);
        if (spec.river) {
          for (const [j,a,b] of spec.river.runs)
            for (let i=a;i<=b;i++) this.river.set(j*65536+i,spec.river.level);
        }
        for (const [i,j] of spec.source) {
          const id = i + ',' + j;
          const list = this.owned.get(id) ?? [];
          if (!list.includes(state)) list.push(state);
          this.owned.set(id,list);
        }
      }
    } catch (e) { console.warn('Seoul landmarks unavailable', layer, e); }
  }

  get busy() { return this.reading || this.features.some(s => s.pending) || !!this.claude?.busy; }
  /** KTX2 support detection for the V5.1 releases; nothing of them loads before this. */
  attachRenderer(r: THREE.WebGLRenderer) { this.claude?.attachRenderer(r); }
  status() {
    return [...this.features.filter(s => s.view).map(s => ({key:s.spec.key,lod:s.level})), ...(this.claude?.status() ?? [])];
  }
  get lifecycle() { return {created:this.made, disposed:this.freed}; }
  private level(s: State) {
    const {x,z} = s.spec, p = this.eye;
    if (!p) return 1;
    // Hysteresis avoids repeated reloads when walking along the threshold.
    return Math.hypot(p.x-x,p.z-z) < (s.level === 0 ? 445 : 390) ? 0 : 1;
  }
  private distance(s: State) {
    const p = this.focus;
    return p ? Math.hypot(p.x-s.spec.x,p.z-s.spec.z) : Infinity;
  }

  private async fetchModel(s: State, level: number) {
    const {key,x,z,version} = s.spec;
    const url = '/seoul-landmarks/' + key + (level ? '.lod1' : '') + '.glb?v=' + version[level];
    try {
      if (!s.bridge) await this.ground.ensure(x-2,z-2,x+2,z+2);
      if (this.disposed || s.retired) return;
      const gltf = await this.loader.loadAsync(url);
      const view = gltf.scene;
      this.made++;
      if (this.disposed || s.retired) { release(view); this.freed++; return; }
      view.name = 'seoul-landmark-' + key;
      view.position.set(x,s.bridge ? 0 : this.ground.at(x,z),z);
      view.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        o.receiveShadow = true;
        o.castShadow = level === 0;
        if (s.bridge) {
          // An HD road streams within a 450 m radius. Do not leave beams floating beyond it.
          const mat = o.material as THREE.MeshStandardMaterial;
          mat.onBeforeCompile = shader => {
            shader.uniforms.cityCenter = {value: this.center};
            shader.vertexShader = 'varying vec2 bridgePoint;\n' + shader.vertexShader.replace(
              '#include <project_vertex>', 'bridgePoint = (modelMatrix * vec4(transformed,1.)).xz;\n#include <project_vertex>');
            shader.fragmentShader = 'varying vec2 bridgePoint; uniform vec2 cityCenter;\n' + shader.fragmentShader.replace(
              '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(distance(bridgePoint,cityCenter)>413.) discard;');
          };
          mat.customProgramCacheKey = () => 'seoulBridgeClip1';
          o.castShadow = false;
        }
      });
      if (s.view) { release(s.view); this.freed++; }
      s.view = view;
      s.level = level;
      this.group.add(view);
    } catch (e) {
      s.unavailable.add(level);
      console.warn('Seoul model unavailable',key,level,e);
    }
  }
  private load(s: State) {
    if (s.pending) return s.pending;
    const wanted = this.level(s);
    if (s.level === wanted || (s.view && s.unavailable.has(wanted)) || s.unavailable.size===2) return;
    s.retired = false;
    const level = s.unavailable.has(wanted) ? 1-wanted : wanted;
    s.pending = this.fetchModel(s,level).then(async () => {
      if (!s.view && !s.retired && !this.disposed && !s.unavailable.has(1-level))
        await this.fetchModel(s,1-level);
    }).finally(() => { s.pending = undefined; });
    return s.pending;
  }
  // A failed download leaves the original extrusion in place. Match only the source tile's
  // quantized footprint, never a radius around the model or an ambiguous building name.
  async prepare(i: number, j: number, rows: [number[], ...unknown[]][]) {
    await this.ready;
    await this.claude?.prepare(i, j, rows);
    const entries = this.owned.get(i + ',' + j);
    if (!entries || this.disposed) return;
    await Promise.all(entries.map(async s => {
      const hits = rows.filter(([f]) => s.spec.source.some(([a,b,x,z,n]) =>
        a===i && b===j && n===f.length && x===Math.round(f[0]*20) && z===Math.round(f[1]*20)));
      if (!hits.length || this.distance(s)>1350) return;
      await this.load(s);
      if (s.view) for (const [f] of hits) this.bindings.set(f,s.spec);
    }));
  }
  replacement(f: number[]) { return this.bindings.get(f) ?? this.claude?.replacement(f); }
  /** Claude V5.1 standalone releases (no rapid host): lend their NGII outline to the chunk's walking blockers while live. */
  claudeBlockers(i: number, j: number, list: unknown[]) { this.claude?.blockers(i, j, list); }
  claudeClip(f: number[]) { return this.claude?.clipRow(f); }
  /** Walking floor inside a live Claude ground cut (releases.ts floorAt), else undefined. */
  claudeFloor(x: number, z: number) { return this.claude?.floorAt(x, z); }
  /** A shop POI that belongs to a Claude release model (inside / within 3 m of its outline): no chunk places it on a rapid row. */
  shopOwned(x: number, z: number) { return !!this.claude?.shopOwned(x, z); }
  /** Match the same footprint key for distant meshes. A failed or retired GLB
   * immediately gives its footprint back to the distant building layer. */
  skylineOwner(i:number,j:number,x:number,z:number,n:number) {
    const owner=this.owned.get(i+','+j)?.find(s=>s.spec.source.some(([a,b,u,v,k])=>
      i===a && j===b && n===k && x===u && z===v));
    return owner ? ()=>!!owner.view : this.claude?.skylineOwner(i,j,x,z,n);
  }
  riverAt(x:number,z:number) {
    return this.river.get(Math.round(z/5)*65536+Math.round(x/5));
  }
  // HD bridge tiles often contain only decks. The ground road distance field is then null.
  // Clip just the duplicate, bridge-tagged OSM strips. Preserve the original route and approaches.
  outsideDeck(pts: number[]): number[][] {
    const axes = this.features.filter(s => s.spec.axis);
    const over = (x: number, z: number) => axes.some(({spec}) => {
      const dx=x-spec.x, dz=z-spec.z;
      if (Math.abs(dx)>670 || Math.abs(dz)>670) return false;
      const [slope,offset,drift,half,length]=spec.axis!;
      const norm=Math.hypot(1,slope), along=(dx*slope+dz)/norm;
      return Math.abs(along)<length+265 && Math.abs((dx-dz*slope)/norm-offset-along*drift)<half+6 &&
        this.riverAt(x,z)!==undefined;
    });
    const parts: number[][]=[];
    let active: number[]|undefined, changed=false;
    for (let i=2;i<pts.length;i+=2) {
      const x=pts[i-2], z=pts[i-1], dx=pts[i]-x, dz=pts[i+1]-z;
      const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/5));
      for (let j=0;j<n;j++) {
        const t=(j+.5)/n;
        if (over(x+dx*t,z+dz*t)) { changed=true; active=undefined; continue; }
        if (!active) { active=[x+dx*j/n,z+dz*j/n]; parts.push(active); }
        active.push(x+dx*(j+1)/n,z+dz*(j+1)/n);
      }
    }
    return changed ? parts : [pts];
  }
  update(focus: THREE.Vector3, eye: THREE.Vector3) {
    this.focus = focus;
    this.eye = eye;
    this.center.set(focus.x,focus.z);
    this.claude?.update(focus, eye);
    for (const s of this.features) {
      const d = this.distance(s);
      if (d < (s.bridge ? 820 : 1220)) {
        if (!s.pending && s.level!==this.level(s)) void this.load(s);
      } else if (d > (s.bridge ? 920 : 1450)) {
        s.retired = true;
        if (s.view) { release(s.view); this.freed++; s.view=undefined; s.level=undefined; }
      }
    }
  }
  dispose() {
    this.disposed = true;
    this.claude?.dispose();
    for (const s of this.features) {
      s.retired = true;
      if (s.view) { release(s.view); this.freed++; }
    }
    this.features.length=0;
    this.river.clear();
    this.owned.clear();
  }
}
