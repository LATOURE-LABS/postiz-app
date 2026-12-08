import { Injectable } from '@nestjs/common';
import { BaseMessage, HumanMessage } from '@langchain/core/messages';
import { END, START, StateGraph } from '@langchain/langgraph';
import dayjs from 'dayjs';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import * as z from 'zod/v4';
import { MediaService } from '@gitroom/nestjs-libraries/database/prisma/media/media.service';
import { UploadFactory } from '@gitroom/nestjs-libraries/upload/upload.factory';
import { GeneratorDto } from '@gitroom/nestjs-libraries/dtos/generator/generator.dto';
import { generationError } from '@gitroom/nestjs-libraries/openai/generation.error';
import {
  ADDRESS_RULE,
  OpenaiService,
} from '@gitroom/nestjs-libraries/openai/openai.service';
import { AiClientService } from '@gitroom/nestjs-libraries/ai/ai.client.service';
import { BrandVoice } from '@gitroom/nestjs-libraries/dtos/integrations/customer.voice.dto';

// web searches Claude may run for the research step
const RESEARCH_SEARCHES = 3;

interface WorkflowChannelsState {
  messages: BaseMessage[];
  orgId: string;
  question: string;
  hook?: string;
  fresearch?: string;
  category?: string;
  topic?: string;
  date?: string;
  format: 'one_short' | 'one_long' | 'thread_short' | 'thread_long';
  tone: 'personal' | 'company';
  content?: {
    content: string;
    website?: string;
    prompt?: string;
    image?: string;
  }[];
  isPicture?: boolean;
  popularPosts?: { content: string; hook: string }[];
  // the voice of the customer the posts are for
  voice?: BrandVoice | null;
}

const category = z.object({
  category: z.string().describe('The category for the post'),
});

const topic = z.object({
  topic: z.string().describe('The topic for the post'),
});

const hook = z.object({
  hook: z
    .string()
    .describe(
      'Hook for the new post, don\'t take it from "the request of the user"'
    ),
});

const contentZod = (
  isPicture: boolean,
  format: 'one_short' | 'one_long' | 'thread_short' | 'thread_long'
) => {
  const content = z.object({
    content: z.string().describe('Content for the new post'),
    website: z
      .string()
      .nullable()
      .describe(
        "Website for the new post if exists, If one of the post present a brand, website link must be to the root domain of the brand or don't include it, website url should contain the brand name"
      ),
    ...(isPicture
      ? {
          prompt: z
            .string()
            .describe(
              "Prompt to generate a picture for this post later, make sure it doesn't contain brand names and make it very descriptive in terms of style"
            ),
        }
      : {}),
  });

  return z.object({
    content:
      format === 'one_short' || format === 'one_long'
        ? content
        : z.array(content).describe(`Content for the new post, 2 items or more`),
  });
};

@Injectable()
export class AgentGraphService {
  private storage = UploadFactory.createStorage();
  constructor(
    private _postsService: PostsService,
    private _mediaService: MediaService,
    private _openaiService: OpenaiService,
    private _aiClientService: AiClientService
  ) {}
  static state = () =>
    new StateGraph<WorkflowChannelsState>({
      channels: {
        messages: {
          reducer: (currentState, updateValue) =>
            currentState.concat(updateValue),
          default: () => [],
        },
        fresearch: null,
        format: null,
        tone: null,
        question: null,
        orgId: null,
        hook: null,
        content: null,
        date: null,
        category: null,
        popularPosts: null,
        topic: null,
        isPicture: null,
        voice: null,
      },
    });

  // The research: Claude searches the web about the request and writes what
  // it found together with the request
  async startCall(state: WorkflowChannelsState) {
    const research = await this._aiClientService.text(
      `Today is ${dayjs().format()}, You are an assistant that gets a social media post or requests for a social media post.
You research should be on the most possible recent data.
You concat the text of the request together with an internet research based on the text.`,
      String(state.messages[state.messages.length - 1].content),
      { webSearches: RESEARCH_SEARCHES }
    );

    return { fresearch: research };
  }

