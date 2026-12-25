// 이벤트 주입기 — 나중에 붙일 '상황 연출(백그라운드) LLM'이 쓸 수 있는 유일한 창구.
//  · 할 수 있는 것: 세상을 바꾸는 것뿐 (비, 기온, 경적 …)
//  · 할 수 없는 것: 캐릭터의 몸·말·카메라·표정·행동. 그것은 전부 캐릭터 쪽(캐릭터 LLM + 반사 행동)이 스스로 정한다.
// 캐릭터는 바뀐 세상을 '느끼고' 반응할 뿐, 주입기가 무엇을 하라고 시킬 수 없다.
import type { StreetWorld } from './street';

export interface EventInjector {
  setRain(on: boolean): void;
  /** 섭씨, -20~45 범위로 제한 */
  setTemperature(celsius: number): void;
  /** 옆 차도에서 차가 경적을 울리며 지나감 */
  honk(): void;
  /** 연출 LLM이 지금 세상 상태를 알 수 있게 (캐릭터 상태는 포함하지 않음) */
  worldState(): { time: string; weather: string; temperature: number; raining: boolean };
}

export function makeInjector(world: StreetWorld): EventInjector {
  return {
    setRain: (on) => world.setRain(on),
    setTemperature: (c) => world.setTemperature(Math.max(-20, Math.min(45, c))),
    honk: () => world.honk(),
    worldState: () => ({ time: world.timeText, weather: world.weatherText, temperature: Math.round(world.temperature), raining: world.weather === 'rain' }),
  };
}
