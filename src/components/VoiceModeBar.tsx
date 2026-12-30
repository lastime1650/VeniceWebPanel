import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2, X } from 'lucide-react';
import { api } from '../api';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판 (src/glass/ 겹침층): 말하기/중지 = 한 유리 버튼(라벨·색이 바뀜), 자동 읽기 = Switch, 닫기 = 아이콘 유리 버튼
import { GlassButton } from './liquid-glass/glass-button';
import { Switch } from './liquid-glass/controls/Switch';

interface VoiceModeBarProps {
  open: boolean;
  autoTts: boolean;
  onToggleAutoTts: () => void;
  onTranscribed: (text: string) => void;
  onClose: () => void;
  lastAssistantText?: string;
  isStreaming: boolean;
  ttsModel?: string;
}

/** Switch 의 라벨 글자색 (어두운 판 위에서 읽히게) */
const SWITCH_TEXT = '[&_label>span]:!text-[11.5px] [&_label>span]:!text-slate-200';

export const VoiceModeBar: React.FC<VoiceModeBarProps> = ({
  open,
  autoTts,
  onToggleAutoTts,
  onTranscribed,
  onClose,
  lastAssistantText,
  isStreaming,
  ttsModel = 'tts-kokoro',
}) => {
  const { showToast } = useContextMenu();
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const lastSpokenRef = useRef<string>('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Goes up when the bar closes: a microphone, a transcription or a reading asked for before that is dropped
  const roundRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);

  // Auto-readout assistant response via Venice Kokoro TTS when streaming finishes
  useEffect(() => {
    if (!open || !autoTts || isStreaming || !lastAssistantText?.trim()) return;
    if (lastSpokenRef.current === lastAssistantText) return;
    lastSpokenRef.current = lastAssistantText;

    const clean = lastAssistantText
      .replace(/```[\s\S]*?```/g, ' 코드 블록. ')
      .replace(/[#*`_>~]/g, '')
      .trim()
      .slice(0, 1200);
    if (!clean) return;

    setSpeaking(true);
    const round = roundRef.current;
    api
      .generateTts({
        model: ttsModel,
        input: clean,
        voice: 'af_sky',
        speed: 1.05,
        response_format: 'mp3',
      })
      .then((res) => {
        if (round !== roundRef.current) return;
        if (res.item?.url) {
          const audio = new Audio(res.item.url);
          audioRef.current = audio;
          audio.onended = () => setSpeaking(false);
          audio.onerror = () => setSpeaking(false);
          audio.play().catch(() => setSpeaking(false));
        } else {
          setSpeaking(false);
        }
      })
      .catch(() => setSpeaking(false));
  }, [open, autoTts, isStreaming, lastAssistantText, ttsModel]);

  useEffect(() => {
    if (!open) return;
    return () => {
      roundRef.current++;
      audioRef.current?.pause();
      audioRef.current = null;
      if (mediaRecRef.current?.state === 'recording') mediaRecRef.current.stop();
      mediaRecRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setRecording(false);
      setTranscribing(false);
      setSpeaking(false);
    };
  }, [open]);

  if (!open) return null;

  const startRecording = async () => {
    audioRef.current?.pause();
    setSpeaking(false);
    const round = roundRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Closed (or pressed again) while the browser was asking for the microphone
      if (round !== roundRef.current || streamRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (round !== roundRef.current) return;
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (blob.size < 400) return;
        setTranscribing(true);
        try {
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
          const res = await api.transcribeAudio(file, {});
          if (round !== roundRef.current) return;
          const text = String(res.text || '').trim();
          if (text) {
            onTranscribed(text);
          } else {
            showToast('음성을 인식하지 못했습니다.', 'info');
          }
        } catch (err: any) {
          if (round !== roundRef.current) return;
          showToast(`음성 인식 실패: ${err.message}`, 'error');
        } finally {
          if (round === roundRef.current) setTranscribing(false);
        }
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (err: any) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (round !== roundRef.current) return;
      showToast(`마이크 권한 오류: ${err.message}`, 'error');
    }
  };

  const stopRecording = () => {
    if (mediaRecRef.current && mediaRecRef.current.state === 'recording') {
      mediaRecRef.current.stop();
    }
    setRecording(false);
  };

  return (
    <div className="mb-2 px-3 py-2 rounded-2xl bg-gradient-to-r from-indigo-500/15 via-violet-500/15 to-sky-500/15 border border-indigo-400/35 flex items-center justify-between gap-2 flex-wrap">
      <div className="flex items-center gap-3 min-w-0">
        {/* 한 버튼: 녹음 중이면 빨간 '중지 · 전송', 아니면 '눌러서 말하기' (라벨이 흐림 속에서 바뀜) */}
        <GlassButton
          size="sm"
          material="tinted"
          disabled={!recording && (transcribing || isStreaming)}
          onClick={recording ? stopRecording : startRecording}
          iconPosition="start"
          icon={
            recording ? (
              <Square className="fill-current animate-pulse" />
            ) : transcribing ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Mic />
            )
          }
          className={recording ? 'bg-rose-600 text-white' : 'bg-indigo-500 text-white'}
        >
          {recording ? '녹음 중지 · 전송' : transcribing ? 'Whisper 변환 중...' : '눌러서 말하기'}
        </GlassButton>
        <span className="text-[11px] text-slate-300 truncate">
          {speaking
            ? 'AI 음성 답변 재생 중...'
            : recording
            ? '말씀하신 뒤 중지를 누르면 자동 전송됩니다'
            : '핸즈프리 음성 대화 (Whisper STT + Kokoro TTS)'}
        </span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span title="AI 응답 자동 음성 읽어주기 토글" className={`inline-flex ${SWITCH_TEXT}`}>
          <Switch
            size="sm"
            label="자동 읽기"
            checked={autoTts}
            onChange={(next) => {
              if (next !== autoTts) onToggleAutoTts();
            }}
          />
        </span>
        <GlassButton
          size="sm"
          aria-label="음성 모드 닫기"
          title="음성 모드 닫기"
          icon={<X />}
          onClick={() => {
            audioRef.current?.pause();
            onClose();
          }}
          className="w-8 !px-0"
        />
      </div>
    </div>
  );
};