  // kept for the step names the generator streams to the browser
  async research() {
    return {};
  }

  async saveResearch() {
    return {};
  }

  async findCategories(state: WorkflowChannelsState) {
    const allCategories = await this._postsService.findAllExistingCategories();
    const output = await this._aiClientService.structured(
      category,
      `You are an assistant that gets a text that will be later summarized into a social media post
and classify it to one of the following categories: ${allCategories
        .map((p) => p.category)
        .join(', ')}`,
      `text: ${state.fresearch}`
    );

    return {
      category: output?.category,
    };
  }

  async findTopic(state: WorkflowChannelsState) {
    const allTopics = await this._postsService.findAllExistingTopicsOfCategory(
      state?.category!
    );
    if (allTopics.length === 0) {
      return { topic: null };
    }

    const output = await this._aiClientService.structured(
      topic,
      `You are an assistant that gets a text that will be later summarized into a social media post
and classify it to one of the following topics: ${allTopics
        .map((p) => p.topic)
        .join(', ')}`,
      `text: ${state.fresearch}`
    );

    return {
      topic: output?.topic,
    };
  }

  async findPopularPosts(state: WorkflowChannelsState) {
    const popularPosts = await this._postsService.findPopularPosts(
      state.category!,
      state.topic
    );
    return { popularPosts };
  }

  // The hook and the content are written apart and shown as one post: both
  // get the voice of the brand and the rule of one form of address
  private writingRules(role: string, state: WorkflowChannelsState) {
    const voice = this._openaiService.brandVoiceRules(state.voice, 'write');
    return [
      role,
      ...voice,
      ...(voice.includes(ADDRESS_RULE) ? [] : [ADDRESS_RULE]),
    ].join('\n');
  }

  async generateHook(state: WorkflowChannelsState) {
    const output = await this._aiClientService.structured(
      hook,
      this.writingRules('You write the hooks of social media posts.', state),
      `
        You are an assistant that gets content for a social media post, and generate only the hook.
        The hook is the 1-2 sentences of the post that will be used to grab the attention of the reader.
        You will be provided existing hooks you should use as inspiration.
        - Avoid weird hook that starts with "Discover the secret...", "The best...", "The most...", "The top..."
        - Make sure it sounds ${state.tone}
        - Use ${state.tone === 'personal' ? '1st' : '3rd'} person mode
        - Make sure it's engaging
        - Don't be cringy
        - ${state.voice?.language ? 'Use simple words' : 'Use simple english'}
        - Make sure you add "\n" between the lines
        - Don't take the hook from "request of the user"

        <!-- BEGIN request of the user -->
        ${state.messages[0].content}
        <!-- END request of the user -->

        <!-- BEGIN existing hooks -->
        ${state.popularPosts!.map((p) => p.hook).join('\n')}
        <!-- END existing hooks -->

        <!-- BEGIN current content -->
        ${state.fresearch}
        <!-- END current content -->

      `
    );

    if (!output) {
      throw generationError(new Error('The AI declined to write this hook'));
    }

    return {
      hook: output.hook,
    };
  }

  async generateContent(state: WorkflowChannelsState) {
    const output = await this._aiClientService.structured(
      contentZod(!!state.isPicture, state.format),
      this.writingRules('You write the content of social media posts.', state),
      `
        You are an assistant that gets existing hook of a social media, content and generate only the content.
        - Don't add any hashtags
        - Make sure it sounds ${state.tone}
        - Use ${state.tone === 'personal' ? '1st' : '3rd'} person mode
        - ${
          state.format === 'one_short' || state.format === 'thread_short'
            ? 'Post should be maximum 200 chars to fit twitter'
            : 'Post should be long'
        }
        - ${
          state.format === 'one_short' || state.format === 'one_long'
            ? 'Post should have only 1 item'
            : 'Post should have minimum 2 items'
        }
        - Use the hook as inspiration
        - Make sure it's engaging
        - Don't be cringy
        - ${state.voice?.language ? 'Use simple words' : 'Use simple english'}
        - The Content should not contain the hook
        - The post starts with the hook below and goes on with this content: address the reader exactly as the hook does (the same form of address), in every sentence and in the call to action
        - Try to put some call to action at the end of the post
        - Make sure you add "\n" between the lines
        - Add "\n" after every "."
        
        Hook:
        ${state.hook}

        User request:
        ${state.messages[0].content}

        current content information:
        ${state.fresearch}
      `,
      { effort: 'medium' }
    );

    if (!output) {
      throw generationError(new Error('The AI declined to write this post'));
    }

    return {
      content: output.content,
    };
  }

