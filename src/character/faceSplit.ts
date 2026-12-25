// 표정을 "눈·눈썹"과 "입"으로 나눠 쓰기
//  VRM의 감정 표정(happy 등)은 보통 얼굴 전체 모프(Fcl_ALL_Joy) 하나이고 overrideMouth=blend라서,
//  웃는 만큼 입모양(아·이·우·에·오)이 눌려 웃으며 말하면 입이 거의 안 움직인다.
//  VRoid 계열처럼 눈(EYE_)·눈썹(BRW_)·입(MTH_) 모프가 따로 있으면 그걸로 표정을 새로 만들어,
//  말하는 동안엔 눈은 계속 웃고 입은 입모양에 양보하게 한다 (입꼬리만 살짝 올라간 채로).
//  나뉜 모프가 없는 모델은 overrideMouth만 꺼서 입모양이 묻히지 않게 한다.
import { VRMExpression, VRMExpressionMorphTargetBind, type VRM } from '@pixiv/three-vrm';
import type * as THREE from 'three';

const EMOTIONS = ['happy', 'angry', 'sad', 'surprised', 'relaxed'] as const;
export type SplitEmotion = typeof EMOTIONS[number];
const VROID: Record<SplitEmotion, string> = { happy: 'Joy', angry: 'Angry', sad: 'Sorrow', surprised: 'Surprised', relaxed: 'Fun' };

export class FaceSplit {
  /** 눈·눈썹/입으로 나뉜 감정 */
  private split = new Set<SplitEmotion>();
  /** 말하면서 웃을 때 입꼬리 (닫힌 미소 모프) */
  private smileCorners = false;
  /** 눈썹만 따로 (말의 강세·질문에서 올라가는 눈썹, 안쓰러울 때 모이는 눈썹) */
  private brows = { up: false, worry: false };

  constructor(vrm: VRM) {
    const em = vrm.expressionManager;
    if (!em) return;
    // 입모양을 누르는 설정은 끄고, 섞는 건 여기서 직접 한다
    for (const name of EMOTIONS) {
      const ex = em.getExpression(name);
      if (ex) ex.overrideMouth = 'none';
    }
    // 얼굴 모프(Fcl_MTH_A)가 있는 메시 조각들 (한 얼굴이 여러 프리미티브로 나뉘어 있을 수 있음)
    const face: THREE.Mesh[] = [];
    vrm.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.morphTargetDictionary && Object.keys(m.morphTargetDictionary).some((k) => k.endsWith('Fcl_MTH_A'))) face.push(m);
    });
    if (!face.length) return;
    const d = face[0].morphTargetDictionary!;
    const idx = (suffix: string) => {
      const k = Object.keys(d).find((n) => n.endsWith(suffix));
      // 모든 조각에서 같은 번호여야 함
      if (k === undefined || face.some((m) => m.morphTargetDictionary![k] !== d[k])) return -1;
      return d[k];
    };
    const make = (name: string, suffixes: string[]) => {
      const ids = suffixes.map(idx);
      if (ids.some((i) => i < 0)) return false;
      const ex = new VRMExpression(name);
      for (const index of ids) ex.addBind(new VRMExpressionMorphTargetBind({ primitives: face, index, weight: 1 }));
      vrm.scene.add(ex);
      em.registerExpression(ex);
      return true;
    };
    for (const e of EMOTIONS) {
      const p = VROID[e];
      if (make(`${e}Upper`, [`Fcl_EYE_${p}`, `Fcl_BRW_${p}`]) && make(`${e}Mouth`, [`Fcl_MTH_${p}`])) this.split.add(e);
    }
    this.smileCorners = make('smileCorners', ['Fcl_MTH_Fun']);
    this.brows.up = make('browUp', ['Fcl_BRW_Surprised']);
    this.brows.worry = make('browWorry', ['Fcl_BRW_Sorrow']);
  }

  /**
   * 감정 세기를 얼굴에 적용.
   * @param talk 0~1 지금 말하는 정도 (말소리가 나는 동안 1) — 입 쪽 감정을 그만큼 입모양에 양보
   */
  apply(em: NonNullable<VRM['expressionManager']>, values: Record<string, number>, talk: number) {
    let corners = 0;
    for (const e of EMOTIONS) {
      const w = values[e] || 0;
      if (this.split.has(e)) {
        em.setValue(e, 0);
        em.setValue(`${e}Upper`, w);
        // 입 쪽: 놀람(오 모양)·웃음(벌린 미소)은 말과 부딪히니 크게 양보, 나머지는 조금만
        const yieldK = e === 'happy' || e === 'surprised' ? 0.9 : 0.55;
        em.setValue(`${e}Mouth`, w * (1 - yieldK * talk));
        if (e === 'happy') corners += w * 0.5 * talk;
      } else {
        // 나뉜 모프가 없는 모델: 말하는 동안 얼굴 전체 감정을 조금 낮춰 입모양과 덜 부딪히게
        em.setValue(e, w * (e === 'relaxed' ? 1 : 1 - 0.35 * talk));
      }
    }
    if (this.smileCorners) em.setValue('smileCorners', Math.min(0.6, corners));
  }

  /**
   * 얼굴의 운율: 감정과 따로 움직이는 눈썹 (감정 표정 위에 더해짐)
   *  up: 강세·질문·놀람에서 잠깐 올라감, worry: 안쓰러운 얘기를 들을 때 살짝 모임
   */
  brow(em: NonNullable<VRM['expressionManager']>, up: number, worry: number) {
    if (this.brows.up) em.setValue('browUp', Math.max(0, Math.min(1, up)));
    if (this.brows.worry) em.setValue('browWorry', Math.max(0, Math.min(1, worry)));
  }

  /** 입모양 세기 배율 (웃음이 입을 다 가리지 않으니 거의 그대로) */
  mouthScale(happy: number) {
    return this.split.has('happy') ? 1 - 0.1 * happy : 1 - 0.25 * happy;
  }
}
