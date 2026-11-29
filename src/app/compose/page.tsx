"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  Check,
  Volume2,
  FileText,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  PenLine,
  X,
  Play,
  Loader2,
} from "lucide-react";
import { colors, typography, spacing, radius } from "@/lib/design-tokens";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { useVoiceInput } from "@/lib/voice-input";
import { BrainstormingModal } from "@/components/BrainstormingModal";

// ─── Live Question Type (from /api/questions) ─────────────────────
interface LiveQuestion {
  id: string;
  question_text: string;
  feeds_section: string | null;
  is_required: boolean;
  display_order: number;
  video_url: string | null;
}

// ─── Types ─────────────────────────────────────────────────────────
interface ContactInfo {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

interface DraftData {
  contact: ContactInfo;
  answers: Record<string, string>;
  currentStep: number;
}

interface SpeechStatus {
  id: string;
  status: string;
  transcript?: string;
  audioUrl?: string;
  createdAt?: string;
  completedAt?: string;
}

const STORAGE_KEY_PREFIX = "star-draft-";

// ─── Contact validation (P1-11) ──────────────────────────────────
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

/** Format a phone number as (555) 123-4567 as the user types (US-style mask). */
function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 10);
  const len = digits.length;
  if (len === 0) return "";
  if (len < 4) return `(${digits}`;
  if (len < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

function isValidPhone(phone: string): boolean {
  return phone.replace(/\D/g, "").length === 10;
}

// ─── Compose Nav Header ──────────────────────────────────────────
function ComposeNav() {
  return (
    <header
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: `${spacing.md} ${spacing.lg}`,
        borderBottom: `1px solid ${colors.outlineVariant}`,
        backgroundColor: colors.surface.containerLow,
      }}
    >
      <a
        href="/"
        style={{
          display: 'flex',
          alignItems: 'center',
          textDecoration: 'none',
        }}
      >
        <img
          src="/logo.png"
          alt="Star Speaker AI"
          style={{
            height: '40px',
            objectFit: 'contain',
          }}
        />
      </a>
      <a
        href="/"
        style={{
          ...typography.uiLabel,
          color: colors.outline,
          textDecoration: 'none',
          letterSpacing: '0.05em',
          transition: 'color 0.2s ease',
        }}
        onMouseEnter={(e) => { e.currentTarget.style.color = colors.primary; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = colors.outline; }}
      >
        Home
      </a>
    </header>
  );
}

// ─── Video embed URL resolver ────────────────────────────────────
function resolveVideoEmbed(url: string): { src: string; type: 'iframe' | 'video' } {
  // Direct video files
  if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(url)) {
    return { src: url, type: 'video' };
  }
  // YouTube
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/);
  if (yt) {
    return { src: `https://www.youtube.com/embed/${yt[1]}?rel=0&modestbranding=1&autoplay=1`, type: 'iframe' };
  }
  // Vimeo
  const vm = url.match(/vimeo\.com\/(\d+)/);
  if (vm) {
    return { src: `https://player.vimeo.com/video/${vm[1]}?autoplay=1`, type: 'iframe' };
  }
  // Default: treat as embeddable iframe
  return { src: url, type: 'iframe' };
}

// ─── Video Hint Component ─────────────────────────────────────────
// Collapsed: small "Watch explanation" pill. Expanded: 9:16 player.
function VideoHint({ videoUrl }: { videoUrl: string }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const { src, type } = resolveVideoEmbed(videoUrl);

  if (isExpanded) {
    return (
      <div className="video-hint-player">
        <div className="video-hint-player-ratio">
          {type === 'video' ? (
            // eslint-disable-next-line jsx-a11y/media-has-caption
            <video src={src} autoPlay controls playsInline style={{ objectFit: 'cover' }} />
          ) : (
            <iframe
              src={src}
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              title="Star explains this question"
            />
          )}
        </div>
        <button
          onClick={() => setIsExpanded(false)}
          style={{
            marginTop: spacing.sm,
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: colors.outline,
            fontFamily: `var(${typography.caption.fontFamily})`,
            fontSize: typography.caption.fontSize,
            display: 'flex',
            alignItems: 'center',
            gap: spacing.xs,
            padding: 0,
          }}
        >
          <X size={14} /> Close video
        </button>
      </div>
    );
  }

  return (
    <button
      className="video-hint-pill"
      onClick={() => setIsExpanded(true)}
      aria-label="Watch Star explain how to answer this question"
    >
      <div
        style={{
          width: '20px',
          height: '20px',
          borderRadius: '50%',
          background: colors.primary,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: colors.onPrimary,
          flexShrink: 0,
        }}
      >
        <Play size={10} fill={colors.onPrimary} />
      </div>
      Watch Star explain this question
    </button>
  );
}

// ─── Parse transcript into sections (for beautiful display) ─────
function parseTranscriptSections(transcript: string) {
  if (!transcript) return [{ id: 'full', title: 'Your Speech', content: transcript }];
  const boldRegex = /\*\*(.+?)\*\*/g;
  const matches: { title: string; index: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = boldRegex.exec(transcript)) !== null) {
    matches.push({ title: m[1].trim(), index: m.index });
  }
  if (matches.length === 0) {
    return [{ id: 'full', title: 'Your Speech', content: transcript.trim() }];
  }
  return matches.map((match, i) => {
    const contentStart = match.index + match.title.length + 4;
    const contentEnd = matches[i + 1]?.index ?? transcript.length;
    return {
      id: match.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      title: match.title,
      content: transcript.slice(contentStart, contentEnd).trim(),
    };
  }).filter((s) => s.content);
}

// ─── Play Icon Component ─────────────────────────────────────────
function PlayIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M8 5v14l11-7z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z" fill="currentColor" />
    </svg>
  );
}

// ─── Countdown Timer Component ───────────────────────────────────
const STANDBY_QUOTES = [
  { text: "It usually takes me more than three weeks to prepare a good impromptu speech.", author: "Mark Twain" },
  { text: "All the great speakers were bad speakers at first.", author: "Ralph Waldo Emerson" },
  { text: "Speech is power: speech is to persuade, to convert, to compel.", author: "Ralph Waldo Emerson" },
  { text: "There are always three speeches for every one you actually gave. The one you practiced, the one you gave, and the one you wish you gave.", author: "Dale Carnegie" },
  { text: "The right word may be effective, but no word was ever as effective as a rightly timed pause.", author: "Mark Twain" },
  { text: "Be sincere; be brief; be seated.", author: "Franklin D. Roosevelt" },
  { text: "Speak clearly, if you speak at all; carve every word before you let it fall.", author: "Oliver Wendell Holmes" },
  { text: "Words are, of course, the most powerful drug used by mankind.", author: "Rudyard Kipling" },
  { text: "The most precious things in speech are the pauses.", author: "Sir Ralph Richardson" },
  { text: "Think twice before you speak, because your words will plant the seed of either success or failure in the mind of another.", author: "Napoleon Hill" },
];

