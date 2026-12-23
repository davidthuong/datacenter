import type { LessonDefinition } from '../lessons/types';
type AnyLesson = LessonDefinition<any, any>;

export function ResultScreen({ lesson, state, hintsUsed, onReset }: { lesson: AnyLesson; state: unknown; hintsUsed: number; onReset: () => void }) {
  const result = lesson.evaluate(state);
  return <section className={`result-screen ${result.passed ? 'result-pass' : 'result-fail'}`}>
    <div className="result-orb">{result.passed ? '✓' : '!'}</div>
    <div className="result-heading"><span className="eyebrow">BÀI {lesson.id.toUpperCase()} · KẾT QUẢ</span><h2>{result.passed ? 'Ca xử lý hoàn tất' : 'Ca xử lý đã kết thúc'}</h2><p>{result.passed ? 'Bạn đã hoàn tất bài theo các tiêu chí.' : 'Hãy đọc từng tiêu chí để thấy điểm cần cải thiện.'}</p></div>
    <div className="criteria-grid">{result.criteria.map((criterion) => <article className={`criterion ${criterion.passed ? 'criterion-pass' : 'criterion-fail'}`} key={criterion.id}><div className="criterion-top"><span>{criterion.label}</span><strong>{criterion.passed ? 'ĐẠT' : 'CHƯA ĐẠT'}</strong></div><ul>{criterion.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></article>)}</div>
    {lesson.resultExtra?.(state) ? <div className="loss-note"><strong>Ghi chú bài học</strong><p>{lesson.resultExtra(state)}</p></div> : null}
    <div className="simplification-note"><span>GỢI Ý ĐÃ DÙNG</span><p>{hintsUsed} mức gợi ý.</p></div>
    <button className="button button-primary result-reset" onClick={onReset}>Làm lại từ đầu ↺</button>
  </section>;
}
