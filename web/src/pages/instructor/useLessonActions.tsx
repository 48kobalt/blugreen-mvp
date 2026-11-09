import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Modal } from '../../components/ui';
import { api } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import type { Lesson } from '../../lib/types';
import { ScheduleForm } from './lessonForms';

/** The buttons an instructor gets on a lesson, plus the schedule dialog they open. */
export function useLessonActions(onUpdated: (l: Lesson) => void) {
  const [scheduling, setScheduling] = useState<Lesson>();
  const act = useAction();

  const setStatus = (l: Lesson, status: 'completed' | 'cancelled' | 'declined', confirmText?: string) =>
    act.run(async () => {
      if (confirmText && !window.confirm(confirmText)) return;
      onUpdated(await api.patch<Lesson>(`instructor/lessons/${l.id}`, { status }));
    });

  // Schedules at the time the student picked from the instructor's open times (ST4).
  const accept = (l: Lesson) =>
    act.run(async () => onUpdated(await api.patch<Lesson>(`instructor/lessons/${l.id}`, { status: 'scheduled' })));

  const actions = (l: Lesson) => {
    if (l.status === 'requested')
      return (
        <>
          {l.requestedStart ? (
            <Button busy={act.busy} onClick={() => void accept(l)}>
              Accept requested time
            </Button>
          ) : null}
          <Button variant={l.requestedStart ? 'secondary' : 'primary'} onClick={() => setScheduling(l)}>
            {l.requestedStart ? 'Suggest another time' : 'Schedule'}
          </Button>
          <Button variant="ghost" busy={act.busy} onClick={() => void setStatus(l, 'declined', `Decline ${l.student.displayName}'s request?`)}>
            Decline
          </Button>
        </>
      );
    if (l.status === 'scheduled') {
      const started = l.scheduledStart && new Date(l.scheduledStart).getTime() <= Date.now();
      return (
        <>
          {started ? (
            <Button busy={act.busy} onClick={() => void setStatus(l, 'completed')}>
              Mark completed
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => setScheduling(l)}>
            Reschedule
          </Button>
          <Button variant="ghost" busy={act.busy} onClick={() => void setStatus(l, 'cancelled', 'Cancel this lesson?')}>
            Cancel
          </Button>
        </>
      );
    }
    if (l.status === 'completed')
      return <Link to={`/instructor/students/${l.student.id}?lesson=${l.id}`}>Notes for this lesson</Link>;
    return null;
  };

  const dialog = (
    <Modal open={!!scheduling} title={scheduling?.status === 'requested' ? 'Schedule lesson' : 'Reschedule lesson'} onClose={() => setScheduling(undefined)}>
      {scheduling ? (
        <ScheduleForm
          lesson={scheduling}
          onDone={(l) => {
            onUpdated(l);
            setScheduling(undefined);
          }}
        />
      ) : null}
    </Modal>
  );

  return { actions, dialog, error: act.error };
}
