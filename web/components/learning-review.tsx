'use client';
// 학습 확인 화면(2026-12-13). 서버 API(/api/review, 2026-10-15)를 부르는 화면만 있다.
// 커밋 수집·AI 질문 생성·채점·하루 한도·권한 검사는 모두 서버가 한다. 화면은 상태를 보여주고 요청만 보낸다.
// 기록은 본인만 본다. 건너뛰어도 감점하지 않는다.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/supabase-browser';

export type Verdict = 'ok' | 'partial' | 'missing';
export type ReviewQuestion = { id: string; text: string };
export type ReviewAnswer = { id: string; text: string };
export type ReviewFeedback = { id: string; verdict: Verdict; comment: string };
export type ReviewRecord = {
  reviewId: string;
  kind: 'daily' | 'final';
  day: string;
  status: 'asked' | 'grading' | 'answered';
  repo: string;
  commitCount: number;
  questions: ReviewQuestion[];
  answers: ReviewAnswer[] | null;
  feedback: ReviewFeedback[] | null;
  gaps: string[] | null;
  createdAt: string;
  answeredAt: string | null;
};
type Slot = { status: string; reviewId: string | null; done: boolean };
export type ReviewState = {
  link: {
    repoUrl: string;
    githubLogin: string | null;
    source: 'personal' | 'project';
  } | null;
  today: Slot & { due: boolean };
  final: Slot & { available: boolean };
  history: ReviewRecord[];
  /** 마이페이지에서 연결한 GitHub 아이디. 저장소가 없어도 온다. */
  githubLogin: string | null;
  quota: { limit: number; used: number };
  aiAvailable: boolean;
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  ok: '충분',
  partial: '부분',
  missing: '누락',
};
const KIND_LABEL = { daily: '오늘의 확인', final: '최종 확인' } as const;
const SETTINGS_HREF = '/app?tab=settings';