function StandByScreen({ email, speechId }: { email: string; speechId: string }) {
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [quoteFading, setQuoteFading] = useState(false);

  // Rotate quotes every 15 seconds with a fade transition
  useEffect(() => {
    const t = setInterval(() => {
      setQuoteFading(true);
      setTimeout(() => {
        setQuoteIndex((i) => (i + 1) % STANDBY_QUOTES.length);
        setQuoteFading(false);
      }, 600);
    }, 15000);
    return () => clearInterval(t);
  }, []);

  // Poll for speech status every 5 seconds.
  // Only surface an error after 6 consecutive failures (~30 s) — transient
  // network blips and the brief window before the row is fully committed
  // should not show alarming red text to the user.
  useEffect(() => {
    if (!speechId) return;
    let failCount = 0;
    let interval: ReturnType<typeof setInterval> | null = null;
    const poll = async () => {
      try {
        const res = await fetch(`/api/speeches/${speechId}/status`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        failCount = 0;
        setError(null);
        setSpeechStatus(data);
        // No redirect — the SpeechViewer renders inline below as soon as
        // transcript is available, and the audio appears in the same view
        // when it's ready. User stays on the same page from submit to done.
      } catch {
        failCount += 1;
        if (failCount >= 6) {
          setError("Having trouble checking status — your speech is still being created. We'll keep trying.");
        }
      }
    };
    // Brief delay so the speech row is fully committed before first fetch
    const initialTimer = setTimeout(() => {
      poll();
      interval = setInterval(poll, 5000);
    }, 2000);
    return () => {
      clearTimeout(initialTimer);
      if (interval) clearInterval(interval);
    };
  }, [speechId]);

  // When transcript is ready, render SpeechViewer in place on this page.
  // SpeechViewer continues polling for the audio URL and shows the play
  // button as soon as audio lands — all on the same screen, no redirect.
  if (speechStatus?.transcript) {
    return <SpeechViewer speech={speechStatus} email={email} />;
  }

  // Status-driven 3-stage checklist — bound to the REAL pipeline status, never
  // a fake countdown. Stages advance in lockstep with the polled status and a
  // long-running generation shows an honest "still working" state.
  const status = speechStatus?.status ?? 'pending';
  const STAGES = [
    { key: 'writing', label: 'Writing', active: 'Writing your speech…', done: 'Writing' },
    { key: 'recording', label: 'Recording voice', active: 'Recording voice…', done: 'Recording voice' },
    { key: 'delivery', label: 'Preparing delivery', active: 'Preparing delivery…', done: 'Preparing delivery' },
  ] as const;
  const activeIndex =
    status === 'generating_audio' ? 1
      : status === 'uploading' || status === 'syncing_ghl' ? 2
        : status === 'complete' || status === 'completed' ? 3
          : 0; // pending / generating_text
  const quote = STANDBY_QUOTES[quoteIndex];

  return (
    <div style={pageStyle}>
      <ComposeNav />
      <style>{`
        @keyframes standbyPulse {
          0%, 100% { transform: scale(1); opacity: 0.7; }
          50% { transform: scale(1.08); opacity: 1; }
        }
        @keyframes standbySpin {
          to { transform: rotate(360deg); }
        }
        @keyframes standbyFadeIn {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .standby-quote-wrap {
          transition: opacity 0.6s ease, transform 0.6s ease;
        }
        .standby-quote-wrap.fading {
          opacity: 0 !important;
          transform: translateY(-6px) !important;
        }
      `}</style>

      <div style={{ ...mainContentStyle, textAlign: 'center' as const, maxWidth: 600, gap: spacing.xl }}>

        {/* Mark */}
        <div style={{
          width: 88, height: 88, borderRadius: '50%', margin: '0 auto',
          background: `radial-gradient(circle at 35% 35%, ${colors.secondary}33, ${colors.primary}22)`,
          border: `2px solid ${colors.primary}55`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: colors.primary,
          animation: 'standbyPulse 3s ease-in-out infinite',
        }}>
          <PenLine size={34} />
        </div>

        {/* Headline */}
        <div>
          <h1 style={{ color: colors.onSurface, fontSize: '26px', fontWeight: 700, margin: '0 0 8px', letterSpacing: '-0.02em' }}>
            Crafting Your Masterpiece
          </h1>
          <p style={{ color: colors.onSurfaceVariant, fontSize: '15px', margin: 0 }}>
            {activeIndex >= 3
              ? 'Finishing up…'
              : "This usually takes 1–5 minutes. We're still working — you can safely wait here."}
          </p>
        </div>

        {/* Status-driven checklist */}
        <div style={{ width: '100%', maxWidth: 380, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'left' }}>
          {STAGES.map((stage, i) => {
            const isDone = i < activeIndex;
            const isActive = i === activeIndex;
            return (
              <div key={stage.key} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{
                  width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: isDone ? colors.primary : isActive ? `${colors.primary}22` : 'transparent',
                  border: isDone ? 'none' : `1px solid ${colors.outlineVariant}`,
                  color: isDone ? colors.onPrimary : colors.primary,
                }}>
                  {isDone
                    ? <Check size={15} />
                    : isActive
                      ? <Loader2 size={15} style={{ animation: 'standbySpin 1s linear infinite' }} />
                      : <span style={{ width: 5, height: 5, borderRadius: '50%', background: colors.outline }} />}
                </span>
                <span style={{
                  fontSize: 15,
                  fontWeight: isActive ? 600 : 500,
                  color: isDone ? colors.onSurface : isActive ? colors.onSurface : colors.outline,
                }}>
                  {isDone ? stage.done : isActive ? stage.active : stage.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Rotating quote */}
        <div
          className={`standby-quote-wrap${quoteFading ? ' fading' : ''}`}
          style={{
            maxWidth: 480,
            padding: '20px 24px',
            borderRadius: 12,
            background: `${colors.secondary}11`,
            border: `1px solid ${colors.secondary}33`,
            opacity: 1,
            transform: 'translateY(0)',
          }}
        >
          <p style={{
            fontFamily: 'Georgia, "Times New Roman", serif',
            fontSize: '16px',
            lineHeight: 1.65,
            color: colors.onSurface,
            margin: '0 0 10px',
            fontStyle: 'italic',
          }}>
            &ldquo;{quote.text}&rdquo;
          </p>
          <p style={{ fontSize: '12px', color: colors.primary, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', margin: 0 }}>
            — {quote.author}
          </p>
        </div>

        {/* Email / SMS note */}
        <p style={{ color: colors.outline, fontSize: '13px', lineHeight: 1.6, maxWidth: 420, margin: '0 auto' }}>
          No need to wait here — we&apos;ll email your speech to <strong style={{ color: colors.onSurfaceVariant }}>{email}</strong> and send you a text the moment it&apos;s ready.
        </p>

        {error && (
          <p style={{ color: colors.error, fontSize: '13px', marginTop: 0 }}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Speech Viewer Component ─────────────────────────────────────
function SpeechViewer({ speech: initialSpeech, email }: { speech: SpeechStatus; email: string }) {
  const [speech, setSpeech] = useState(initialSpeech);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // If audio is still generating when transcript first appears, keep polling for it
  useEffect(() => {
    if (speech.audioUrl) return;
    const poll = async () => {
      try {
        const res = await fetch(`/api/speeches/${speech.id}/status`);
        if (!res.ok) return;
        const data: SpeechStatus = await res.json();
        if (data.audioUrl) setSpeech((prev) => ({ ...prev, audioUrl: data.audioUrl }));
      } catch { /* silent — will retry */ }
    };
    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [speech.audioUrl, speech.id]);

  // Audio-reactive visualizer: connects an AnalyserNode to the playing audio
  // and reads frequency data on each animation frame to drive the bars.
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const NUM_BARS = 32;
  const [levels, setLevels] = useState<number[]>(() => Array.from({ length: NUM_BARS }, () => 0));

  const tickVisualizer = useCallback(() => {
    if (!analyserRef.current) return;
    const data = new Uint8Array(analyserRef.current.frequencyBinCount);
    analyserRef.current.getByteFrequencyData(data);
    const next: number[] = new Array(NUM_BARS);
    for (let i = 0; i < NUM_BARS; i++) {
      // Sample frequency bins biased toward voice range (low-mid)
      const idx = Math.floor((i / NUM_BARS) * (data.length * 0.6));
      next[i] = data[idx] / 255; // 0..1
    }
    setLevels(next);
    rafRef.current = requestAnimationFrame(tickVisualizer);
  }, []);

  const toggleAudio = () => {
    if (!speech.audioUrl) return;

    if (!audioRef.current) {
      const audio = new Audio(speech.audioUrl);
      audio.crossOrigin = 'anonymous'; // needed for the analyser to read samples
      audio.onloadedmetadata = () => {
        setAudioDuration(audio.duration ?? 0);
      };
      audio.onended = () => {
        setIsPlaying(false);
        setAudioProgress(0);
        if (progressTimerRef.current) clearInterval(progressTimerRef.current);
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        setLevels(Array.from({ length: NUM_BARS }, () => 0));
      };
      audio.onerror = () => {
        setIsPlaying(false);
        if (progressTimerRef.current) clearInterval(progressTimerRef.current);
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
      audioRef.current = audio;
    }

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
      if (progressTimerRef.current) clearInterval(progressTimerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    } else {
      // Lazy-init the audio graph the first time the user hits Play.
      // Browsers require a user gesture to create AudioContext.
      if (!audioCtxRef.current) {
        try {
          const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new Ctx();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.7;
          const source = ctx.createMediaElementSource(audioRef.current);
          source.connect(analyser);
          analyser.connect(ctx.destination);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
        } catch (err) {
          // If the analyser graph fails (CORS, etc), audio still plays — just no viz.
          console.warn('[viz] AudioContext setup failed:', err);
        }
      }
      audioCtxRef.current?.resume?.();
      audioRef.current.play();
      setIsPlaying(true);
      progressTimerRef.current = setInterval(() => {
        setAudioProgress(audioRef.current?.currentTime ?? 0);
      }, 250);
      if (analyserRef.current) {
        rafRef.current = requestAnimationFrame(tickVisualizer);
      }
    }
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
      if (progressTimerRef.current) clearInterval(progressTimerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
    };
  }, []);

  const [bookingUrl, setBookingUrl] = useState('');
  useEffect(() => {
    fetch('/api/app-config').then(r => r.json()).then(d => setBookingUrl(d.bookingUrl ?? '')).catch(() => {});
  }, []);

  const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <div style={pageStyle}>
      <ComposeNav />
      <div style={{ ...mainContentStyle, maxWidth: 740 }}>

        {/* ── Header ── */}
        <div style={{ textAlign: 'center', marginBottom: spacing.xl }}>
          <div style={{
            display: 'inline-block',
            background: `linear-gradient(135deg, ${colors.primary}20, ${colors.secondary}20)`,
            border: `1px solid ${colors.primary}44`,
            borderRadius: radius.lg,
            padding: `6px ${spacing.md}`,
            marginBottom: spacing.sm,
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12px', fontWeight: 700, color: colors.primary, letterSpacing: '0.06em' }}>
              <Check size={14} /> YOUR SPEECH IS READY
            </span>
          </div>
          <h1 style={{ ...typography.h2, color: colors.onSurface, marginBottom: spacing.sm }}>
            Here&apos;s Your Personalized 5-Minute Speech
          </h1>
          <p style={{ fontSize: '16px', color: colors.onSurfaceVariant, lineHeight: 1.6 }}>
            We&apos;ve sent this to <strong style={{ color: colors.onSurface }}>{email}</strong> and will text you the link shortly.
          </p>
        </div>

        {/* ── Audio Player ── */}
        <Card cardStyle={{ marginBottom: spacing.lg }}>
          <div style={{ padding: `${spacing.sm} ${spacing.xs}` }}>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' as const,
              color: colors.secondary, marginBottom: spacing.md,
            }}>
              <Volume2 size={14} /> Listen to Your Speech
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
              <button
                onClick={toggleAudio}
                disabled={!speech.audioUrl}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                style={{
                  width: '64px', height: '64px', borderRadius: '50%', flexShrink: 0,
                  background: speech.audioUrl ? colors.primary : colors.outlineVariant,
                  color: colors.onPrimary, border: 'none', cursor: speech.audioUrl ? 'pointer' : 'not-allowed',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'transform 0.15s ease',
                }}
                onMouseEnter={(e) => { if (speech.audioUrl) e.currentTarget.style.transform = 'scale(1.06)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
              >
                {isPlaying ? <PauseIcon /> : <PlayIcon />}
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '16px', fontWeight: 600, color: colors.onSurface, marginBottom: '6px' }}>
                  {!speech.audioUrl ? 'Audio is being prepared…' : isPlaying ? 'Now Playing' : 'Your Speech — Star\'s Voice'}
                </div>
                {speech.audioUrl ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md }}>
                    {/* Audio-reactive bar visualizer — height of each bar follows
                        live frequency data from the playing audio (voice range). */}
                    <div style={{
                      flex: 1,
                      height: '40px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '2px',
                    }}>
                      {levels.map((lvl, i) => {
                        const minH = 3;
                        const maxH = 38;
                        // When not playing, fall back to a thin progress bar style
                        const playing = isPlaying && audioCtxRef.current;
                        const progressFraction = audioDuration > 0 ? audioProgress / audioDuration : 0;
                        const isInProgress = i / NUM_BARS < progressFraction;
                        const h = playing
                          ? Math.max(minH, Math.round(lvl * maxH))
                          : isInProgress ? 8 : minH;
                        const color = playing
                          ? colors.primary
                          : isInProgress ? colors.primary : colors.outlineVariant;
                        return (
                          <div
                            key={i}
                            style={{
                              flex: 1,
                              height: `${h}px`,
                              background: color,
                              borderRadius: '2px',
                              transition: playing ? 'height 80ms linear' : 'height 200ms ease',
                            }}
                          />
                        );
                      })}
                    </div>
                    <span style={{ fontSize: '13px', color: colors.onSurfaceVariant, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {fmtTime(audioProgress)}{audioDuration > 0 ? ` / ${fmtTime(audioDuration)}` : ''}
                    </span>
                  </div>
                ) : (
                  <p style={{ fontSize: '14px', color: colors.onSurfaceVariant, margin: 0 }}>
                    Generating your audio — it will appear here in a moment.
                  </p>
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* ── Transcript ── */}
        <div style={{
          background: colors.surface.container,
          borderRadius: radius.lg,
          border: `1px solid ${colors.outlineVariant}`,
          marginBottom: spacing.xl,
          overflow: 'hidden',
        }}>
          <div style={{
            padding: `${spacing.md} ${spacing.lg}`,
            borderBottom: `1px solid ${colors.outlineVariant}`,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' as const, color: colors.secondary }}>
              <FileText size={14} /> Your Written Speech
            </span>
          </div>
          <div style={{
            padding: spacing.lg,
          }}>
            {parseTranscriptSections(speech.transcript ?? '').map((section) => (
              <div key={section.id} style={{ marginBottom: spacing.xl }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: spacing.sm,
                  marginBottom: spacing.sm,
                }}>
                  <div style={{ width: '3px', height: '16px', background: colors.primary, borderRadius: '2px', flexShrink: 0 }} />
                  <span style={{
                    fontFamily: 'var(--font-inter)',
                    fontSize: '11px',
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase' as const,
                    color: colors.secondary,
                  }}>
                    {section.title}
                  </span>
                </div>
                <p style={{
                  fontFamily: 'Georgia, "Book Antiqua", Palatino, serif',
                  fontSize: '18px',
                  lineHeight: '1.9',
                  color: colors.onSurface,
                  margin: 0,
                  whiteSpace: 'pre-wrap' as const,
                }}>
                  {section.content}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* ── Schedule CTA ── */}
        {bookingUrl && (
          <div style={{
            background: `linear-gradient(135deg, ${colors.primary}14, ${colors.secondary}14)`,
            border: `1px solid ${colors.primary}33`,
            borderRadius: radius.lg,
            padding: spacing.xl,
            textAlign: 'center',
            marginBottom: spacing.xl,
          }}>
            <div style={{ fontSize: '20px', fontWeight: 700, color: colors.onSurface, marginBottom: spacing.xs }}>
              Want Help Perfecting Your Speech?
            </div>
            <p style={{ fontSize: '16px', color: colors.onSurfaceVariant, marginBottom: spacing.lg, lineHeight: 1.6 }}>
              Schedule a 1-on-1 coaching session with Star Bobatoon to refine your message and delivery.
            </p>
            <a
              href={bookingUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: spacing.sm,
                background: colors.primary,
                color: colors.onPrimary,
                padding: `${spacing.sm} ${spacing.xl}`,
                borderRadius: radius.full,
                fontWeight: 700,
                fontSize: '16px',
                textDecoration: 'none',
                letterSpacing: '0.02em',
              }}
            >
              Schedule a Coaching Session <ArrowRight size={18} />
            </a>
          </div>
        )}

        {/* ── Bottom actions ── */}
        <div style={{ display: 'flex', gap: spacing.md, justifyContent: 'center', flexWrap: 'wrap' as const }}>
          <Button variant="secondary" onClick={() => window.location.href = '/'}>
            <ArrowLeft size={16} /> Back to Home
          </Button>
          <Button variant="primary" onClick={() => window.location.reload()}>
            Create Another Speech
          </Button>
        </div>

      </div>
    </div>
  );
}


// ─── Question Input Component (with Voice) ───────────────────────
function QuestionInput({
  questionIndex,
  value,
  onChange,
}: {
  questionIndex: number;
  value: string;
  onChange: (val: string) => void;
}) {
  const { isListening, transcript, start, stop, isSupported, error } = useVoiceInput();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [showListening, setShowListening] = useState(false);

  // Snapshot the textarea value at the moment listening starts. Every interim
  // transcript update REPLACES (base + transcript), instead of appending —
  // that's what was duplicating the text 30 times as the user spoke.
  const baseValueRef = useRef(value);
  const wasListeningRef = useRef(false);

  useEffect(() => {
    setShowListening(isListening);
    if (isListening && !wasListeningRef.current) {
      // Just started listening — capture the baseline once.
      baseValueRef.current = value;
    }
    wasListeningRef.current = isListening;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isListening]);

  useEffect(() => {
    if (!transcript || !wasListeningRef.current) return;
    const base = baseValueRef.current;
    const separator = base.trim() && !base.endsWith(' ') ? ' ' : '';
    onChange(base + separator + transcript);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcript]);

  const handleMicClick = () => {
    if (isListening) {
      stop();
    } else {
      start();
    }
  };

  const isShortAnswer = questionIndex < 2;
  const textareaRows = isShortAnswer ? 3 : 6;

  return (
    <div style={inputAreaStyle}>
      <div style={textareaWrapperStyle}>
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Begin typing your thoughts here..."
          rows={textareaRows}
          spellCheck={false}
          style={textareaStyle}
          onFocus={(e) => {
            e.currentTarget.style.borderBottomColor = colors.secondary;
          }}
          onBlur={(e) => {
            e.currentTarget.style.borderBottomColor = colors.outlineVariant;
          }}
        />
        <div style={focusLineStyle} />

        {/* Listening indicator — full overlay so textarea text doesn't bleed through */}
        {showListening && (
          <div style={listeningOverlayStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm }}>
              <LiveWaveformBars isListening={isListening} />
              <span style={{ ...typography.uiLabel, color: colors.primary }}>Listening...</span>
            </div>
            <p style={{ ...typography.caption, color: colors.onSurface, margin: 0, lineHeight: 1.6, overflowY: 'auto' as const, maxHeight: '120px' }}>
              {transcript || 'Speak now — your words will appear here'}
            </p>
          </div>
        )}
      </div>

      {/* Voice input button */}
      {isSupported ? (
        <button
          type="button"
          onClick={handleMicClick}
          style={{
            ...micButtonStyle,
            background: isListening ? colors.error : colors.surface.containerHigh,
            color: isListening ? colors.onError : colors.onSurfaceVariant,
          }}
          onMouseEnter={(e) => {
            if (!isListening) e.currentTarget.style.backgroundColor = colors.surface.containerHighest;
          }}
          onMouseLeave={(e) => {
            if (!isListening) e.currentTarget.style.backgroundColor = colors.surface.containerHigh;
          }}
          title={isListening ? 'Stop recording' : 'Use voice input'}
        >
          <MicIcon active={isListening} />
          {isListening ? 'Stop' : 'Voice'}
        </button>
      ) : (
        <div style={{ ...typography.caption, color: colors.outline, marginTop: spacing.sm }}>
          Voice input not supported in this browser
        </div>
      )}

      {error && (
        <div style={{ ...typography.caption, color: colors.error, marginTop: spacing.sm }}>
          {error}
        </div>
      )}
    </div>
  );
}

// ─── Live Waveform Bars — driven by real microphone audio levels ─
function LiveWaveformBars({ isListening }: { isListening: boolean }) {
  const [levels, setLevels] = useState<number[]>(Array.from({ length: 8 }, () => 0));
  const rafRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!isListening) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
      if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
      analyserRef.current = null;
      setLevels(Array.from({ length: 8 }, () => 0));
      return;
    }

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;

    let active = true;
    navigator.mediaDevices.getUserMedia({ audio: true, video: false }).then(stream => {
      if (!active) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      analyser.smoothingTimeConstant = 0.75;
      analyserRef.current = analyser;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!active) return;
        analyser.getByteFrequencyData(data);
        setLevels(Array.from({ length: 8 }, (_, i) => data[Math.floor((i / 8) * data.length)] / 255));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    }).catch(() => { /* mic permission already granted by SpeechRecognition — ignore */ });

    return () => {
      active = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
      if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
    };
  }, [isListening]);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '3px', height: '32px' }}>
      {levels.map((level, i) => (
        <div
          key={i}
          style={{
            width: '3px',
            height: `${Math.max(3, Math.round(level * 28))}px`,
            backgroundColor: colors.primary,
            borderRadius: '2px',
            transition: 'height 60ms ease-out',
          }}
        />
      ))}
    </div>
  );
}

// ─── Mic Icon Component ──────────────────────────────────────────
function MicIcon({ active }: { active?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ animation: active ? 'pulse 1s ease-in-out infinite' : undefined }}
    >
      <path
        d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.58 14.48 17 12 17s-4.52-2.42-4.93-5.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3.34 3.18 5.98 6.41 6.36V21c0 .55.45 1 1 1s1-.45 1-1v-2.5c3.23-.38 5.92-3.02 6.41-6.36.1-.6-.39-1.14-1-1.14z"
        fill="currentColor"
      />
    </svg>
  );
}

// ─── Main Component ───────────────────────────────────────────────
export default function ComposePage() {
  const [step, setStep] = useState(0);
  const [contact, setContact] = useState<ContactInfo>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
  });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [brainstormStep, setBrainstormStep] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitComplete, setSubmitComplete] = useState(false);
  const [speechId, setSpeechId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<LiveQuestion[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);

  // ─── Email verification ─────────────────────────────────────
  // Public submissions must prove the submitter owns the email
  // address (server enforces this in POST /api/speeches). The
  // signed token arrives via the confirmation link
  // (/compose?verify=<token>) and is kept in localStorage so it
  // survives the email round trip: the confirmation link opens in a
  // new tab, and sessionStorage is per-tab, so the tab holding the
  // answers would never see the token (the Nov 28, 2026 loop bug).
  const VERIFICATION_STORAGE_KEY = "star-verified-email";
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [verifyPending, setVerifyPending] = useState(false);
  const [verifySending, setVerifySending] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // On mount: restore a stored verification, and capture a token
  // arriving from the confirmation email link.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const tokenFromLink = params.get("verify");
    if (tokenFromLink) {
      // Strip the token from the URL so it isn't shared/bookmarked.
      window.history.replaceState({}, "", window.location.pathname);
    }

    (async () => {
      // Restore a verification stored earlier in this session.
      try {
        const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
        if (raw) {
          const stored = JSON.parse(raw) as { email?: string; token?: string };
          if (!cancelled && stored.email && stored.token) {
            setVerifiedEmail(stored.email);
            setVerificationToken(stored.token);
          }
        }
      } catch {
        // Ignore storage errors
      }
      if (!tokenFromLink) return;
      try {
        const res = await fetch('/api/speeches/verify-email/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: tokenFromLink }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.valid && data.email) {
          setVerifiedEmail(data.email);
          setVerificationToken(tokenFromLink);
          setVerifyPending(false);
          setVerifyError(null);
          try {
            localStorage.setItem(
              VERIFICATION_STORAGE_KEY,
              JSON.stringify({ email: data.email, token: tokenFromLink })
            );
          } catch {
            // Ignore storage errors
          }
          // If a draft exists for this email, restore the contact so
          // the review step lines up with the verified address.
          setContact((prev) =>
            prev.email ? prev : { ...prev, email: data.email }
          );
        } else {
          setVerifyError(
            data.error || 'That confirmation link is invalid or has expired. Please request a new one.'
          );
          setVerifyPending(true);
        }
      } catch {
        if (!cancelled) {
          setVerifyError('Could not confirm your email. Please try again.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const emailIsVerified =
    !!verificationToken &&
    !!verifiedEmail &&
    verifiedEmail === contact.email.trim().toLowerCase();

  const requestVerificationEmail = async () => {
    setVerifySending(true);
    setVerifyError(null);
    try {
      const res = await fetch('/api/speeches/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: contact.email }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not send the confirmation email');
      }
      setVerifyPending(true);
    } catch (e) {
      setVerifyError(e instanceof Error ? e.message : 'Could not send the confirmation email');
    } finally {
      setVerifySending(false);
    }
  };

  // Fetch live questions from DB on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/questions');
        if (!res.ok) throw new Error('Failed to load questions');
        const data = await res.json();
        if (!cancelled) setQuestions(data.questions || []);
      } catch {
        if (!cancelled) setQuestions([]);
      } finally {
        if (!cancelled) setQuestionsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const totalSteps = questions.length + 1;
  const progressPercent = (step / totalSteps) * 100;

  const autoSaveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Holds draft answers loaded when email matches — applied on Begin click, not immediately.
  // Using a ref avoids a state update (and re-render) in the email effect.
  const pendingDraftAnswersRef = useRef<Record<string, string>>({});

  const saveDraft = useCallback(() => {
    if (!contact.email) return;
    try {
      const key = `${STORAGE_KEY_PREFIX}${contact.email}`;
      // Never overwrite a draft that holds answers with an empty
      // answer state. A freshly opened tab (e.g. the one the email
      // confirmation link lands in) mounts with no answers yet, and
      // its autosave would otherwise erase the answers the user
      // typed in the original tab before they are restored.
      if (Object.keys(answers).length === 0) {
        const existingRaw = localStorage.getItem(key);
        if (existingRaw) {
          const existing = JSON.parse(existingRaw) as DraftData;
          if (existing.answers && Object.keys(existing.answers).length > 0) {
            return;
          }
        }
      }
      const draft: DraftData = { contact, answers, currentStep: step };
      localStorage.setItem(key, JSON.stringify(draft));
    } catch {
      // Silent fail
    }
  }, [contact, answers, step]);

  useEffect(() => {
    if (!contact.email) return;
    try {
      const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${contact.email}`);
      if (!raw) return;
      const draft: DraftData = JSON.parse(raw);
      if (draft.contact.email === contact.email) {
        // Only restore contact fields here — no setAnswers, no setStep.
        // Restoring answers via setAnswers here triggers extra re-renders that
        // interact badly with browser autocomplete and can advance the step.
        // Answers are applied later in handleNext when the user clicks Begin →.
        setContact((prev) => ({
          ...prev,
          firstName: draft.contact.firstName || prev.firstName,
          lastName: draft.contact.lastName || prev.lastName,
          phone: draft.contact.phone || prev.phone,
        }));
        pendingDraftAnswersRef.current = draft.answers || {};
      }
    } catch {
      // Corrupt draft — ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contact.email]);

  // Resume after email confirmation: the confirmation link opens a
  // new tab, where the draft answers sit in localStorage but were
  // only applied on the Begin click — and a fresh tab's autosave
  // could erase them first (Nov 28, 2026 test: answers did not
  // restore in the confirmation tab). Once the email is verified
  // and the questions are loaded, apply the saved answers directly
  // and, if the draft is complete, go straight to Review.
  const resumeAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!verifiedEmail || questionsLoading || questions.length === 0) return;
    if (resumeAppliedRef.current === verifiedEmail) return;
    resumeAppliedRef.current = verifiedEmail;
    try {
      const raw = localStorage.getItem(
        `${STORAGE_KEY_PREFIX}${verifiedEmail}`
      );
      if (!raw) return;
      const draft: DraftData = JSON.parse(raw);
      if (!draft.answers || Object.keys(draft.answers).length === 0) return;
      setContact((prev) => ({
        ...prev,
        firstName: draft.contact.firstName || prev.firstName,
        lastName: draft.contact.lastName || prev.lastName,
        phone: draft.contact.phone || prev.phone,
        email: verifiedEmail,
      }));
      setAnswers((prev) => ({ ...draft.answers, ...prev }));
      const allAnswered = questions.every(
        (q) => (draft.answers[q.id] || "").trim().length > 0
      );
      if (allAnswered) {
        setStep(questions.length + 1);
      }
    } catch {
      // Corrupt draft — ignore; the user can still answer manually.
    }
  }, [verifiedEmail, questions, questionsLoading]);

  useEffect(() => {
    if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setInterval(saveDraft, 2000);
    return () => {
      if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
    };
  }, [saveDraft]);

  useEffect(() => {
    return () => saveDraft();
  }, [saveDraft]);

  const handleContactChange = (field: keyof ContactInfo, value: string) => {
    // Live phone masking → (555) 123-4567
    const next = field === "phone" ? formatPhone(value) : value;
    setContact((prev) => ({ ...prev, [field]: next }));
  };

  const handleAnswerChange = (questionId: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const canProceedFromContact =
    contact.firstName.trim().length > 0 &&
    contact.lastName.trim().length > 0 &&
    isValidEmail(contact.email) &&
    isValidPhone(contact.phone);

  const handleNext = () => {
    if (step < totalSteps) {
      // Apply any draft answers that were loaded when the email matched —
      // batched with the step increment so they land in the same render.
      if (step === 0 && Object.keys(pendingDraftAnswersRef.current).length > 0) {
        setAnswers((prev) => ({ ...prev, ...pendingDraftAnswersRef.current }));
        pendingDraftAnswersRef.current = {};
      }
      saveDraft();
      setStep((s) => s + 1);
    }
  };

  const handlePrevious = () => {
    if (step > 0) {
      saveDraft();
      setStep((s) => s - 1);
    }
  };

  const handleSubmit = async () => {
    // Email verification gate: before anything is generated, the
    // submitter must confirm they own the email address. Answers
    // are autosaved as a draft, so nothing is lost while they
    // click the confirmation link.
    if (!emailIsVerified) {
      saveDraft();
      await requestVerificationEmail();
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      // Prepare answers array from live questions
      const answersArray = questions.map((q) => ({
        questionId: q.id,
        answer: answers[q.id] || '',
      }));

      const res = await fetch('/api/speeches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact,
          answers: answersArray,
          verificationToken,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        // Server says verification is missing/expired (e.g. token
        // aged out) — fall back into the verification flow.
        if (data.code === 'EMAIL_VERIFICATION_REQUIRED') {
          setVerificationToken(null);
          setVerifiedEmail(null);
          try {
            localStorage.removeItem(VERIFICATION_STORAGE_KEY);
          } catch {
            // Ignore storage errors
          }
          await requestVerificationEmail();
          return;
        }
        throw new Error(data.error || 'Failed to submit speech');
      }

      // Clear draft on success
      if (contact.email) {
        localStorage.removeItem(`${STORAGE_KEY_PREFIX}${contact.email}`);
      }

      setSpeechId(data.speech?.id || null);
      setSubmitComplete(true);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─── Stand By Screen (after submission) ─────────────────────────
  if (submitComplete && speechId) {
    return <StandByScreen email={contact.email} speechId={speechId} />;
  }

  // ─── Review Step ────────────────────────────────────────────────
  if (step === totalSteps) {
    return (
      <div style={pageStyle}>
        <ComposeNav />
        <ProgressBar value={100} height="2px" aria-label="Questionnaire progress" />
        <div style={mainContentStyle}>
          <div style={reviewHeaderStyle}>
            <span style={stepLabelStyle}>Review</span>
            <h1 style={reviewTitleStyle}>Review Your Answers</h1>
            <p style={reviewSubtitleStyle}>Look over your responses before submitting.</p>
          </div>
          <div style={reviewListStyle}>
            <Card>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
                <h3 style={reviewSectionTitleStyle}>Contact Information</h3>
                <button
                  onClick={() => setStep(0)}
                  style={{
                    background: 'none',
                    border: `1px solid ${colors.outlineVariant}`,
                    color: colors.primary,
                    padding: `${spacing.xs} ${spacing.md}`,
                    borderRadius: radius.full,
                    cursor: 'pointer',
                    ...typography.uiLabel,
                    letterSpacing: '0.06em',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><PenLine size={13} /> Edit</span>
                </button>
              </div>
              <div style={reviewFieldStyle}>
                <span style={reviewLabelStyle}>Name</span>
                <span style={reviewValueStyle}>{contact.firstName} {contact.lastName}</span>
              </div>
              <div style={reviewFieldStyle}>
                <span style={reviewLabelStyle}>Email</span>
                <span style={reviewValueStyle}>{contact.email}</span>
              </div>
              {contact.phone && (
                <div style={reviewFieldStyle}>
                  <span style={reviewLabelStyle}>Phone</span>
                  <span style={reviewValueStyle}>{contact.phone}</span>
                </div>
              )}
            </Card>
            {questions.map((q, idx) => (
              <Card key={q.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md, marginBottom: spacing.sm }}>
                  <p style={{ ...reviewQuestionStyle, flex: 1, margin: 0 }}>{q.question_text}</p>
                  <button
                    onClick={() => setStep(idx + 1)}
                    style={{
                      background: 'none',
                      border: `1px solid ${colors.outlineVariant}`,
                      color: colors.primary,
                      padding: `${spacing.xs} ${spacing.md}`,
                      borderRadius: radius.full,
                      cursor: 'pointer',
                      flexShrink: 0,
                      ...typography.uiLabel,
                      letterSpacing: '0.06em',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><PenLine size={13} /> Edit</span>
                  </button>
                </div>
                <p style={reviewAnswerStyle}>
                  {answers[q.id] || <em style={{ color: colors.onSurfaceVariant }}>No answer provided</em>}
                </p>
              </Card>
            ))}
          </div>
          {emailIsVerified && (
            <div style={{ color: colors.primary, marginBottom: spacing.md, textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Check size={16} /> Email confirmed — you are ready to submit.
            </div>
          )}
          {verifyPending && !emailIsVerified && (
            <Card cardStyle={{ marginBottom: spacing.md }}>
              <h3 style={{ ...reviewSectionTitleStyle, marginTop: 0 }}>Confirm your email to finish</h3>
              <p style={{ margin: 0, lineHeight: 1.5 }}>
                We sent a confirmation link to <strong>{contact.email}</strong>. Click it,
                and you will come right back here — your answers are saved. Then press
                Submit Speech and we will generate your speech.
              </p>
              {verifyError && (
                <p style={{ color: colors.error, marginBottom: 0 }}>{verifyError}</p>
              )}
              <div style={{ marginTop: spacing.md }}>
                <Button variant="secondary" onClick={requestVerificationEmail} loading={verifySending}>
                  Resend confirmation email
                </Button>
              </div>
            </Card>
          )}
          {!verifyPending && verifyError && !emailIsVerified && (
            <div style={{ color: colors.error, marginBottom: spacing.md, textAlign: 'center' }}>
              {verifyError}
            </div>
          )}
          {submitError && (
            <div style={{ color: colors.error, marginBottom: spacing.md, textAlign: 'center' }}>
              {submitError}
            </div>
          )}
          <div style={navStyle}>
            <Button variant="secondary" onClick={handlePrevious} disabled={isSubmitting}>
              <ArrowLeft size={16} /> Back
            </Button>
            <Button variant="primary" onClick={handleSubmit} loading={isSubmitting || verifySending}>
              {emailIsVerified ? 'Submit Speech' : 'Confirm Email & Submit'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ─── Contact Step (Step 0) ─────────────────────────────────────
  if (step === 0) {
    return (
      <div style={pageStyle}>
        <ComposeNav />
        <ProgressBar value={progressPercent} height="2px" aria-label="Questionnaire progress" />
        <div style={mainContentStyle}>
          <div style={questionAreaStyle}>
            <span style={stepLabelStyle}>Step 1 of {totalSteps}</span>
            <h1 style={questionTitleStyle}>Tell us about yourself</h1>
            <p style={questionSubtitleStyle}>
              We need a few details to save your progress and deliver your speech.
            </p>
            <Card cardStyle={{ marginTop: spacing.lg }}>
              <div style={contactGridStyle}>
                <div style={contactFieldStyle}>
                  <Input
                    label="First Name *"
                    placeholder="First name"
                    value={contact.firstName}
                    onChange={(e) => handleContactChange("firstName", e.target.value)}
                    required
                  />
                </div>
                <div style={contactFieldStyle}>
                  <Input
                    label="Last Name *"
                    placeholder="Last name"
                    value={contact.lastName}
                    onChange={(e) => handleContactChange("lastName", e.target.value)}
                    required
                  />
                </div>
              </div>
              <div style={{ marginTop: spacing.md }}>
                <Input
                  label="Email *"
                  type="email"
                  placeholder="you@example.com"
                  value={contact.email}
                  onChange={(e) => handleContactChange("email", e.target.value)}
                  required
                  error={contact.email.length === 0 ? false : !isValidEmail(contact.email)}
                  helperText={
                    contact.email.length > 0 && !isValidEmail(contact.email)
                      ? "Please enter a valid email address"
                      : "Required — we'll send your speech here"
                  }
                />
              </div>
              <div style={{ marginTop: spacing.md }}>
                <Input
                  label="Phone *"
                  type="tel"
                  inputMode="tel"
                  placeholder="(555) 123-4567"
                  value={contact.phone}
                  onChange={(e) => handleContactChange("phone", e.target.value)}
                  required
                  error={contact.phone.length === 0 ? false : !isValidPhone(contact.phone)}
                  helperText={
                    contact.phone.length > 0 && !isValidPhone(contact.phone)
                      ? "Please enter a valid 10-digit phone number"
                      : "Required — we'll text you when your speech is ready"
                  }
                />
              </div>
            </Card>
          </div>
          <div style={navStyle}>
            <div />
            <Button
              variant="primary"
              onClick={handleNext}
              disabled={!canProceedFromContact}
            >
              Begin <ArrowRight size={16} />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ─── Loading State ─────────────────────────────────────────────
  if (questionsLoading) {
    return (
      <div style={pageStyle}>
        <ComposeNav />
        <div style={{ ...mainContentStyle, textAlign: 'center' as const, paddingTop: spacing.xxl }}>
          <p style={{ ...typography.uiBody, color: colors.onSurfaceVariant }}>Loading questions...</p>
        </div>
      </div>
    );
  }

  // ─── Question Steps (1–N) ──────────────────────────────────────
  const questionIndex = step - 1;
  const currentQuestion = questions[questionIndex];
  const questionText = currentQuestion?.question_text ?? '';
  const currentAnswer = currentQuestion ? (answers[currentQuestion.id] || "") : "";

  return (
    <div style={pageStyle}>
      <ComposeNav />
      <ProgressBar value={progressPercent} height="2px" aria-label="Questionnaire progress" />
      <div className="compose-content" style={mainContentStyle}>
        <div style={questionAreaStyle}>
          <span style={stepLabelStyle}>
            Question {step} of {totalSteps}
          </span>
          <h1 className="compose-question-title" style={questionTitleStyle}>{questionText}</h1>
          {currentQuestion?.video_url && (
            <VideoHint videoUrl={currentQuestion.video_url} />
          )}
          <QuestionInput
            questionIndex={questionIndex}
            value={currentAnswer}
            onChange={(val) => currentQuestion && handleAnswerChange(currentQuestion.id, val)}
          />
          {currentQuestion && (
            <button
              onClick={() => setBrainstormStep(questionIndex)}
              style={{
                background: 'none',
                border: `1px solid ${colors.outlineVariant}`,
                borderRadius: radius.full,
                padding: `${spacing.xs} ${spacing.md}`,
                color: colors.secondary,
                cursor: 'pointer',
                fontFamily: `var(${typography.caption.fontFamily})`,
                fontSize: typography.caption.fontSize,
                display: 'inline-flex',
                alignItems: 'center',
                gap: spacing.xs,
                marginTop: spacing.sm,
                transition: 'border-color 0.2s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = colors.secondary; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = colors.outlineVariant; }}
            >
              <Sparkles size={14} /> Need help? Brainstorm with AI
            </button>
          )}
        </div>
        <div className="compose-nav" style={navStyle}>
          <Button variant="secondary" onClick={handlePrevious}>
            <ArrowLeft size={16} /> Previous
          </Button>
          <Button variant="primary" onClick={handleNext}>
            {step === totalSteps - 1 ? "Review" : "Next"} <ArrowRight size={16} />
          </Button>
        </div>
      </div>

      {/* Real brainstorming modal */}
      {currentQuestion && (
        <BrainstormingModal
          questionId={currentQuestion.id}
          questionText={currentQuestion.question_text}
          currentAnswer={currentAnswer}
          isOpen={brainstormStep === questionIndex}
          onUseAnswer={(text) => {
            handleAnswerChange(currentQuestion.id, text);
            setBrainstormStep(null);
          }}
          onClose={() => setBrainstormStep(null)}
        />
      )}
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────────────
const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  background: colors.surface.containerLowest,
};

const mainContentStyle: React.CSSProperties = {
  maxWidth: '720px',
  margin: '0 auto',
  padding: `${spacing.xl} ${spacing.lg} ${spacing.xxl}`,
  display: 'flex',
  flexDirection: 'column',
  gap: spacing.lg,
};

const questionAreaStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: spacing.sm,
};

const stepLabelStyle: React.CSSProperties = {
  ...typography.uiLabel,
  color: colors.outline,
  textTransform: 'uppercase' as const,
};

const questionTitleStyle: React.CSSProperties = {
  ...typography.h2,
  color: colors.onSurface,
};

const questionSubtitleStyle: React.CSSProperties = {
  ...typography.uiBody,
  color: colors.onSurfaceVariant,
  marginTop: spacing.xs,
};

const inputAreaStyle: React.CSSProperties = {
  marginTop: spacing.md,
  display: 'flex',
  flexDirection: 'column',
  gap: spacing.sm,
};

const textareaWrapperStyle: React.CSSProperties = {
  position: 'relative',
  width: '100%',
};

const textareaStyle: React.CSSProperties = {
  width: '100%',
  minHeight: '120px',
  padding: `${spacing.md}`,
  fontFamily: 'var(--font-inter)',
  fontSize: typography.uiBody.fontSize,
  lineHeight: '1.6',
  color: colors.onSurface,
  background: 'transparent',
  border: 'none',
  borderBottom: `1px solid ${colors.outlineVariant}`,
  borderRadius: 0,
  outline: 'none',
  resize: 'vertical' as const,
};

const focusLineStyle: React.CSSProperties = {
  position: 'absolute',
  bottom: 0,
  left: 0,
  width: '100%',
  height: '1px',
  background: colors.secondary,
  transform: 'scaleX(0)',
  transformOrigin: 'left',
  transition: 'transform 0.3s ease',
};

const listeningOverlayStyle: React.CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: colors.surface.containerHigh,
  border: `1px solid ${colors.primary}`,
  borderRadius: 0,
  padding: spacing.md,
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
};


const micButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: spacing.xs,
  padding: `${spacing.xs} ${spacing.sm}`,
  borderRadius: radius.DEFAULT,
  border: 'none',
  cursor: 'pointer',
  ...typography.uiLabel,
  transition: 'background-color 0.2s ease',
  alignSelf: 'flex-start',
};

const navStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginTop: spacing.lg,
};

const contactGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
  gap: spacing.md,
};

const contactFieldStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
};

const reviewHeaderStyle: React.CSSProperties = {
  textAlign: 'center' as const,
  marginBottom: spacing.lg,
};

const reviewTitleStyle: React.CSSProperties = {
  ...typography.h2,
  color: colors.onSurface,
  marginTop: spacing.sm,
};

const reviewSubtitleStyle: React.CSSProperties = {
  ...typography.uiBody,
  color: colors.onSurfaceVariant,
  marginTop: spacing.xs,
};

const reviewListStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: spacing.md,
};

const reviewSectionTitleStyle: React.CSSProperties = {
  ...typography.uiLabel,
  color: colors.outline,
  marginBottom: spacing.sm,
  textTransform: 'uppercase' as const,
};

const reviewFieldStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  padding: `${spacing.xs} 0`,
  borderBottom: `1px solid ${colors.surface.containerHigh}`,
};

const reviewLabelStyle: React.CSSProperties = {
  ...typography.uiLabel,
  color: colors.onSurfaceVariant,
};

const reviewValueStyle: React.CSSProperties = {
  ...typography.uiBody,
  color: colors.onSurface,
  textAlign: 'right' as const,
};

const reviewQuestionStyle: React.CSSProperties = {
  ...typography.uiLabel,
  color: colors.secondary,
  marginBottom: spacing.xs,
};

const reviewAnswerStyle: React.CSSProperties = {
  ...typography.uiBody,
  color: colors.onSurface,
};
