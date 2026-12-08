import { Injectable, Logger } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import * as z from 'zod/v4';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { getAuth } from '@gitroom/nestjs-libraries/chat/async.storage';
import {
  AiTokenUsage,
  AiUsageService,
} from '@gitroom/nestjs-libraries/database/prisma/ai-usage/ai-usage.service';

export interface AiCallContext {
  organizationId: string;
  feature: string;
  // the usage records of the requests made so far, still being written
  pending?: Promise<unknown>[];
}

const aiContext = new AsyncLocalStorage<AiCallContext>();

// the organization of the request being served, or of the MCP request (the
// MCP server keeps its own context)
const currentContext = (): AiCallContext | undefined => {
  const context = aiContext.getStore();
  if (context) {
    return context;
  }
  const mcpOrganization = getAuth<{ id?: string }>()?.id;
  return mcpOrganization
    ? { organizationId: mcpOrganization, feature: '/mcp' }
    : undefined;
};

type Fetch = typeof fetch;

const urlOf = (input: unknown) =>
  typeof input === 'string'
    ? input
    : input instanceof URL
    ? input.href
    : (input as Request)?.url || '';

// The one place the AI clients come from: every Claude (text) and OpenAI
// (images) request they send is checked against the organization's credits
// first, then counted at its real cost. The organization is the one of the
// request being served (AiContextMiddleware) or of the job (run()).
@Injectable()
export class AiClientService {
  private _anthropic?: Anthropic;
  private _openai?: OpenAI;
  private _aiSdk?: ReturnType<typeof createAnthropic>;
  private _framework?: Anthropic;

  constructor(private _aiUsageService: AiUsageService) {}

  // AI requests made inside `fn` are counted for this organization
  run<T>(organizationId: string, feature: string, fn: () => T): T {
    return aiContext.run({ organizationId, feature, pending: [] }, fn);
  }

  // Resolves once the usage of the AI requests made so far in this request
  // (or job) is recorded, so the credits read next include them
  async usageRecorded() {
    await Promise.all(aiContext.getStore()?.pending || []);
  }

  // the Claude model of the text features, picked in /admin/ai
  async model() {
    return (await this._aiUsageService.settings()).model;
  }