async function call<T>(
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const res = await apiFetch(path, {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? '처리하지 못했습니다.');
  return data;
}

/** 지금 답해야 할 확인(질문은 받았고 아직 답하지 않은 것). 최종 확인이 우선. */
export function openReview(state: ReviewState): ReviewRecord | null {
  const ids = [state.final.reviewId, state.today.reviewId].filter(Boolean);
  return (
    state.history.find(
      (r) => ids.includes(r.reviewId) && r.status !== 'answered',
    ) ?? null
  );
}

/** 시작 버튼: 어떤 확인을 시작할 수 있고, 못 하면 이유가 무엇인지. 서버가 다시 검사한다. */
export function startOption(state: ReviewState): {
  action: 'start' | 'final' | null;
  label: string;
  reason: string;
} {
  const action =
    state.final.available && !state.final.done
      ? 'final'
      : state.today.due && !state.today.done
        ? 'start'
        : null;
  const label =
    action === 'final' ? '최종 학습 확인 시작' : '오늘의 학습 확인 시작';
  if (!action)
    return {
      action: null,
      label,
      reason: state.today.done
        ? '오늘 확인을 마쳤어요. 내일 다시 열려요.'
        : state.final.done
          ? '최종 확인까지 마쳤어요.'
          : '학습 확인은 프로젝트를 시작한 뒤에 열려요.',
    };
  if (!state.aiAvailable)
    return { action: null, label, reason: 'AI 학습 확인은 준비 중이에요.' };
  if (!state.githubLogin)
    return {
      action: null,
      label,
      reason: '마이페이지 설정에서 GitHub를 먼저 연결해주세요.',
    };
  if (!state.link)
    return {
      action: null,
      label,
      reason: '공개 GitHub 저장소를 먼저 등록해주세요.',
    };
  if (state.quota.used >= state.quota.limit)
    return {
      action: null,
      label,
      reason: `오늘은 ${state.quota.limit}회를 모두 썼어요. 한국 시간 0시에 초기화돼요.`,
    };
  return { action, label, reason: '' };
}

export function ReviewQuestions({
  record,
  answers,
  busy,
  error,
  onAnswer,
  onSubmit,
}: {
  record: Pick<ReviewRecord, 'kind' | 'questions' | 'commitCount' | 'status'>;
  answers: Record<string, string>;
  busy: boolean;
  error: string;
  onAnswer: (id: string, text: string) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      className="learn-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <p className="tiny muted">
        {`${KIND_LABEL[record.kind]} · 내 커밋 ${record.commitCount}개를 근거로 만든 질문이에요. 모르는 질문은 비워도 돼요.`}
      </p>
      <ol className="learn-questions">
        {record.questions.map((q, i) => (
          <li key={q.id}>
            <label htmlFor={`learn-${q.id}`}>
              <span className="learn-no">{`Q${i + 1}`}</span> {q.text}
            </label>
            <textarea
              id={`learn-${q.id}`}
              maxLength={2000}
              value={answers[q.id] ?? ''}
              disabled={busy}
              placeholder="내가 이해한 대로 설명해보세요"
              onChange={(e) => onAnswer(q.id, e.target.value)}
            />
          </li>
        ))}
      </ol>
      {error && (
        <p className="learn-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="btn primary"
        disabled={busy || record.status === 'grading'}
      >
        {busy || record.status === 'grading'
          ? 'AI가 채점하는 중…'
          : '답 제출하고 채점받기'}
      </button>
    </form>
  );
}

export function ReviewResult({ record }: { record: ReviewRecord }) {
  const answerOf = new Map((record.answers ?? []).map((a) => [a.id, a.text]));
  const verdictOf = new Map((record.feedback ?? []).map((f) => [f.id, f]));
  const count = (v: Verdict) =>
    (record.feedback ?? []).filter((f) => f.verdict === v).length;
  return (
    <div className="learn-result">
      <p className="learn-summary">
        <span className="learn-verdict ok">{`충분 ${count('ok')}`}</span>
        <span className="learn-verdict partial">{`부분 ${count('partial')}`}</span>
        <span className="learn-verdict missing">{`누락 ${count('missing')}`}</span>
        <span className="tiny muted">점수·평가와 연결되지 않아요</span>
      </p>
      <ol className="learn-questions">
        {record.questions.map((q, i) => {
          const f = verdictOf.get(q.id);
          return (
            <li key={q.id}>
              <p className="learn-q">
                <span className="learn-no">{`Q${i + 1}`}</span> {q.text}
              </p>
              <p className="learn-answer">
                {answerOf.get(q.id) || '(답하지 않음)'}
              </p>
              {f && (
                <p className="learn-feedback">
                  <span className={'learn-verdict ' + f.verdict}>
                    {VERDICT_LABEL[f.verdict]}
                  </span>{' '}
                  {f.comment}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {(record.gaps ?? []).length > 0 && (
        <div className="learn-gaps">
          <strong>더 공부해 볼 주제</strong>
          <ul>
            {record.gaps!.map((g, i) => (
              <li key={i}>{g}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function LearningReview({ projectId }: { projectId: string }) {
  const [state, setState] = useState<ReviewState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [repoUrl, setRepoUrl] = useState('');
  const [editingRepo, setEditingRepo] = useState(false);
  const [shown, setShown] = useState<string | null>(null);

  const load = useCallback(
    () =>
      call<ReviewState>('/api/review?project=' + encodeURIComponent(projectId))
        .then((d) => {
          setState(d);
          return d;
        })
        .catch((e: Error) => {
          setMessage(e.message);
          return null;
        }),
    [projectId],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await work();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  if (!state)
    return (
      <section className="project-panel learn-panel">
        <span className="eyebrow">학습 확인</span>
        <p className="tiny muted">{message || '불러오는 중이에요…'}</p>
      </section>
    );

  const open = openReview(state);
  const option = startOption(state);
  const latest = state.history.find((r) => r.status === 'answered') ?? null;
  const viewing = state.history.find((r) => r.reviewId === shown) ?? null;
  const result = viewing ?? (!open ? latest : null);
  // 오늘(또는 최종) 확인을 마쳐 더 시작할 게 없으면 버튼 없이 안내만 둔다.
  const finished = !option.action && (state.today.done || state.final.done);

  return (
    <section className="project-panel learn-panel">
      <span className="eyebrow">학습 확인</span>
      <h2>내가 만든 코드, 내가 설명할 수 있나요?</h2>
      <p>
        GitHub에 올린 내 커밋을 AI가 읽고 이해도 질문 3~5개를 만들어요. 답하면
        질문마다 충분·부분·누락으로 판정하고 보완할 점을 알려줘요. 진행 중에는
        하루 한 번, 끝난 뒤에는 기간 전체로 한 번 할 수 있어요.
      </p>

      <div className="learn-meta">
        <div>
          <span className="tiny muted">저장소</span>{' '}
          {state.link && !editingRepo ? (
            <>
              <a href={state.link.repoUrl} target="_blank" rel="noreferrer">
                {state.link.repoUrl.replace('https://github.com/', '')}
              </a>
              <span className="tiny muted">
                {state.link.source === 'project'
                  ? ' · 프로젝트 저장소'
                  : ' · 내가 등록'}
              </span>{' '}
              <button
                className="text-link"
                disabled={busy}
                onClick={() => setEditingRepo(true)}
              >
                내 저장소로 바꾸기
              </button>
            </>
          ) : (
            <form
              className="repo-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await call('/api/review', {
                    action: 'link',
                    projectId,
                    repoUrl,
                  });
                  setEditingRepo(false);
                  await load();
                  setMessage('저장소를 등록했어요.');
                });
              }}
            >
              <input
                aria-label="공개 GitHub 저장소 주소"
                placeholder="https://github.com/아이디/저장소"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
              />
              <span className="repo-form-actions">
                <button
                  className="btn primary"
                  disabled={busy || !repoUrl.trim()}
                >
                  저장소 등록
                </button>
                {state.link && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => setEditingRepo(false)}
                  >
                    취소
                  </button>
                )}
              </span>
            </form>
          )}
        </div>
        <div>
          <span className="tiny muted">GitHub 계정</span>{' '}
          {state.githubLogin ? (
            `@${state.githubLogin}`
          ) : (
            <a href={SETTINGS_HREF}>마이페이지에서 연결하기</a>
          )}
        </div>
        <div>
          <span className="tiny muted">오늘 사용</span>{' '}
          {`${state.quota.used} / ${state.quota.limit}회`}
        </div>
      </div>

      {message && <output className="learn-message">{message}</output>}

      {open ? (
        <ReviewQuestions
          record={open}
          answers={answers}
          busy={busy}
          error={error}
          onAnswer={(id, text) => {
            setAnswers((a) => ({ ...a, [id]: text }));
            setError('');
          }}
          onSubmit={() => {
            const list = open.questions.map((q) => ({
              id: q.id,
              text: (answers[q.id] ?? '').trim(),
            }));
            if (list.every((a) => !a.text)) {
              setError('적어도 한 질문에는 답해주세요.');
              return;
            }
            void run(async () => {
              await call('/api/review', {
                action: 'answer',
                reviewId: open.reviewId,
                answers: list,
              });
              setAnswers({});
              setShown(open.reviewId);
              await load();
              setMessage('채점이 끝났어요.');
            });
          }}
        />
      ) : (
        <div className="learn-start">
          {!finished && (
            <button
              className="btn primary"
              disabled={busy || !option.action}
              onClick={() =>
                void run(async () => {
                  const r = await call<{ status: string }>('/api/review', {
                    action: option.action,
                    projectId,
                  });
                  if (r.status === 'no_commits') {
                    setMessage(
                      option.action === 'final'
                        ? '프로젝트 기간에 내 GitHub 아이디로 올린 커밋이 없어요.'
                        : '오늘 내 GitHub 아이디로 올린 커밋이 없어요. 커밋한 뒤 다시 시도해주세요. (횟수는 차감되지 않아요)',
                    );
                    return;
                  }
                  setShown(null);
                  await load();
                })
              }
            >
              {busy ? 'AI가 질문을 만드는 중… (최대 1분)' : option.label}
            </button>
          )}
          {option.reason && <p className="tiny muted">{option.reason}</p>}
        </div>
      )}

      {result && !open && (
        <>
          <h3 className="learn-subtitle">{`${KIND_LABEL[result.kind]} 결과 · ${result.day}`}</h3>
          <ReviewResult record={result} />
        </>
      )}

      {state.history.length > 0 && (
        <details className="learn-history">
          <summary>{`지난 기록 ${state.history.length}개`}</summary>
          <ul>
            {state.history.map((r) => (
              <li key={r.reviewId}>
                <button
                  className="text-link"
                  disabled={r.status !== 'answered'}
                  onClick={() => setShown(r.reviewId)}
                >
                  {`${r.day} · ${KIND_LABEL[r.kind]} · 커밋 ${r.commitCount}개 · ${
                    r.status === 'answered'
                      ? (r.feedback ?? [])
                          .map((f) => VERDICT_LABEL[f.verdict])
                          .join('/')
                      : '답하지 않음'
                  }`}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
