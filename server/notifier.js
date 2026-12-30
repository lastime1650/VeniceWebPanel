import { loadSettings } from './config.js';
import { captureDesktopScreen } from './desktop.js';

export async function sendTelegramMessage(text, { botToken, chatId, photoBuffer, caption } = {}) {
  const settings = loadSettings();
  const token = String(botToken || settings.telegramBotToken || '').trim();
  const targetChat = String(chatId || settings.telegramChatId || '').trim();
  if (!token || !targetChat) {
    throw new Error('Telegram Bot Token과 Chat ID를 먼저 설정해 주세요.');
  }

  if (photoBuffer && Buffer.isBuffer(photoBuffer)) {
    const form = new FormData();
    form.append('chat_id', targetChat);
    form.append('caption', String(caption || text || '').slice(0, 1000));
    form.append('photo', new Blob([photoBuffer], { type: 'image/jpeg' }), 'screen.jpg');
    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.description || `Telegram sendPhoto failed (${res.status})`);
    }
    return data;
  }

  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: targetChat,
      text: String(text || '').slice(0, 3900),
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram sendMessage failed (${res.status})`);
  }
  return data;
}

export async function sendDiscordWebhook(title, body, { webhookUrl, color = 0x6366f1 } = {}) {
  const settings = loadSettings();
  const url = String(webhookUrl || settings.discordWebhookUrl || '').trim();
  if (!url) {
    throw new Error('Discord Webhook URL을 먼저 설정해 주세요.');
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'Venice Studio AI',
      embeds: [
        {
          title: String(title || 'Venice Studio 알림').slice(0, 240),
          description: String(body || '').slice(0, 3800),
          color,
          timestamp: new Date().toISOString(),
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Discord webhook failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  return { ok: true };
}

export async function dispatchExternalNotification({ title, body, source = 'agent' }) {
  const settings = loadSettings();
  const tasks = [];

  if (settings.telegramNotifyOnComplete && settings.telegramBotToken && settings.telegramChatId) {
    const msg = `[Venice Studio · ${source}]\n${title}\n\n${String(body || '').slice(0, 3200)}`;
    tasks.push(sendTelegramMessage(msg).catch((e) => console.warn('[notifier/telegram]', e.message)));
  }

  if (settings.discordNotifyOnComplete && settings.discordWebhookUrl) {
    tasks.push(
      sendDiscordWebhook(`[${source}] ${title}`, body).catch((e) => console.warn('[notifier/discord]', e.message))
    );
  }

  if (tasks.length > 0) await Promise.allSettled(tasks);
}

export async function testExternalNotification(channel) {
  const stamp = new Date().toLocaleString('ko-KR');
  if (channel === 'telegram') {
    await sendTelegramMessage(`✅ Venice Studio Telegram 푸시 연결 테스트 성공!\n시각: ${stamp}`);
    return { ok: true, channel: 'telegram' };
  }
  if (channel === 'discord') {
    await sendDiscordWebhook('Venice Studio 연결 테스트', `✅ Discord Webhook 푸시 알림이 정상 연결되었습니다.\n시각: ${stamp}`, {
      color: 0x10b981,
    });
    return { ok: true, channel: 'discord' };
  }
  throw new Error('Unsupported channel: use telegram or discord');
}

// Reply / notification label of a run result (done event `outcome`, shared contract C1).
const OUTCOME_LABELS = {
  completed: '✅ 완료',
  unverified: '⚠️ 검증 보류',
  failed: '❌ 실패',
  paused: '⏸ 일시정지',
  truncated: '✂️ 잘림',
  pending: '⏸ 미완료',
  stopped: '⏹ 중지됨',
};
/** Outcome of an executor result: its `outcome`, else 'failed' when it carries an error, else 'completed'. */
export function resultOutcome(result) {
  if (result?.outcome && OUTCOME_LABELS[result.outcome]) return result.outcome;
  return result?.error ? 'failed' : 'completed';
}
export function outcomeLabel(outcome) {
  return OUTCOME_LABELS[outcome] || OUTCOME_LABELS.completed;
}

// =========================================================================
// OPTIONAL TELEGRAM BOT REMOTE COMMAND BRIDGE (Authorized Chat ID ONLY)
// =========================================================================
class TelegramRemoteBridge {
  constructor() {
    this.timer = null;
    this.polling = false;
    this.offset = 0;
    this.executor = null;
    // One remote run at a time. It runs outside the poll loop so /status and /ping keep answering.
    this.active = null; // { prompt, startedAt, promise }
  }

  setExecutor(fn) {
    this.executor = fn;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this._pollOnce(), 6_000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async _pollOnce() {
    if (this.polling || !this.executor) return;
    const settings = loadSettings();
    if (!settings.telegramPollingEnabled || !settings.telegramBotToken || !settings.telegramChatId) {
      return;
    }
    this.polling = true;
    try {
      const url = `https://api.telegram.org/bot${settings.telegramBotToken}/getUpdates?timeout=1&offset=${this.offset}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data?.ok || !Array.isArray(data.result)) return;

      for (const upd of data.result) {
        this.offset = Math.max(this.offset, (upd.update_id || 0) + 1);
        const msg = upd.message;
        if (!msg?.text) continue;
        // Strict authorization: ONLY process commands from the configured owner Chat ID
        if (String(msg.chat?.id) !== String(settings.telegramChatId).trim()) continue;
        // One reply that cannot be sent must not drop the messages after it
        await this._handleCommand(String(msg.text).trim(), settings).catch((e) => console.warn('[notifier/telegram]', e.message));
      }
    } catch {
      // Ignore transient network errors during polling
    } finally {
      this.polling = false;
    }
  }

  async _handleCommand(text, settings) {
    if (!text) return;
    if (text === '/ping' || text === '/status') {
      const running = this.active
        ? `\n실행 중: "${this.active.prompt.slice(0, 80)}" (${Math.max(0, Math.round((Date.now() - this.active.startedAt) / 1000))}초 경과)`
        : '\n실행 중인 작업 없음';
      await sendTelegramMessage(
        `🟢 Venice Studio 온라인\n기본 워크스페이스: ${settings.workspacePath}\n기본 에이전트 모델: ${settings.defaultAgentModel}${running}`
      );
      return;
    }
    if (text === '/screen') {
      try {
        const shot = await captureDesktopScreen({ format: 'jpeg', maxWidth: 1280 });
        await sendTelegramMessage('', {
          photoBuffer: shot.buffer,
          caption: `🖥 PC 화면 (${shot.width}x${shot.height}) · ${new Date().toLocaleTimeString('ko-KR')}`,
        });
      } catch (err) {
        await sendTelegramMessage(`❌ 화면 캡처 실패: ${err.message}`);
      }
      return;
    }

    // Forward prompt to the Agent executor. Never await the run here: the poll loop must keep reading
    // updates (so /status answers while a run is going). Only one run at a time.
    if (this.active) {
      await sendTelegramMessage(
        `⏳ 이미 실행 중인 작업이 있습니다: "${this.active.prompt.slice(0, 80)}"\n끝난 뒤 다시 보내 주세요. (/status로 확인)`
      );
      return;
    }
    // The update is already marked as read: start the task even when this reply does not get through
    await sendTelegramMessage(`⏳ 작업 수신: "${text.slice(0, 120)}"\n처리 중...`).catch((e) => console.warn('[notifier/telegram]', e.message));
    const active = { prompt: text, startedAt: Date.now(), promise: null };
    this.active = active;
    active.promise = this._runRemote(text).finally(() => {
      if (this.active === active) this.active = null;
    });
  }

  /** The result of a run took long to make: try a few times before giving it up. */
  async _deliver(message) {
    for (let attempt = 0; ; attempt++) {
      try { return await sendTelegramMessage(message); } catch (e) {
        console.warn('[notifier/telegram]', e.message);
        if (attempt >= 3) return;
        await new Promise((resolve) => { setTimeout(resolve, 5000 * 2 ** attempt); });
      }
    }
  }

  async _runRemote(text) {
    try {
      const result = await this.executor(text);
      const outcome = resultOutcome(result);
      const body = result?.text?.trim();
      const reply = body || (result?.error ? `오류: ${result.error}` : '(빈 응답)');
      const detail = result?.error && body ? `\n\n오류: ${String(result.error).slice(0, 400)}` : '';
      await this._deliver(`${outcomeLabel(outcome)}:\n\n${reply.slice(0, 3400)}${detail}`);
    } catch (err) {
      await this._deliver(`❌ 실행 오류: ${err.message}`);
    }
  }
}

export const telegramBridge = new TelegramRemoteBridge();