  anthropic() {
    this._anthropic ??= new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      fetch: this.meteredFetch('anthropic'),
    });
    return this._anthropic;
  }

  openai() {
    this._openai ??= new OpenAI({
      apiKey: process.env.OPENAI_API_KEY || 'sk-proj-',
      fetch: this.meteredFetch('openai'),
    });
    return this._openai;
  }

  // the Claude provider of the AI SDK (Mastra agent)
  aiSdk() {
    this._aiSdk ??= createAnthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      fetch: this.meteredFetch('anthropic', 'medium'),
    });
    return this._aiSdk;
  }

  // a client for libraries that keep the conversation themselves (CopilotKit)
  frameworkAnthropic() {
    this._framework ??= new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      fetch: this.meteredFetch('anthropic', 'low'),
    });
    return this._framework;
  }

  isConfigured() {
    return !!process.env.ANTHROPIC_API_KEY;
  }

  // One structured answer from Claude, null when Claude refused (an answer
  // that cannot be parsed throws). Low effort by default: short writing tasks.
  async structured<T extends z.ZodType>(
    schema: T,
    system: string,
    user: string,
    options: {
      effort?: 'low' | 'medium' | 'high';
      timeout?: number;
      maxRetries?: number;
    } = {}
  ): Promise<z.infer<T> | null> {
    const response = await this.anthropic().messages.parse(
      {
        model: await this.model(),
        max_tokens: 16000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: {
          effort: options.effort || 'low',
          format: zodOutputFormat(schema),
        },
      },
      {
        ...(options.timeout ? { timeout: options.timeout } : {}),
        ...(options.maxRetries !== undefined
          ? { maxRetries: options.maxRetries }
          : {}),
      }
    );
    return response.stop_reason === 'refusal'
      ? null
      : (response.parsed_output as z.infer<T> | null);
  }

  // A plain text answer; with `webSearches`, Claude may search the web that
  // many times first (each search is counted in the request's cost)
  async text(
    system: string,
    user: string,
    options: { effort?: 'low' | 'medium' | 'high'; webSearches?: number } = {}
  ) {
    const model = await this.model();
    const messages: any[] = [{ role: 'user', content: user }];
    let response: any;
    // a long search can pause the turn: sending it back as it is resumes it
    for (let attempt = 0; attempt < 4; attempt++) {
      response = await this.anthropic().messages.create({
        model,
        max_tokens: 16000,
        system,
        messages,
        output_config: { effort: options.effort || 'low' },
        ...(options.webSearches
          ? {
              tools: [
                {
                  type: 'web_search_20260209',
                  name: 'web_search',
                  max_uses: options.webSearches,
                },
              ],
            }
          : {}),
      } as any);
      if (response.stop_reason !== 'pause_turn') {
        break;
      }
      messages.push({ role: 'assistant', content: response.content });
    }
    return response.content
      .map((block: any) => (block.type === 'text' ? block.text : ''))
      .join('');
  }

  // Requests from libraries that keep the conversation themselves (Mastra,
  // CopilotKit) rebuild their system prompt (date, working memory) and do not
  // know the current Claude models, so:
  // - the thinking blocks of earlier turns are left out: Claude may only read
  //   them while what came before them is unchanged, and leaving all of them
  //   out is always accepted (preserved thinking);
  // - sampling parameters are removed (the current models refuse them);
  // - an effort is set when the library sends none.
  private forFramework(init: any, effort: 'low' | 'medium') {
    if (typeof init?.body !== 'string') {
      return init;
    }
    try {
      const body = JSON.parse(init.body);
      delete body.temperature;
      delete body.top_p;
      delete body.top_k;
      body.output_config = { effort, ...(body.output_config || {}) };
      // forcing a tool is refused by the current models: let Claude choose
      if (['any', 'tool'].includes(body.tool_choice?.type)) {
        body.tool_choice = {
          type: 'auto',
          ...(body.tool_choice.disable_parallel_tool_use !== undefined
            ? { disable_parallel_tool_use: body.tool_choice.disable_parallel_tool_use }
            : {}),
        };
      }
      body.messages = (body.messages || [])
        .map((message: any) =>
          message.role === 'assistant' && Array.isArray(message.content)
            ? {
                ...message,
                content: message.content.filter(
                  (block: any) =>
                    block?.type !== 'thinking' &&
                    block?.type !== 'redacted_thinking'
                ),
              }
            : message
        )
        // a turn that held only thinking would now be empty, which the API
        // refuses (consecutive turns of one role are accepted)
        .filter(
          (message: any) =>
            !(
              message.role === 'assistant' &&
              Array.isArray(message.content) &&
              !message.content.length
            )
        );
      // the tool list never changes while the system prompt does (it holds
      // the time): cache the tools, within the 4 breakpoints a request allows
      if (
        Array.isArray(body.tools) &&
        body.tools.length &&
        (JSON.stringify(body).match(/"cache_control"/g) || []).length < 4
      ) {
        body.tools[body.tools.length - 1] = {
          ...body.tools[body.tools.length - 1],
          cache_control: { type: 'ephemeral' },
        };
      }
      const headers = new Headers(init.headers);
      headers.delete('content-length');
      return { ...init, headers, body: JSON.stringify(body) };
    } catch (err) {
      return init;
    }
  }

  private meteredFetch(
    provider: 'anthropic' | 'openai',
    frameworkEffort?: 'low' | 'medium'
  ): Fetch {
    return (async (input: any, originalInit?: any) => {
      const context = currentContext();
      const url = urlOf(input);
      const metered =
        provider === 'anthropic'
          ? /\/v1\/messages(\?|$)/.test(url)
          : /\/images\/generations(\?|$)/.test(url);
      const init =
        metered && frameworkEffort
          ? this.forFramework(originalInit, frameworkEffort)
          : originalInit;

      if (!metered) {
        return fetch(input, init);
      }

      if (!context) {
        Logger.warn(
          `AI request without an organization, it is not counted: ${url}`,
          'AiClientService'
        );
        return fetch(input, init);
      }

      if (!(await this._aiUsageService.hasCredits(context.organizationId))) {
        // a 4xx the SDKs do not retry, carrying the reason
        return new Response(
          JSON.stringify({
            type: 'error',
            error: {
              type: 'ai_credits_exhausted',
              message: 'All the AI credits of your plan are used',
            },
          }),
          { status: 402, headers: { 'content-type': 'application/json' } }
        );
      }

      const response = await fetch(input, init);
      if (!response.ok) {
        return response;
      }

      if (provider === 'openai') {
        this.meterImages(context, init, response.clone());
        return response;
      }

      if (
        (response.headers.get('content-type') || '').includes(
          'text/event-stream'
        ) &&
        response.body
      ) {
        const [forCaller, forMeter] = response.body.tee();
        this.meterStream(context, forMeter, this.requestedModel(init));
        return new Response(forCaller, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      }

      this.meterMessage(context, response.clone(), this.requestedModel(init));
      return response;
    }) as Fetch;
  }

  private toUsage(model: string, usage: any): AiTokenUsage {
    return {
      model,
      inputTokens: usage?.input_tokens || 0,
      outputTokens: usage?.output_tokens || 0,
      cacheReadTokens: usage?.cache_read_input_tokens || 0,
      cacheWriteTokens: usage?.cache_creation_input_tokens || 0,
      webSearches: usage?.server_tool_use?.web_search_requests || 0,
    };
  }

  private requestedModel(init: any) {
    try {
      return JSON.parse(init?.body || '{}').model || '';
    } catch (err) {
      return '';
    }
  }

  private meterMessage(
    context: AiCallContext,
    response: Response,
    requestedModel: string
  ) {
    const recorded = response
      .json()
      .then((body: any) =>
        this._aiUsageService.recordTokens(
          context.organizationId,
          context.feature,
          this.toUsage(body?.model || requestedModel, body?.usage)
        )
      )
      .catch((err) =>
        Logger.error(`Could not read AI usage: ${err}`, 'AiClientService')
      );
    context.pending?.push(recorded);
  }

  // message_start carries the input side, each message_delta the cumulative
  // output side: the last non-null values seen are the request's usage. A
  // stream the caller stops is still recorded with what was seen, the input
  // is billed anyway.
  private meterStream(
    context: AiCallContext,
    body: ReadableStream,
    requestedModel: string
  ) {
    const usage: any = {};
    let model = requestedModel;
    const keep = (values: any) => {
      for (const [key, value] of Object.entries(values || {})) {
        if (value !== null && value !== undefined) {
          usage[key] = value;
        }
      }
    };

    const recorded = (async () => {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) {
              continue;
            }
            try {
              const event = JSON.parse(line.slice(5));
              if (event.type === 'message_start') {
                model = event.message?.model || model;
                keep(event.message?.usage);
              } else if (event.type === 'message_delta') {
                keep(event.usage);
              }
            } catch (err) {
              // not every data line is JSON (ping)
            }
          }
        }
      } catch (err) {
        // stopped by the caller: what was seen is recorded below
      }
      if (Object.keys(usage).length) {
        await this._aiUsageService.recordTokens(
          context.organizationId,
          context.feature,
          this.toUsage(model, usage)
        );
      }
    })().catch((err) =>
      Logger.error(`Could not record AI usage: ${err}`, 'AiClientService')
    );
    context.pending?.push(recorded);
  }

  private meterImages(
    context: AiCallContext,
    init: any,
    response: Response
  ) {
    let model = 'image';
    try {
      model = JSON.parse(init?.body || '{}').model || model;
    } catch (err) {
      // multipart bodies (edits) carry no JSON
    }
    const recorded = response
      .json()
      .then((body: any) =>
        this._aiUsageService.recordImages(
          context.organizationId,
          context.feature,
          model,
          body?.data?.length || 1
        )
      )
      .catch((err) =>
        Logger.error(`Could not read AI usage: ${err}`, 'AiClientService')
      );
    context.pending?.push(recorded);
  }
}
