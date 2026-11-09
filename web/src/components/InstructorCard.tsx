import type { ReactNode } from 'react';
import { fmtDuration, fmtPrice } from '../lib/format';
import type { InstructorDetail, InstructorSummary } from '../lib/types';
import { Avatar } from './ui';

const place = (i: InstructorSummary) => [i.city, i.region].filter(Boolean).join(', ');

/** A Google Maps search for where the instructor teaches (ST1). */
export const mapsUrl = (i: InstructorSummary) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([i.location, i.city, i.region].filter(Boolean).join(', '))}`;

export function InstructorCard({ instructor, actions }: { instructor: InstructorSummary | InstructorDetail; actions?: ReactNode }) {
  const lessonTypes = 'lessonTypes' in instructor ? instructor.lessonTypes : null;
  return (
    <div className="person">
      <Avatar name={instructor.displayName} size={48} userId={instructor.id} photo={instructor.photoUpdatedAt} />
      <div className="person-main">
        <strong>{instructor.displayName}</strong>
        <div className="muted">{[instructor.location, place(instructor), instructor.certifications].filter(Boolean).join(' · ')}</div>
        {instructor.location || place(instructor) ? (
          <a className="small" href={mapsUrl(instructor)} target="_blank" rel="noopener noreferrer">
            Open in Google Maps
          </a>
        ) : null}
        {instructor.specialties?.length ? (
          <div className="chips">
            {instructor.specialties.map((s) => (
              <span key={s} className="chip">
                {s}
              </span>
            ))}
          </div>
        ) : null}
        {instructor.bio ? <p>{instructor.bio}</p> : null}
        {lessonTypes ? (
          lessonTypes.length ? (
            <ul className="catalogue">
              {lessonTypes.map((t) => (
                <li key={t.id}>
                  <span>{t.title}</span>
                  <span className="muted">
                    {fmtDuration(t.durationMinutes)}
                    {t.priceCents != null ? ` · ${fmtPrice(t.priceCents, t.currency)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No lessons listed yet.</p>
          )
        ) : null}
        {actions ? <div className="row">{actions}</div> : null}
      </div>
    </div>
  );
}
