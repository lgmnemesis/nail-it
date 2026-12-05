"use client";

import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { logRunAction } from "@/server/actions";
import { formatBrier, formatForecast, formatUtc } from "./format";

const SPEEDS = [
  { label: "25%", rate: 0.25 },
  { label: "50%", rate: 0.5 },
  { label: "75%", rate: 0.75 },
  { label: "100%", rate: 1 },
] as const;

const SHOTS = [
  { key: "1", value: 0.5, label: "50%" },
  { key: "2", value: 0.7, label: "70%" },
  { key: "3", value: 0.9, label: "90%" },
] as const;

export interface PlayerSection {
  id: string;
  name: string;
  startSec: number;
  endSec: number;
  bpm: number;
  cleanStreak: number;
  brier: number | null;
  confidentMisses: number;
}

export interface PlayerQueueItem {
  sectionId: string;
  name: string;
  queuedFirst: boolean;
  confidentMisses: number;
  brier: number | null;
}

export interface PlayerRun {
  id: string;
  sectionName: string;
  forecast: number;
  outcome: "clean" | "miss";
  bpmAfter: number;
  createdAt: string;
}

interface PlayerHandle {
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;
}

interface YtApi {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, number>;
      events?: { onReady?: () => void; onError?: () => void };
    },
  ) => PlayerHandle;
}

type Shot = (typeof SHOTS)[number]["value"];

