import { Injectable } from '@nestjs/common';
import { shuffle } from 'lodash';
import * as z from 'zod/v4';
import { AiClientService } from '@gitroom/nestjs-libraries/ai/ai.client.service';
import { BrandVoice } from '@gitroom/nestjs-libraries/dtos/integrations/customer.voice.dto';

// Text features run on Claude (the model picked in /admin/ai), images on
// OpenAI. The class keeps its name: it is injected in many places.

const PicturePrompt = z.object({
  prompt: z.string(),
});

const VoicePrompt = z.object({
  voice: z.string(),
});

const ClipsPrompt = z.object({
  clips: z.array(
    z.object({
      from: z.number().describe('Number of the first line of the clip'),
      to: z.number().describe('Number of the last line of the clip'),
      title: z.string().describe('Short title of the clip'),
      content: z
        .string()
        .describe('Social media post to publish the clip with, no hashtags'),
    })
  ),
});

const ReworkedText = z.object({
  text: z.string(),
});

const PostVariations = z.object({
  variations: z
    .array(z.array(z.object({ post: z.string() })))
    .describe('Each variation is a list of posts: one post, or a thread'),
});

// One form of address in the whole text. Languages with an informal and a
// formal "you" (or a singular and a plural one) must not switch between them
// from one sentence to the next, the imperatives included.
export const ADDRESS_RULE =
  '- Address the reader with one single form in the whole text, from the first line (the hook) to the call to action, imperatives included. When the description or the posts of the brand address the reader in a given form (informal or formal, singular or plural, in languages that have several), use exactly that form everywhere; otherwise choose one form and keep it. Never mix two forms of address.';

@Injectable()
export class OpenaiService {
  constructor(private _aiClientService: AiClientService) {}

  // The model answers with line numbers and not times, so a clip can only
  // start and end where the transcript really has a boundary
  async pickClips(
    title: string,
    language: string,
    segments: { start: number; end: number; text: string }[],
    maxClips: number
  ) {
    const parsed = await this._aiClientService.structured(
      ClipsPrompt,
      `You are an assistant that takes the transcript of a video and picks the parts that will work best as short vertical clips for social media.
Every line of the transcript is "number [start seconds - end seconds] text".
Pick up to ${maxClips} clips, best first. A clip is a range of consecutive lines that starts with a hook, makes one complete point and is understandable without the rest of the video.
The length of a clip is the end of its last line minus the start of its first line: it must be between 20 and 90 seconds, never longer, so check the numbers before answering.
Clips must not overlap. Write the title and the post in this language, whatever the language of these instructions: ${language}.`,
      `title: ${title}\n\n${segments
        .map(
          (p, index) =>
            `${index} [${p.start.toFixed(1)} - ${p.end.toFixed(1)}] ${p.text}`
        )
        .join('\n')}`,
      // shorter than the activity: an attempt that was given up on must not
      // still be running, and storing clips, when its retry gets there
      { effort: 'medium', timeout: 8 * 60 * 1000, maxRetries: 0 }
    );

    return parsed?.clips || [];
  }

  async generateImage(prompt: string, isVertical = false) {
    // gpt-image models always return base64 (b64_json) and do not accept the
    // `response_format` parameter, unlike the deprecated dall-e-3.
    const generate = (
      await this._aiClientService.openai().images.generate({
        prompt,
        model: 'chatgpt-image-latest',
        size: isVertical ? '1024x1536' : '1024x1024',
      })
    ).data?.[0];

    if (!generate?.b64_json) {
      throw new Error('Image generation returned no image data');
    }

    return generate.b64_json;
  }

  async generatePromptForPicture(prompt: string) {
    return (
      (
        await this._aiClientService.structured(
          PicturePrompt,
          `You are an assistant that take a description and style and generate a prompt that will be used later to generate images, make it a very long and descriptive explanation, and write a lot of things for the renderer like, if it's realistic describe the camera`,
          `prompt: ${prompt}`
        )
      )?.prompt || ''
    );
  }

  async generateVoiceFromText(prompt: string) {
    return (
      (
        await this._aiClientService.structured(
          VoicePrompt,
          `You are an assistant that takes a social media post and convert it to a normal human voice, to be later added to a character, when a person talk they don't use "-", and sometimes they add pause with "..." to make it sounds more natural, make sure you use a lot of pauses and make it sound like a real person`,
          `prompt: ${prompt}`
        )
      )?.voice || ''
    );
  }

  // 5 single posts and 5 threads, in one request
  async generatePosts(content: string) {
    const parsed = await this._aiClientService.structured(
      PostVariations,
      `You write social media posts from the content the user gives, without emojis.
Return 10 different variations: 5 variations made of one post that fits Twitter, and 5 variations that are threads of several posts.
Write in the language of the content.`,
      content
    );

    return shuffle(
      (parsed?.variations || []).filter((variation) => variation.length)
    );
  }

  async extractWebsiteText(content: string) {
    const response = await this._aiClientService.anthropic().messages.create({
      model: await this._aiClientService.model(),
      max_tokens: 16000,
      system:
        'You take a full website text, and extract only the article content',
      messages: [{ role: 'user', content }],
      output_config: { effort: 'low' },
    });

    const articleContent = response.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('');

    return this.generatePosts(articleContent);
  }

