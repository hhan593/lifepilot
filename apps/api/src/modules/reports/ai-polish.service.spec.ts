import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { WeeklyReportPayload } from '@lifepilot/shared';
import { AiPolishService } from './ai-polish.service';

const payload = {
  weekStart: '2026-11-09',
  weekEnd: '2026-11-15',
  score: 78,
  grade: 'A',
  title: '自律精进者',
  personaSummary: '各维度平稳推进',
  todos: {
    created: 5,
    completed: 4,
    open: 1,
    completionRate: 80,
    dailyCompleted: [1, 0, 1, 1, 0, 1, 0],
    topCompleted: [{ id: 't1', title: '写周报', priority: 'HIGH' }],
  },
  water: {
    goalMl: 2000,
    avgMlPerDay: 1800,
    goalHitDays: 5,
    dailyMl: [2000, 1500, 2100, 1800, 0, 2200, 1900],
    bestDayIndex: 2,
    drinkBreakdown: [],
  },
  habits: [],
  highlights: ['完成 4 项待办'],
  suggestions: ['继续保持补水节奏'],
  markdown: '旧版结构化 Markdown',
} as WeeklyReportPayload;

function makeConfig(overrides: Record<string, unknown> = {}): ConfigService {
  const values: Record<string, unknown> = {
    LLM_ENABLED: true,
    LLM_PROVIDER: 'ollama',
    LLM_BASE_URL: 'http://127.0.0.1:11434',
    LLM_MODEL: 'qwen3:8b',
    LLM_API_KEY: 'ollama',
    LLM_TIMEOUT_MS: 10000,
    ...overrides,
  };
  return { get: jest.fn((key: string) => values[key]) } as unknown as ConfigService;
}

describe('AiPolishService', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('未启用时不发请求且直接拒绝', async () => {
    const service = new AiPolishService(makeConfig({ LLM_ENABLED: false }));
    await expect(service.polish(payload)).rejects.toThrow(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ollama 模式走原生 /api/chat 且关闭 thinking', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ message: { content: '## 本周亮点\n做得不错' } }),
    });
    const service = new AiPolishService(makeConfig());

    const result = await service.polish(payload, 'concise');

    expect(result).toEqual({
      markdown: '## 本周亮点\n做得不错',
      model: 'qwen3:8b',
      provider: 'ollama',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:11434/api/chat');
    const body = JSON.parse(init.body as string) as { think: boolean; stream: boolean; messages: { content: string }[] };
    expect(body.think).toBe(false);
    expect(body.stream).toBe(false);
    expect(body.messages[0].content).toContain('精炼克制');
    expect(body.messages[1].content).toContain('"completionRate": "80%"');
  });

  it('openai-compatible 模式带鉴权并解析 choices', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '## 数据速览\n完成率 80%' } }] }),
    });
    const service = new AiPolishService(
      makeConfig({
        LLM_PROVIDER: 'openai-compatible',
        LLM_BASE_URL: 'https://api.example.com/',
        LLM_API_KEY: 'sk-test',
      }),
    );

    const result = await service.polish(payload);

    expect(result.markdown).toContain('完成率 80%');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
  });

  it('模型服务返回错误时抛 503', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    const service = new AiPolishService(makeConfig());
    await expect(service.polish(payload)).rejects.toThrow(ServiceUnavailableException);
  });

  it('思考模型只返回 reasoning 时按失败处理', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ message: { content: '', reasoning: '思考中…' } }),
    });
    const service = new AiPolishService(makeConfig());
    await expect(service.polish(payload)).rejects.toThrow(ServiceUnavailableException);
  });
});