export function PracticePlayer({
  challengeId,
  videoId,
  sections,
  queue,
  recent,
  canLog,
}: {
  challengeId: string;
  videoId: string | null;
  sections: PlayerSection[];
  queue: PlayerQueueItem[];
  recent: PlayerRun[];
  canLog: boolean;
}) {
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<PlayerHandle | null>(null);
  const sectionStart = useRef(0);
  const initial = queue.find((item) => item.queuedFirst)?.sectionId ?? sections[0]?.id ?? "";
  const [sectionId, setSectionId] = useState(initial);
  const [forecast, setForecast] = useState<Shot | null>(null);
  const [rate, setRate] = useState(1);
  const [offline, setOffline] = useState(!videoId);
  const [ready, setReady] = useState(false);
  const [metronome, setMetronome] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const section = sections.find((item) => item.id === sectionId) ?? null;
  sectionStart.current = section?.startSec ?? 0;

  useYoutube({ videoId, hostRef, playerRef, sectionStart, setReady, setOffline });
  useLoop(playerRef, ready, section);
  useRate(playerRef, ready, rate);
  useMetronome(metronome, section?.bpm ?? 0);
  useShortcuts({
    canLog,
    pending,
    forecast,
    sectionId,
    setForecast,
    log,
  });

  async function log(outcome: "clean" | "miss"): Promise<void> {
    if (!canLog || pending) {
      return;
    }
    if (!sectionId) {
      setError("Pick a section first.");
      return;
    }
    if (!forecast) {
      setError("Call your shot before the run.");
      return;
    }
    setPending(true);
    setError("");
    const result = await logRunAction({
      challengeId,
      sectionId,
      forecast,
      outcome,
    });
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setForecast(null);
    router.refresh();
  }

  return (
    <div className="player-grid">
      <section className="sheet stack">
        <div className="stage-frame">
          {videoId ? <div ref={hostRef} className="yt-host" /> : null}
          {offline || !videoId ? (
            <div className="stage-screen overlay">
              <p className="eyebrow">Picture dark</p>
              <p>
                YouTube did not load. The loop times stay on the stand, and clean / miss still logs.
              </p>
              {section ? (
                <p>
                  {section.name}: {section.startSec}s – {section.endSec}s
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="row" role="group" aria-label="Playback speed">
          {SPEEDS.map((speed) => (
            <button
              key={speed.label}
              type="button"
              className={rate === speed.rate ? "speed speed-on" : "speed"}
              onClick={() => setRate(speed.rate)}
            >
              {speed.label}
            </button>
          ))}
        </div>

        <div>
          <p className="eyebrow">Call your shot</p>
          <div className="row" role="group" aria-label="Confidence">
            {SHOTS.map((shot) => (
              <button
                key={shot.label}
                type="button"
                className={forecast === shot.value ? "shot shot-on" : "shot"}
                onClick={() => setForecast(shot.value)}
              >
                {shot.label}
                <span className="muted"> {shot.key}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="row">
          <button
            type="button"
            className="mark mark-clean"
            disabled={!canLog || pending}
            onClick={() => void log("clean")}
          >
            Clean
          </button>
          <button
            type="button"
            className="mark mark-miss"
            disabled={!canLog || pending}
            onClick={() => void log("miss")}
          >
            Miss
          </button>
        </div>
        <p className="help">
          Keys: C or J clean, M or F miss, 1 / 2 / 3 for 50 / 70 / 90. Typing in a field is left
          alone.
        </p>
        {section ? (
          <p className="meter">
            {section.bpm} BPM
            <span className="muted">
              {" "}
              · streak {section.cleanStreak}/3 · Brier {formatBrier(section.brier)}
            </span>
          </p>
        ) : null}
        <button type="button" className="ghost" onClick={() => setMetronome((on) => !on)}>
          {metronome ? "Stop the click" : "Start the click"}
        </button>
        {!canLog ? <p className="muted">Logging opens while the challenge is active.</p> : null}
        {error ? (
          <p className="banner" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <aside className="stack">
        <section className="sheet">
          <h2>Sections</h2>
          <ul className="section-list">
            {sections.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={item.id === sectionId ? "section-on" : ""}
                  onClick={() => setSectionId(item.id)}
                >
                  <span>{item.name}</span>
                  <span className="muted">
                    {item.startSec}s–{item.endSec}s · {item.bpm} BPM
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="sheet">
          <h2>Up first</h2>
          <ol className="queue">
            {queue.map((item) => (
              <li key={item.sectionId} className={item.queuedFirst ? "queue-first" : ""}>
                <button type="button" onClick={() => setSectionId(item.sectionId)}>
                  {item.name}
                  {item.queuedFirst ? " · confident miss" : ""}
                  <span className="muted"> · Brier {formatBrier(item.brier)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
        <section className="sheet">
          <h2>Recent runs</h2>
          {recent.length === 0 ? <p className="muted">No runs yet.</p> : null}
          <ul className="recent">
            {recent.map((run) => (
              <li key={run.id}>
                <span className={run.outcome === "clean" ? "clean-word" : "miss-word"}>
                  {run.outcome}
                </span>{" "}
                {run.sectionName} · shot {formatForecast(run.forecast)} · {run.bpmAfter} BPM
                <span className="muted"> · {formatUtc(run.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

function useYoutube(input: {
  videoId: string | null;
  hostRef: RefObject<HTMLDivElement | null>;
  playerRef: MutableRefObject<PlayerHandle | null>;
  sectionStart: MutableRefObject<number>;
  setReady: (ready: boolean) => void;
  setOffline: (offline: boolean) => void;
}): void {
  const { videoId, hostRef, playerRef, sectionStart, setReady, setOffline } = input;
  useEffect(() => {
    if (!videoId) {
      setOffline(true);
      return;
    }
    const host = hostRef.current;
    if (!host) {
      return;
    }
    let cancelled = false;
    const slot = document.createElement("div");
    host.appendChild(slot);
    const timeout = window.setTimeout(() => {
      if (!cancelled) {
        setOffline(true);
      }
    }, 5000);

    function mount(): void {
      const api = youtubeApi();
      if (cancelled || !api) {
        return;
      }
      window.clearTimeout(timeout);
      const player = new api.Player(slot, {
        videoId: videoId as string,
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: () => {
            if (cancelled) {
              return;
            }
            playerRef.current = player;
            setReady(true);
            setOffline(false);
            player.seekTo(sectionStart.current, true);
          },
          onError: () => {
            if (!cancelled) {
              setOffline(true);
            }
          },
        },
      });
    }

    const view = window as YtWindow;
    const previous = view.onYouTubeIframeAPIReady;
    view.onYouTubeIframeAPIReady = () => {
      previous?.();
      mount();
    };
    if (view.YT?.Player) {
      mount();
    } else if (!document.querySelector("script[data-nailit-yt]")) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.dataset.nailitYt = "1";
      script.onerror = () => {
        if (!cancelled) {
          setOffline(true);
        }
      };
      document.body.appendChild(script);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      playerRef.current?.destroy();
      playerRef.current = null;
      host.replaceChildren();
      setReady(false);
    };
  }, [videoId, hostRef, playerRef, sectionStart, setReady, setOffline]);
}

function useLoop(
  playerRef: MutableRefObject<PlayerHandle | null>,
  ready: boolean,
  section: PlayerSection | null,
): void {
  useEffect(() => {
    if (!ready || !section) {
      return;
    }
    playerRef.current?.seekTo(section.startSec, true);
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) {
        return;
      }
      let time = 0;
      try {
        time = player.getCurrentTime();
      } catch {
        return;
      }
      if (time >= section.endSec - 0.05) {
        player.seekTo(section.startSec, true);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [playerRef, ready, section]);
}

function useRate(
  playerRef: MutableRefObject<PlayerHandle | null>,
  ready: boolean,
  rate: number,
): void {
  useEffect(() => {
    if (!ready) {
      return;
    }
    playerRef.current?.setPlaybackRate(rate);
  }, [playerRef, ready, rate]);
}

function useMetronome(armed: boolean, bpm: number): void {
  useEffect(() => {
    if (!armed || bpm < 1) {
      return;
    }
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) {
      return;
    }
    const audio = new AudioCtx();
    void audio.resume();
    const click = () => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + 0.06);
    };
    click();
    const timer = window.setInterval(click, 60000 / bpm);
    return () => {
      window.clearInterval(timer);
      void audio.close();
    };
  }, [armed, bpm]);
}

function useShortcuts(input: {
  canLog: boolean;
  pending: boolean;
  forecast: Shot | null;
  sectionId: string;
  setForecast: (shot: Shot) => void;
  log: (outcome: "clean" | "miss") => Promise<void>;
}): void {
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
          return;
        }
      }
      const key = event.key.toLowerCase();
      const shot = SHOTS.find((item) => item.key === key);
      if (shot) {
        latest.current.setForecast(shot.value);
        return;
      }
      if (key === "c" || key === "j") {
        event.preventDefault();
        void latest.current.log("clean");
      }
      if (key === "m" || key === "f") {
        event.preventDefault();
        void latest.current.log("miss");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

interface YtWindow extends Window {
  YT?: YtApi;
  onYouTubeIframeAPIReady?: () => void;
}

function youtubeApi(): YtApi | null {
  const view = window as YtWindow;
  return view.YT ?? null;
}
