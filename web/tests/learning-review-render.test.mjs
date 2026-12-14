import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

// 학습 확인 화면(2026-12-13): 시작 가능 판정, 질문 폼, 채점 결과를 서버 렌더링해 확인한다.
const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const outfile = join(mkdtempSync(join(cache, 'pm-learning-review-')), 'learning-review.mjs');
await build({
  entryPoints: ['components/learning-review.tsx'],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  jsx: 'automatic',
  packages: 'external',
  alias: { '@': process.cwd() },
});
const { startOption, openReview, ReviewQuestions, ReviewResult } = await import(pathToFileURL(outfile).href);
const noop = () => {};

const base = (over = {}) => ({
  link: { repoUrl: 'https://github.com/team/app', githubLogin: 'kim', source: 'project' },
  githubLogin: 'kim',
  today: { due: true, done: false, status: 'none', reviewId: null },
  final: { available: false, done: false, status: 'none', reviewId: null },
  history: [],
  quota: { limit: 3, used: 0 },
  aiAvailable: true,
  ...over,
});
const questions = [
  { id: 'q1', text: 'race.ts에서 마감 초과 업무를 어떻게 골랐나요?' },
  { id: 'q2', text: '왜 서버 시각을 기준으로 했나요?' },
  { id: 'q3', text: '버전 충돌은 어떻게 막나요?' },
];
const record = (over = {}) => ({
  reviewId: 'lr_1',
  kind: 'daily',
  day: '2026-12-13',
  status: 'asked',
  repo: 'team/app',
  commitCount: 4,
  questions,
  answers: null,
  feedback: null,
  gaps: null,
  createdAt: '2026-12-13T01:00:00Z',
  answeredAt: null,
  ...over,
});

void test('시작: 진행 중이고 GitHub·저장소·AI·한도가 있으면 오늘의 확인을 연다', () => {
  assert.deepEqual(startOption(base()), { action: 'start', label: '오늘의 학습 확인 시작', reason: '' });
});

void test('시작: 막힌 이유를 순서대로 알려준다', () => {
  assert.match(startOption(base({ aiAvailable: false })).reason, /준비 중/);
  assert.match(startOption(base({ githubLogin: null })).reason, /GitHub를 먼저 연결/);
  assert.match(startOption(base({ link: null })).reason, /저장소를 먼저 등록/);
  assert.match(startOption(base({ quota: { limit: 3, used: 3 } })).reason, /3회를 모두/);
  assert.match(startOption(base({ today: { due: true, done: true, status: 'answered', reviewId: 'x' } })).reason, /오늘 확인을 마쳤어요/);
  assert.match(startOption(base({ today: { due: false, done: false, status: 'none', reviewId: null } })).reason, /시작한 뒤에/);
  for (const s of [base({ aiAvailable: false }), base({ githubLogin: null }), base({ link: null })])
    assert.equal(startOption(s).action, null);
});

void test('시작: 끝난 프로젝트는 최종 확인이 우선이다', () => {
  const s = base({
    today: { due: false, done: false, status: 'none', reviewId: null },
    final: { available: true, done: false, status: 'none', reviewId: null },
  });
  assert.equal(startOption(s).action, 'final');
  assert.equal(startOption(s).label, '최종 학습 확인 시작');
});

void test('답할 확인: 질문만 받은 오늘 기록을 찾고, 답한 기록은 고르지 않는다', () => {
  const asked = record();
  assert.equal(openReview(base({ today: { due: true, done: false, status: 'asked', reviewId: 'lr_1' }, history: [asked] })), asked);
  const answered = record({ status: 'answered' });
  assert.equal(openReview(base({ today: { due: true, done: true, status: 'answered', reviewId: 'lr_1' }, history: [answered] })), null);
});

void test('질문 폼: 질문마다 답 칸과 제출 버튼, 커밋 수 안내', () => {
  const html = renderToString(
    createElement(ReviewQuestions, { record: record(), answers: { q1: '정렬' }, busy: false, error: '', onAnswer: noop, onSubmit: noop }),
  );
  assert.equal((html.match(/<textarea/g) ?? []).length, 3);
  assert.match(html, /내 커밋 4개/);
  assert.match(html, /Q1/);
  assert.match(html, /답 제출하고 채점받기/);
  assert.doesNotMatch(html, /<button[^>]*disabled/);
});

void test('질문 폼: 채점 중이면 버튼이 꺼지고 오류를 알린다', () => {
  const html = renderToString(
    createElement(ReviewQuestions, {
      record: record({ status: 'grading' }),
      answers: {},
      busy: false,
      error: '적어도 한 질문에는 답해주세요.',
      onAnswer: noop,
      onSubmit: noop,
    }),
  );
  assert.match(html, /<button[^>]*disabled[^>]*>AI가 채점하는 중/);
  assert.match(html, /role="alert"[^>]*>적어도 한 질문에는 답해주세요/);
});

void test('결과: 판정 개수, 질문별 판정·코멘트, 빈 답 표시, 보완 주제', () => {
  const html = renderToString(
    createElement(ReviewResult, {
      record: record({
        status: 'answered',
        answers: [
          { id: 'q1', text: '남은 공수로 정렬' },
          { id: 'q2', text: '' },
          { id: 'q3', text: 'revision 비교' },
        ],
        feedback: [
          { id: 'q1', verdict: 'ok', comment: '핵심을 설명했어요.' },
          { id: 'q2', verdict: 'missing', comment: '답이 없어요.' },
          { id: 'q3', verdict: 'partial', comment: '409 응답도 설명해보세요.' },
        ],
        gaps: ['서버 시각과 시간대'],
      }),
    }),
  );
  assert.match(html, /충분 1/);
  assert.match(html, /부분 1/);
  assert.match(html, /누락 1/);
  assert.match(html, /\(답하지 않음\)/);
  assert.match(html, /409 응답도 설명해보세요/);
  assert.match(html, /더 공부해 볼 주제/);
  assert.match(html, /서버 시각과 시간대/);
});
