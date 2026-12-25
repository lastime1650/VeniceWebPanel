// GPU 자원 장부 (SPEC §4, INV-5): 새 파이프라인이 만드는 RenderTarget·StorageTexture·StorageBufferAttribute·ComputeNode·재질·텍스처를
//  주인(owner) 이름으로 등록하고, 크기 변경·칸 전환·청크 해제 때 주인 단위로 dispose. counts() 는 누수 검사(§14.3 자원)용.
//  프레임 루프 안에서 부르지 않음 (등록은 만들 때 한 번).

export type ResourceKind = 'renderTarget' | 'texture' | 'storageTexture' | 'storageBuffer' | 'compute' | 'material' | 'geometry' | 'node' | 'other';
interface Disposable { dispose?(): void }
interface Entry { kind: ResourceKind; owner: string; obj: Disposable; at: number }

class Registry {
  private live = new Map<Disposable, Entry>();
  private created = 0;
  private disposed = 0;

  /** 등록하고 그대로 돌려줌: const rt = registry.track('graph', 'renderTarget', new RenderTarget(...)) */
  track<T extends object>(owner: string, kind: ResourceKind, obj: T): T {
    const d = obj as Disposable;
    if (this.live.has(d)) return obj;
    this.live.set(d, { kind, owner, obj: d, at: performance.now() });
    this.created++;
    // three 객체는 dispose 때 'dispose' 사건을 냄 → 바깥에서 직접 dispose 해도 장부에서 빠짐
    const ev = obj as unknown as { addEventListener?: (t: string, f: () => void) => void };
    ev.addEventListener?.('dispose', () => { if (this.live.delete(obj)) this.disposed++; });
    return obj;
  }

  /** 하나 해제 */
  release(obj: Disposable) {
    if (!this.live.has(obj)) return;
    this.live.delete(obj); this.disposed++;
    try { obj.dispose?.(); } catch (e) { console.warn('[ResourceRegistry] dispose failed', e); }
  }

  /** 주인의 것을 모두 해제 (예: 'graph' = 파이프라인 그래프를 다시 지을 때) */
  releaseOwner(owner: string) {
    for (const e of [...this.live.values()]) if (e.owner === owner) this.release(e.obj);
  }

  /** 종류·주인별 살아 있는 개수 + 누계 (누수 검사: 순환 뒤 live 가 늘지 않아야 함) */
  counts() {
    const byKind: Record<string, number> = {}, byOwner: Record<string, number> = {};
    for (const e of this.live.values()) { byKind[e.kind] = (byKind[e.kind] ?? 0) + 1; byOwner[e.owner] = (byOwner[e.owner] ?? 0) + 1; }
    return { live: this.live.size, created: this.created, disposed: this.disposed, byKind, byOwner };
  }
}

/** 프로세스 하나에 장부 하나 (렌더러를 다시 만들어도 같은 장부) */
export const registry = new Registry();
export type { Registry };
