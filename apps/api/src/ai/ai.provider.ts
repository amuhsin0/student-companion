import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';

// The one place the API talks to an AI model. Apps never hold the key or pick the model.

export interface AiTurn {
  role: 'user' | 'model';
  text: string;
}
export interface AiRequest {
  system: string;
  turns: AiTurn[];
  maxOutputTokens?: number;
}
export interface AiResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export abstract class AiProvider {
  /** Whether a key is configured. */
  abstract readonly ready: boolean;
  abstract readonly model: string;
  abstract generate(req: AiRequest): Promise<AiResult>;
  /** The same answer, handed to onDelta piece by piece as the model writes it. Resolves with the whole answer. */
  abstract stream(req: AiRequest, onDelta: (text: string) => void): Promise<AiResult>;
}

export const notSetUp = () => new ServiceUnavailableException({ code: 'ai_not_configured', message: 'The AI Tutor is not set up yet: the server needs a Gemini API key.' });

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Why a single model call failed; busy and timeout are worth one try on the fallback model. */
class CallError extends Error {
  constructor(readonly kind: 'busy' | 'timeout' | 'not_found' | 'blocked' | 'failed', message: string) {
    super(message);
  }
}

/** Google Gemini through the generateContent REST API, with one retry on a fallback model when it is busy. */
@Injectable()
export class GeminiProvider extends AiProvider {
  private readonly log = new Logger('Gemini');
  readonly ready: boolean;
  readonly model: string;
  private readonly fallback: string | null;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    super();
    this.ready = !!config.GEMINI_API_KEY;
    this.model = config.GEMINI_MODEL;
    this.fallback = config.GEMINI_FALLBACK_MODEL && config.GEMINI_FALLBACK_MODEL !== config.GEMINI_MODEL ? config.GEMINI_FALLBACK_MODEL : null;
  }

  async generate(req: AiRequest): Promise<AiResult> {
    if (!this.ready) throw notSetUp();
    try {
      return await this.call(this.model, req, 45_000);
    } catch (e) {
      if (!(e instanceof CallError)) throw e;
      if ((e.kind === 'busy' || e.kind === 'timeout') && this.fallback) {
        this.log.warn(`${this.model} ${e.kind}; trying ${this.fallback}`);
        try {
          return await this.call(this.fallback, req, 30_000);
        } catch (e2) {
          if (!(e2 instanceof CallError)) throw e2;
          throw this.toHttp(e2);
        }
      }
      throw this.toHttp(e);
    }
  }

  async stream(req: AiRequest, onDelta: (text: string) => void): Promise<AiResult> {
    if (!this.ready) throw notSetUp();
    let sent = false;
    const emit = (t: string) => {
      sent = true;
      onDelta(t);
    };
    try {
      return await this.callStream(this.model, req, emit);
    } catch (e) {
      if (!(e instanceof CallError)) throw e;
      // Once words have reached the student, switching models would start the answer again.
      if (!sent && (e.kind === 'busy' || e.kind === 'timeout') && this.fallback) {
        this.log.warn(`${this.model} ${e.kind}; trying ${this.fallback}`);
        try {
          return await this.callStream(this.fallback, req, emit);
        } catch (e2) {
          if (!(e2 instanceof CallError)) throw e2;
          throw this.toHttp(e2);
        }
      }
      throw this.toHttp(e);
    }
  }

  private body(req: AiRequest) {
    return JSON.stringify({
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
      // Gemini 3 models think before answering, and those tokens count towards this limit.
      generationConfig: { temperature: 0.3, maxOutputTokens: req.maxOutputTokens ?? 8192 },
    });
  }

  /** streamGenerateContent as server-sent events. The first words must come within 45 s, the whole answer within 2 minutes. */
  private async callStream(model: string, req: AiRequest, onDelta: (text: string) => void): Promise<AiResult> {
    const abort = new AbortController();
    let firstTimer: NodeJS.Timeout | undefined = setTimeout(() => abort.abort(new CallError('timeout', 'no first token')), 45_000);
    const totalTimer = setTimeout(() => abort.abort(new CallError('timeout', 'too slow')), 120_000);
    const done = () => {
      clearTimeout(firstTimer);
      clearTimeout(totalTimer);
    };
    let r: Response;
    try {
      r = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.config.GEMINI_API_KEY! },
        body: this.body(req),
        signal: abort.signal,
      });
    } catch (e) {
      done();
      const reason = abort.signal.reason;
      if (reason instanceof CallError) throw reason;
      this.log.error(`${model} request failed: ${(e as Error).message}`);
      throw new CallError('failed', (e as Error).message);
    }
    if (!r.ok || !r.body) {
      done();
      const body = (await r.json().catch(() => ({}))) as GeminiResponse | GeminiResponse[];
      const err = Array.isArray(body) ? body[0]?.error : body.error;
      this.log.error(`${model} ${r.status}: ${err?.message ?? 'no message'}`);
      if (r.status === 429 || r.status === 503) throw new CallError('busy', 'busy');
      if (r.status === 404) throw new CallError('not_found', `The AI Tutor is misconfigured: model "${model}" is not available.`);
      throw new CallError('failed', `status ${r.status}`);
    }

    let text = '';
    let last: GeminiResponse = {};
    let finish: string | undefined;
    let blocked: string | undefined;
    const decoder = new TextDecoder();
    let buf = '';
    try {
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        buf += decoder.decode(chunk, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          let ev: GeminiResponse;
          try {
            ev = JSON.parse(line.slice(5));
          } catch {
            continue;
          }
          last = { ...last, ...ev };
          const cand = ev.candidates?.[0];
          if (cand?.finishReason) finish = cand.finishReason;
          if (ev.promptFeedback?.blockReason) blocked = ev.promptFeedback.blockReason;
          const piece = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
          if (piece) {
            if (firstTimer) {
              clearTimeout(firstTimer);
              firstTimer = undefined;
            }
            text += piece;
            onDelta(piece);
          }
        }
      }
    } catch (e) {
      done();
      const reason = abort.signal.reason;
      if (reason instanceof CallError) {
        this.log.error(`${model} stream ${reason.message}`);
        throw reason;
      }
      this.log.error(`${model} stream broke: ${(e as Error).message}`);
      throw new CallError('failed', (e as Error).message);
    }
    done();
    if (!text.trim()) {
      this.log.warn(`${model} returned no text (${blocked ?? finish ?? 'empty'})`);
      throw new CallError('blocked', blocked ?? finish ?? 'empty');
    }
    if (finish === 'MAX_TOKENS') this.log.warn(`${model} answer was cut off at the token limit`);
    const u = last.usageMetadata;
    return {
      text: text.trim(),
      model: last.modelVersion ?? model,
      inputTokens: u?.promptTokenCount ?? 0,
      outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    };
  }

  private toHttp(e: CallError) {
    switch (e.kind) {
      case 'busy': return new ServiceUnavailableException('The AI Tutor is busy. Try again in a minute.');
      case 'timeout': return new ServiceUnavailableException('The AI Tutor took too long to answer. Try again in a moment.');
      case 'not_found': return new ServiceUnavailableException(e.message);
      case 'blocked': return new ServiceUnavailableException('The AI Tutor could not answer that question. Try rewording it.');
      default: return new ServiceUnavailableException('The AI Tutor could not answer just now. Try again in a moment.');
    }
  }

  private async call(model: string, req: AiRequest, timeoutMs: number): Promise<AiResult> {
    let r: Response;
    try {
      r = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.config.GEMINI_API_KEY! },
        body: this.body(req),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const timeout = (e as Error).name === 'TimeoutError';
      this.log.error(`${model} request failed: ${(e as Error).message}`);
      throw new CallError(timeout ? 'timeout' : 'failed', (e as Error).message);
    }
    const body = (await r.json().catch(() => ({}))) as GeminiResponse;
    if (!r.ok) {
      // The provider's message can name the model or the key's project; log it, do not show it.
      this.log.error(`${model} ${r.status}: ${body.error?.message ?? 'no message'}`);
      if (r.status === 429 || r.status === 503) throw new CallError('busy', 'busy');
      if (r.status === 404) throw new CallError('not_found', `The AI Tutor is misconfigured: model "${model}" is not available.`);
      throw new CallError('failed', `status ${r.status}`);
    }
    const cand = body.candidates?.[0];
    const text = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim();
    if (!text) {
      const why = body.promptFeedback?.blockReason ?? cand?.finishReason ?? 'empty';
      this.log.warn(`${model} returned no text (${why})`);
      throw new CallError('blocked', why);
    }
    if (cand?.finishReason === 'MAX_TOKENS') this.log.warn(`${model} answer was cut off at the token limit`);
    const u = body.usageMetadata;
    return {
      text,
      model: body.modelVersion ?? model,
      inputTokens: u?.promptTokenCount ?? 0,
      // Thinking is billed as output.
      outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    };
  }
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  modelVersion?: string;
  error?: { message?: string };
}
