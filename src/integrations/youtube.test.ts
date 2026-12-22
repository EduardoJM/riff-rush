import { describe, expect, it } from 'vitest';
import { parseYouTubeId } from './youtube.ts';

const VIDEO_ID = '5s7_WbiR79E';

describe('parseYouTubeId', () => {
  it.each([
    VIDEO_ID,
    `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://www.youtube.com/watch?list=abc&v=${VIDEO_ID}&t=30`,
    `youtube.com/watch?v=${VIDEO_ID}`,
    `https://m.youtube.com/watch?v=${VIDEO_ID}`,
    `https://music.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtu.be/${VIDEO_ID}?t=10`,
    `https://www.youtube.com/shorts/${VIDEO_ID}`,
    `https://www.youtube.com/embed/${VIDEO_ID}`,
    `https://www.youtube-nocookie.com/embed/${VIDEO_ID}`,
    `  ${VIDEO_ID}  `,
  ])('extrai o ID de %s', (input) => {
    expect(parseYouTubeId(input)).toBe(VIDEO_ID);
  });

  it.each([
    '',
    null,
    undefined,
    'curto',
    'https://example.com/watch?v=5s7_WbiR79E',
    'https://www.youtube.com/watch?v=curto',
    'https://www.youtube.com/channel/abc',
  ])('devolve null para %s', (input) => {
    expect(parseYouTubeId(input)).toBeNull();
  });
});
