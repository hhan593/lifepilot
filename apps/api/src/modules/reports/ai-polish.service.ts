import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { WeeklyReportPayload } from '@lifepilot/shared';

export type PolishTone = 'encouraging' | 'concise' | 'reflective';

export interface PolishResult {
  markdown: string;
  model: string;
  provider: string;
}

const TONE_GUIDE: Record<PolishTone, string> = {
  encouraging: '温暖鼓励：先肯定亮点与进步，再给出可落地的小建议，用具体数字说话，避免空泛鸡汤。',
  concise: '精炼克制：用短句和要点，少用形容词，每段不超过三句，信息密度优先。',
  reflective: '复盘反思：客观分析节奏与达成情况，指出可改进的环节，语气平和克制。',
};

/**
 * 周报 AI 润色：默认关闭（LLM_ENABLED=true 才可用）。
 * ollama 走原生 /api/chat 并显式 think:false —— qwen3 这类思考模型若走 OpenAI 兼容端点，
 * 会把 token 全耗在 reasoning 上导致 content 为空；openai-compatible 则走 /v1/chat/completions。
 */
@Injectable()
export class AiPolishService {
  private readonly logger = new Logger(AiPolishService.name);

  constructor(private readonly config: ConfigService) {}

  isEnabled(): boolean {
    return this.config.get<boolean>('LLM_ENABLED') === true;
  }

  async polish(
    payload: WeeklyReportPayload,
    tone: PolishTone = 'encouraging',
  ): Promise<PolishResult> {
    if (!this.isEnabled()) {
      throw new ServiceUnavailableException('AI 润色未启用：服务端设置 LLM_ENABLED=true 后可用');
    }

    const provider =
      this.config.get<'ollama' | 'openai-compatible'>('LLM_PROVIDER') ?? 'ollama';
    const baseUrl = (this.config.get<string>('LLM_BASE_URL') ?? 'http://127.0.0.1:11434').replace(
      /\/+$/,
      '',
    );
    const model = this.config.get<string>('LLM_MODEL') ?? 'qwen3:8b';
    const apiKey = this.config.get<string>('LLM_API_KEY') ?? 'ollama';
    const timeoutMs = this.config.get<number>('LLM_TIMEOUT_MS') ?? 120000;
    const style = TONE_GUIDE[tone] ?? TONE_GUIDE.encouraging;

    const system = [
      '你是 LifePilot 的个人周报润色助手。',
      '输入是一份由待办、饮水、习惯数据自动聚合出的结构化周报，请把它改写成自然、有温度的中文叙述。',
      '硬性要求：',
      '- 只输出 Markdown 正文，不要解释写法，不要加「以下是」之类的开场白',
      '- 严禁编造输入中不存在的事实或数字；所有数字必须来自输入',
      '- 固定用三个小标题：## 本周亮点 / ## 数据速览 / ## 下周建议，每段 2-4 句',
      `- 语气：${style}`,
    ].join('\n');

    // 只送聚合后的摘要，避免把原始 markdown 与内部 id 一起塞给模型
    const digest = {
      period: `${payload.weekStart} ~ ${payload.weekEnd}`,
      score: `${payload.score} 分（${payload.grade} 级 · ${payload.title}）`,
      overall: payload.personaSummary,
      todos: {
        completed: payload.todos.completed,
        open: payload.todos.open,
        completionRate: `${payload.todos.completionRate}%`,
        topCompleted: payload.todos.topCompleted.map((t) => `${t.title}（${t.priority}）`),
      },
      water: {
        avgMlPerDay: payload.water.avgMlPerDay,
        goalMl: payload.water.goalMl,
        goalHitDays: payload.water.goalHitDays,
      },
      habits: payload.habits.map(
        (h) => `${h.name} ${h.done}/${h.targetPerWeek}${h.achieved ? ' 达标' : ''}`,
      ),
      highlights: payload.highlights,
      suggestions: payload.suggestions,
    };

    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: `周报数据（JSON）：\n${JSON.stringify(digest, null, 2)}` },
    ];

    const isOllama = provider === 'ollama';
    const url = isOllama ? `${baseUrl}/api/chat` : `${baseUrl}/v1/chat/completions`;
    const body = isOllama
      ? {
          model,
          messages,
          stream: false,
          think: false,
          options: { temperature: 0.7, num_predict: 1200 },
        }
      : { model, messages, temperature: 0.7, max_tokens: 1200 };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(isOllama ? {} : { Authorization: `Bearer ${apiKey}` }),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = (await res.json()) as {
        message?: { content?: string };
        choices?: { message?: { content?: string } }[];
      };
      const content = isOllama ? data.message?.content : data.choices?.[0]?.message?.content;
      if (!content?.trim()) {
        throw new Error('模型未返回正文（可能是思考模式耗尽了 token）');
      }
      return { markdown: content.trim(), model, provider };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      this.logger.warn(`AI 润色失败（${provider}/${model}）：${detail}`);
      throw new ServiceUnavailableException('AI 润色暂不可用：请确认模型服务已启动且网络可达');
    } finally {
      clearTimeout(timer);
    }
  }
}
