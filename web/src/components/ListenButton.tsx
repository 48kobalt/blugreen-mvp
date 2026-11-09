import { useEffect, useState } from 'react';
import { fetchBlob } from '../lib/api';
import { Button } from './ui';

/** Plays a lesson recording, fetched with the sign-in token (recordings are private, X5). */
export function ListenButton({ recordingId }: { recordingId: string }) {
  const [url, setUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  if (url) return <audio controls autoPlay src={url} className="lesson-audio" />;
  return (
    <Button
      variant="ghost"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        try {
          setUrl(URL.createObjectURL(await fetchBlob(`recordings/${recordingId}/audio`)));
        } catch {
          setFailed(true);
        } finally {
          setBusy(false);
        }
      }}
    >
      {failed ? 'Recording not available' : 'Listen to the lesson'}
    </Button>
  );
}
