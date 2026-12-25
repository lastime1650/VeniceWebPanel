// 구운 빛 볼륨 읽기 (public/bake/<area>.vol.{json,bin}, scripts/render/bake-volume.mjs + bake-trace.mjs 로 만듦)
//  세 3D 텍스처 RGBA8 (칸 1 m): A 하늘 보임 L1, B 하늘빛·등빛 되튐, C 햇빛 되튐 — inject.ts 의 셰이더가 씀
import * as THREE from 'three';
import { PR } from './inject';

export interface VolMeta { min: [number, number, number]; dims: [number, number, number]; cell: number; bmax: number; sun: { elev: number; az: number } }

export class BakeVolume {
  meta: VolMeta | null = null;
  private tex: THREE.Data3DTexture[] = [];
  /** 보통 값: 하늘빛 가림 1, 되튐 배율 (사진과 맞춰 고름) */
  params = { skyGain: 1, bounceSky: 1, bounceSun: 1, bounceLamp: 0.5 };   // 등 되튐 0.5 (A/B #3)

  async load(area: string, opts: { half?: boolean } = {}) {
    // 폰: 미리 반 해상도로 구운 것 (칸 2 m, 1/8 크기)
    const base = `/bake/${area}${opts.half ? '.half' : ''}`;
    const okJson = (r: Response) => r.ok && (r.headers.get('content-type') ?? '').includes('json');
    const meta = (await fetch(`${base}.vol.json`).then((r) => (okJson(r) ? r.json() : null)).catch(() => null)) as VolMeta | null;
    if (!meta) return false;
    let all: Uint8Array;
    const gz = await fetch(`${base}.vol.bin.gz`).catch(() => null);
    if (gz && gz.ok && !(gz.headers.get('content-type') ?? '').includes('html')) {
      // vite·서버가 Content-Encoding 없이 그대로 주면 여기서 풂 (이미 풀려 왔으면 gzip 머리 1f 8b 가 없음)
      const raw = new Uint8Array(await gz.arrayBuffer());
      all = raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : raw;
    } else all = new Uint8Array((await fetch(`${base}.vol.bin`).then((r) => r.arrayBuffer())) as ArrayBuffer);
    const [nx, ny, nz] = meta.dims, cell = meta.cell;
    const N = nx * ny * nz;
    this.dispose();
    this.tex = [0, 1, 2].map((i) => {
      const t = new THREE.Data3DTexture(all.slice(i * N * 4, (i + 1) * N * 4), nx, ny, nz);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
      t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
      t.unpackAlignment = 1; t.needsUpdate = true;
      return t;
    });
    this.meta = meta;
    PR.prVolA.value = this.tex[0]; PR.prVolB.value = this.tex[1]; PR.prVolC.value = this.tex[2];
    PR.prVolMin.value.set(...meta.min);
    PR.prVolInv.value.set(1 / (nx * cell), 1 / (ny * cell), 1 / (nz * cell));
    PR.prVolCell.value = cell;
    this.apply();
    return true;
  }
  apply() {
    const p = this.params;
    PR.prSkyGain.value = p.skyGain;
    PR.prVolScale.value.set(p.bounceSky, p.bounceSun, p.bounceLamp, this.meta?.bmax ?? 0.6);
  }
  set on(v: boolean) { PR.prVolOn.value = v && this.tex.length ? 1 : 0; }
  get on() { return PR.prVolOn.value > 0.5; }
  dispose() { for (const t of this.tex) t.dispose(); this.tex = []; PR.prVolOn.value = 0; }
}

