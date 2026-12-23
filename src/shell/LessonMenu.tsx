import type { LessonDefinition } from '../lessons/types';
import { getLessonStatus, type LessonStatus } from './progress';

type AnyLesson = LessonDefinition<any, any>;

function statusClass(status: LessonStatus): string {
  return `lesson-status lesson-status-${status.replace(/\s+/g, '-')}`;
}

export function LessonMenu({ lessons, onSelect }: { lessons: AnyLesson[]; onSelect: (id: string) => void }) {
  return <section className="lesson-menu" aria-labelledby="lesson-menu-title">
    <div className="menu-intro"><span className="eyebrow">NEBULA / HỆ THỐNG HUẤN LUYỆN</span><h1 id="lesson-menu-title">Chọn một bài thực hành</h1><p>Mỗi bài có tiến độ và gợi ý riêng. Bắt đầu từ bài A để làm quen với khung mô phỏng.</p></div>
    <div className="lesson-list">{lessons.map((lesson) => {
      const status = getLessonStatus(lesson);
      return <button className="lesson-card" key={lesson.id} onClick={() => onSelect(lesson.id)} aria-label={`${lesson.title}, trạng thái ${status}`}>
        <span className="lesson-number">BÀI {lesson.id.toUpperCase()}</span><strong>{lesson.title}</strong><p>{lesson.summary ?? lesson.shortSummary}</p><span className={statusClass(status)}>{status}</span>
      </button>;
    })}</div>
  </section>;
}
