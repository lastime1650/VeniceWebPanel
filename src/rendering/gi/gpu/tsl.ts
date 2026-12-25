// three/webgpu · three/tsl 를 느슨한 타입으로 (설치된 타입이 r180 이고 실행은 r187: r187 설치(render-core P1-2) 뒤 정식 타입으로 바꿈)
import * as THREE_WEBGPU from 'three/webgpu';
import * as THREE_TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const W: any = THREE_WEBGPU;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const T: any = THREE_TSL;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