  async fixArray(state: WorkflowChannelsState) {
    if (state.format === 'one_short' || state.format === 'one_long') {
      return {
        content: [state.content],
      };
    }

    return {};
  }

  async generatePictures(state: WorkflowChannelsState) {
    if (!state.isPicture) {
      return {};
    }

    try {
      const newContent = await Promise.all(
        (state.content || []).map(async (p) => {
          // stored right away: the state is streamed to the client on every step
          const image = await this.storage.uploadSimple(
            'data:image/png;base64,' +
              (await this._openaiService.generateImage(p.prompt!))
          );
          return {
            ...p,
            image,
          };
        })
      );

      return {
        content: newContent,
      };
    } catch (err) {
      throw generationError(err);
    }
  }

  async uploadPictures(state: WorkflowChannelsState) {
    const all = await Promise.all(
      (state.content || []).map(async (p) => {
        if (p.image) {
          const name = p.image.split('/').pop()!;
          const uploadWithId = await this._mediaService.saveFile(
            state.orgId,
            name,
            p.image
          );

          return {
            ...p,
            image: uploadWithId,
          };
        }

        return p;
      })
    );

    return { content: all };
  }

  async isGeneratePicture(state: WorkflowChannelsState) {
    if (state.isPicture) {
      return 'generate-picture';
    }

    return 'post-time';
  }

  async postDateTime(state: WorkflowChannelsState) {
    return { date: await this._postsService.findFreeDateTime(state.orgId) };
  }

  start(orgId: string, body: GeneratorDto, voice?: BrandVoice | null) {
    const state = AgentGraphService.state();
    const workflow = state
      .addNode('agent', this.startCall.bind(this))
      .addNode('research', this.research.bind(this))
      .addNode('save-research', this.saveResearch.bind(this))
      .addNode('find-category', this.findCategories.bind(this))
      .addNode('find-topic', this.findTopic.bind(this))
      .addNode('find-popular-posts', this.findPopularPosts.bind(this))
      .addNode('generate-hook', this.generateHook.bind(this))
      .addNode('generate-content', this.generateContent.bind(this))
      .addNode('generate-content-fix', this.fixArray.bind(this))
      .addNode('generate-picture', this.generatePictures.bind(this))
      .addNode('upload-pictures', this.uploadPictures.bind(this))
      .addNode('post-time', this.postDateTime.bind(this))
      .addEdge(START, 'agent')
      .addEdge('agent', 'research')
      .addEdge('research', 'save-research')
      .addEdge('save-research', 'find-category')
      .addEdge('find-category', 'find-topic')
      .addEdge('find-topic', 'find-popular-posts')
      .addEdge('find-popular-posts', 'generate-hook')
      .addEdge('generate-hook', 'generate-content')
      .addEdge('generate-content', 'generate-content-fix')
      .addConditionalEdges(
        'generate-content-fix',
        this.isGeneratePicture.bind(this)
      )
      .addEdge('generate-picture', 'upload-pictures')
      .addEdge('upload-pictures', 'post-time')
      .addEdge('post-time', END);

    const app = workflow.compile();

    return app.streamEvents(
      {
        messages: [new HumanMessage(body.research)],
        isPicture: body.isPicture,
        format: body.format,
        tone: body.tone,
        voice: voice || null,
        orgId,
      },
      {
        streamMode: 'values',
        version: 'v2',
      }
    );
  }
}