  async separatePosts(content: string, len: number) {
    const SeparatePostsPrompt = z.object({
      posts: z.array(z.string()),
    });

    const SeparatePostPrompt = z.object({
      post: z.string(),
    });

    const posts =
      (
        await this._aiClientService.structured(
          SeparatePostsPrompt,
          `You are an assistant that take a social media post and break it to a thread, each post must be minimum ${
            len - 10
          } and maximum ${len} characters, keeping the exact wording and break lines, however make sure you split posts based on context`,
          content
        )
      )?.posts || [];

    return {
      posts: await Promise.all(
        posts.map(async (post: string) => {
          if (post.length <= len) {
            return post;
          }

          let retries = 4;
          while (retries) {
            try {
              const shrunk = (
                await this._aiClientService.structured(
                  SeparatePostPrompt,
                  `You are an assistant that take a social media post and shrink it to be maximum ${len} characters, keeping the exact wording and break lines`,
                  post
                )
              )?.post;
              if (shrunk && shrunk.length <= len) {
                return shrunk;
              }
            } catch (e) {
              // tried again below
            }
            retries--;
          }

          return post;
        })
      ),
    };
  }

  // One change asked on the text of a post (the editor's writing assistant);
  // null when Claude declined
  async reworkText(
    body: {
      action: string;
      text?: string;
      provider?: string;
      instruction?: string;
      language?: string;
    },
    voice?: BrandVoice | null
  ) {
    const tasks: Record<string, string> = {
      write:
        'Write a social media post from the instruction, in the language of the instruction.',
      rewrite:
        'Rewrite the post with other words: same meaning, same language, about the same length.',
      shorten:
        'Make the post shorter: keep its main message and its language, drop the rest.',
      lengthen:
        'Make the post longer and more detailed, in the same language. Never invent facts (prices, dates, places, names, numbers).',
      hashtags:
        'Keep the post exactly as it is and add 3 to 6 relevant hashtags at its end, in the language of the post.',
      translate: `Translate the post into this language: ${
        body.language || 'en'
      }. Keep its tone, line breaks, mentions, links and hashtags.`,
      fix: 'Fix the spelling, grammar and punctuation of the post only, change nothing else, keep its language.',
    };

    const parsed = await this._aiClientService.structured(
      ReworkedText,
      [
        'You are a writing assistant for social media posts.',
        tasks[body.action] || tasks.rewrite,
        body.provider
          ? `The post will be published on ${body.provider}: fit its usual tone and length.`
          : '',
        'The post may be HTML from a rich text editor: answer in the same format, using only the tags it already uses (paragraphs stay paragraphs). Plain text stays plain text.',
        'Answer with the post only, no comment or quotes around it.',
        ...this.brandVoiceRules(voice, body.action),
      ]
        .filter(Boolean)
        .join('\n'),
      [
        body.text ? `Post:\n${body.text}` : '',
        body.instruction ? `Instruction from the user:\n${body.instruction}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    );

    return parsed?.text ?? null;
  }

  // How the brand writes, given by the organization. The examples show the
  // style only and are never copied. Also followed by the post generator.
  brandVoiceRules(
    voice: BrandVoice | null | undefined,
    action: string
  ): string[] {
    if (!voice) {
      return [];
    }

    const list = (values: string[]) =>
      (values || []).map((value) => `"${value}"`).join(', ');
    const emojis = {
      none: 'Use no emoji.',
      few: 'Use a few emojis, at most one or two.',
      many: 'Use emojis generously.',
    };

    return [
      'Follow the voice of the brand the post is for, as far as the task lets you change the text:',
      voice.description
        ? `- About the brand and its voice: ${voice.description}`
        : '',
      voice.tone?.length ? `- Tone: ${voice.tone.join(', ')}.` : '',
      voice.use?.length
        ? `- Words or phrases to use when they fit: ${list(voice.use)}.`
        : '',
      voice.avoid?.length
        ? `- Words or phrases never to use: ${list(voice.avoid)}.`
        : '',
      // a translation keeps its target language
      voice.language && action !== 'translate'
        ? `- Write in ${voice.language === 'fr' ? 'French' : 'English'}.`
        : '',
      voice.emojis ? `- ${emojis[voice.emojis]}` : '',
      ADDRESS_RULE,
      ...(voice.examples?.length
        ? [
            '- Posts of the brand, to show its style only. Never copy them, nor any of their sentences, facts, prices, dates or offers:',
            ...voice.examples.map(
              (example, index) => `Example ${index + 1}:\n${example}`
            ),
          ]
        : []),
    ];
  }

  async generateSlidesFromText(text: string) {
    for (let i = 0; i < 3; i++) {
      try {
        const parsed = await this._aiClientService.structured(
          z.object({
            slides: z
              .array(
                z.object({
                  imagePrompt: z.string(),
                  voiceText: z.string(),
                })
              )
              .describe('an array of 3 to 5 slides'),
          }),
          `You are an assistant that takes a text and break it into slides, each slide should have an image prompt and voice text to be later used to generate a video and voice, image prompt should capture the essence of the slide and also have a back dark gradient on top, image prompt should not contain text in the picture, generate between 3-5 slides maximum`,
          text
        );

        return (parsed?.slides || []).slice(0, 5);
      } catch (err) {
        console.log(err);
      }
    }

    return [];
  }
}
