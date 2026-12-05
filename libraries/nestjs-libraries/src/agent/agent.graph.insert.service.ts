import { Injectable } from '@nestjs/common';
import { BaseMessage, HumanMessage } from '@langchain/core/messages';
import { END, START, StateGraph } from '@langchain/langgraph';
import { agentCategories } from '@gitroom/nestjs-libraries/agent/agent.categories';
import * as z from 'zod/v4';
import { agentTopics } from '@gitroom/nestjs-libraries/agent/agent.topics';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { AiClientService } from '@gitroom/nestjs-libraries/ai/ai.client.service';

interface WorkflowChannelsState {
  messages: BaseMessage[];
  topic?: string;
  category: string;
  hook?: string;
  content?: string;
}

const category = z.object({
  category: z.string().describe('The category for the post'),
});

const topic = z.object({
  topic: z.string().describe('The topic of the post'),
});

const hook = z.object({
  hook: z.string().describe('The hook of the post'),
});

@Injectable()
export class AgentGraphInsertService {
  constructor(
    private _postsService: PostsService,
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
        topic: null,
        category: null,
        hook: null,
        content: null,
      },
    });

  async findCategory(state: WorkflowChannelsState) {
    const output = await this._aiClientService.structured(
      category,
      `You are an assistant that get a social media post and categorize it into to one from the following categories:
${agentCategories.join(', ')}`,
      `Here is the post:
${state.messages[0].content}`
    );
    return { category: output?.category };
  }

  async findTopic(state: WorkflowChannelsState) {
    const output = await this._aiClientService.structured(
      topic,
      `You are an assistant that get a social media post and categorize it into one of the following topics:
${agentTopics.join(', ')}`,
      `Here is the post:
${state.messages[0].content}`
    );
    return { topic: output?.topic };
  }

  async findHook(state: WorkflowChannelsState) {
    const output = await this._aiClientService.structured(
      hook,
      `You are an assistant that get a social media post and extract the hook, the hook is usually the first or second of both sentence of the post, but can be in a different place, make sure you don't change the wording of the post use the exact text`,
      String(state.messages[0].content)
    );
    return { hook: output?.hook };
  }

  async savePost(state: WorkflowChannelsState) {
    await this._postsService.createPopularPosts({
      category: state.category,
      topic: state.topic!,
      hook: state.hook!,
      content: state.messages[0].content! as string,
    });

    return {};
  }

  newPost(post: string) {
    const state = AgentGraphInsertService.state();
    const workflow = state
      .addNode('find-category', this.findCategory.bind(this))
      .addNode('find-topic', this.findTopic.bind(this))
      .addNode('find-hook', this.findHook.bind(this))
      .addNode('save-post', this.savePost.bind(this))
      .addEdge(START, 'find-category')
      .addEdge('find-category', 'find-topic')
      .addEdge('find-topic', 'find-hook')
      .addEdge('find-hook', 'save-post')
      .addEdge('save-post', END);

    const app = workflow.compile();
    return app.invoke({
      messages: [new HumanMessage(post)],
    });
  }
}
