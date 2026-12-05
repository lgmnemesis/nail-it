"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveVoiceAction } from "@/server/actions";

export function VoiceNote({ challengeId }: { challengeId: string }) {
  const router = useRouter();
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function start(): Promise<void> {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser has no recorder. Upload a short audio file instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.current.push(event.data);
        }
      };
      rec.onstop = () => {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        void upload(blob);
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setError("The microphone stayed closed. Upload a file instead.");
    }
  }

  function stop(): void {
    recorder.current?.stop();
    setRecording(false);
  }

  async function upload(blob: Blob): Promise<void> {
    setPending(true);
    const form = new FormData();
    form.set("challengeId", challengeId);
    const type = blob.type || "audio/webm";
    form.set("file", new File([blob], "voice-note.webm", { type }));
    const result = await saveVoiceAction({ error: "" }, form);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="stack">
      <div className="row">
        {recording ? (
          <button type="button" className="mark mark-miss" onClick={stop}>
            Stop note
          </button>
        ) : (
          <button type="button" onClick={() => void start()} disabled={pending}>
            {pending ? "Saving…" : "Record a voice note"}
          </button>
        )}
      </div>
      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}
      <p className="muted">The note stays on this machine. Nothing transcribes it.</p>
    </div>
  );
}
