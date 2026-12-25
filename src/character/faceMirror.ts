// 웹캠으로 사용자 표정 읽기 (MediaPipe Face Landmarker, Apache-2.0) — 선택 기능
// 52개 blendshape 중 웃음·놀람·찡그림만 골라 0~1로 매끄럽게 만든다.
// 영상은 브라우저 안에서만 처리하고 서버로 보내지 않는다.
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { UserFace } from './behavior';

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class FaceMirror {
  readonly face: UserFace = { present: false, smile: 0, surprise: 0, frown: 0 };
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private timer = 0;
  private lastTs = -1;
  private missing = 0;

  private constructor(private landmarker: FaceLandmarker) {
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
  }

  static async create() {
    const files = await FilesetResolver.forVisionTasks('/mediapipe');
    const make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
    });
    let lm: FaceLandmarker;
    try { lm = await make('GPU'); } catch { lm = await make('CPU'); }
    return new FaceMirror(lm);
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' }, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    // 15fps면 표정 추적에 충분 (CPU 절약)
    this.timer = window.setInterval(() => this.tick(), 66);
  }

  private tick() {
    if (this.video.readyState < 2) return;
    const ts = performance.now();
    if (ts <= this.lastTs) return;
    this.lastTs = ts;
    const res = this.landmarker.detectForVideo(this.video, ts);
    const cats = res.faceBlendshapes?.[0]?.categories;
    if (!cats) {
      if (++this.missing > 8) this.face.present = false;
      this.ease({ smile: 0, surprise: 0, frown: 0 });
      return;
    }
    this.missing = 0;
    this.face.present = true;
    const g = (name: string) => cats.find((c) => c.categoryName === name)?.score ?? 0;
    const smile = clamp01(((g('mouthSmileLeft') + g('mouthSmileRight')) / 2 - 0.12) / 0.55);
    const surprise = clamp01((Math.max(g('browInnerUp'), (g('browOuterUpLeft') + g('browOuterUpRight')) / 2) * 0.7 + g('jawOpen') * 0.3 - 0.15) / 0.5);
    const frown = clamp01(((g('browDownLeft') + g('browDownRight')) / 2 * 0.6 + (g('mouthFrownLeft') + g('mouthFrownRight')) / 2 * 0.4 - 0.1) / 0.5);
    this.ease({ smile, surprise, frown });
  }

  private ease(v: { smile: number; surprise: number; frown: number }) {
    const k = 0.35;
    this.face.smile += (v.smile - this.face.smile) * k;
    this.face.surprise += (v.surprise - this.face.surprise) * k;
    this.face.frown += (v.frown - this.face.frown) * k;
  }

  stop() {
    window.clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.face.present = false;
  }

  dispose() {
    this.stop();
    this.landmarker.close();
  }
}
