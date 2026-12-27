import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Music, Play, Square, Volume2 } from 'lucide-react';

// Tonos cromáticos y frecuencias base (octava 3) para el pad cálido de adoración
const PAD_KEYS = [
  { id: 'C', label: 'C', freq: 130.81 },
  { id: 'Db', label: 'Db', freq: 138.59 },
  { id: 'D', label: 'D', freq: 146.83 },
  { id: 'Eb', label: 'Eb', freq: 155.56 },
  { id: 'E', label: 'E', freq: 164.81 },
  { id: 'F', label: 'F', freq: 174.61 },
  { id: 'F#', label: 'F#', freq: 185.0 },
  { id: 'G', label: 'G', freq: 196.0 },
  { id: 'Ab', label: 'Ab', freq: 207.65 },
  { id: 'A', label: 'A', freq: 220.0 },
  { id: 'Bb', label: 'Bb', freq: 233.08 },
  { id: 'B', label: 'B', freq: 246.94 },
];

// Crea una voz de pad cálido (tónica + quinta + octava filtradas) con crossfade suave
function createPadVoice(ctx, masterGain, baseFreq, timersSet) {
  const voiceGain = ctx.createGain();
  voiceGain.gain.setValueAtTime(0.0001, ctx.currentTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(520, ctx.currentTime);
  filter.Q.setValueAtTime(0.7, ctx.currentTime);

  const ratios = [
    { mult: 0.5, type: 'sine', gain: 0.45, detune: 0 },
    { mult: 1.0, type: 'triangle', gain: 0.30, detune: -4 },
    { mult: 1.0, type: 'sawtooth', gain: 0.14, detune: 4 },
    { mult: 1.498, type: 'sine', gain: 0.22, detune: 2 }, // quinta justa
    { mult: 2.0, type: 'sine', gain: 0.16, detune: -2 }, // octava
  ];

  const oscs = ratios.map((r) => {
    const osc = ctx.createOscillator();
    osc.type = r.type;
    osc.frequency.setValueAtTime(baseFreq * r.mult, ctx.currentTime);
    osc.detune.setValueAtTime(r.detune, ctx.currentTime);
    const g = ctx.createGain();
    g.gain.setValueAtTime(r.gain, ctx.currentTime);
    osc.connect(g);
    g.connect(filter);
    osc.start();
    return { osc, gain: g };
  });

  filter.connect(voiceGain);
  voiceGain.connect(masterGain);

  return {
    fadeIn(duration = 1.6) {
      const now = ctx.currentTime;
      voiceGain.gain.cancelScheduledValues(now);
      voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
      voiceGain.gain.exponentialRampToValueAtTime(0.28, now + duration);
    },
    fadeOutAndStop(duration = 1.6) {
      const now = ctx.currentTime;
      voiceGain.gain.cancelScheduledValues(now);
      voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      const tid = window.setTimeout(() => {
        timersSet?.delete(tid);
        oscs.forEach(({ osc, gain }) => {
          try { osc.stop(); osc.disconnect(); gain.disconnect(); } catch { /* ignore */ }
        });
        try { filter.disconnect(); voiceGain.disconnect(); } catch { /* ignore */ }
      }, Math.ceil((duration + 0.25) * 1000));
      timersSet?.add(tid);
    },
  };
}

export default function WorshipPadPlayer() {
  const [selectedKey, setSelectedKey] = useState('G');
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.55);

  const ctxRef = useRef(null);
  const masterRef = useRef(null);
  const voiceRef = useRef(null);
  const timersRef = useRef(new Set());

  const ensureAudio = useCallback(async () => {
    if (!ctxRef.current) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.setValueAtTime(volume, ctx.currentTime);
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(-6, ctx.currentTime);
      limiter.knee.setValueAtTime(12, ctx.currentTime);
      limiter.ratio.setValueAtTime(8, ctx.currentTime);
      master.connect(limiter);
      limiter.connect(ctx.destination);
      ctxRef.current = ctx;
      masterRef.current = master;
    }
    if (ctxRef.current.state === 'suspended') {
      try {
        await ctxRef.current.resume();
      } catch {
        return null;
      }
    }
    if (ctxRef.current.state !== 'running') return null;
    return { ctx: ctxRef.current, master: masterRef.current };
  }, [volume]);

  useEffect(() => {
    if (masterRef.current && ctxRef.current) {
      const now = ctxRef.current.currentTime;
      masterRef.current.gain.setTargetAtTime(volume, now, 0.08);
    }
  }, [volume]);

  const stopPad = useCallback(() => {
    if (voiceRef.current) {
      voiceRef.current.fadeOutAndStop(1.2);
      voiceRef.current = null;
    }
    setPlaying(false);
  }, []);

  const startKey = useCallback(async (keyId) => {
    const target = PAD_KEYS.find((k) => k.id === keyId) || PAD_KEYS[0];
    const audio = await ensureAudio();
    if (!audio) return;
    if (voiceRef.current) {
      voiceRef.current.fadeOutAndStop(1.6);
    }
    const voice = createPadVoice(audio.ctx, audio.master, target.freq, timersRef.current);
    voice.fadeIn(1.6);
    voiceRef.current = voice;
    setSelectedKey(target.id);
    setPlaying(true);
  }, [ensureAudio]);

  const handleKeyClick = (keyId) => {
    if (playing && selectedKey === keyId) {
      stopPad();
      return;
    }
    if (playing) {
      startKey(keyId); // crossfade automático al nuevo tono
    } else {
      setSelectedKey(keyId);
    }
  };

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      if (voiceRef.current) {
        try { voiceRef.current.fadeOutAndStop(0.2); } catch { /* ignore */ }
      }
      timers.forEach((tid) => window.clearTimeout(tid));
      timers.clear();
      if (ctxRef.current) {
        try { ctxRef.current.close().catch(() => {}); } catch { /* ignore */ }
      }
    };
  }, []);

  return (
    <div className="bg-zinc-900/60 border border-indigo-500/25 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-200 flex items-center gap-2">
            <Music size={14} className="text-indigo-400" />
            Texturas · Pads de Adoración
          </h3>
          <p className="text-[10px] text-zinc-400 mt-0.5">
            100% offline · cruce suave (crossfade) al cambiar de tono
          </p>
        </div>
        <button
          type="button"
          onClick={() => (playing ? stopPad() : startKey(selectedKey))}
          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 transition shrink-0 ${
            playing
              ? 'bg-red-600/80 hover:bg-red-500 text-white'
              : 'bg-indigo-600 hover:bg-indigo-500 text-white'
          }`}
        >
          {playing ? <><Square size={11} /> Detener</> : <><Play size={11} /> {selectedKey}</>}
        </button>
      </div>

      <div className="grid grid-cols-6 gap-1.5">
        {PAD_KEYS.map((k) => {
          const active = selectedKey === k.id;
          return (
            <button
              key={k.id}
              type="button"
              onClick={() => handleKeyClick(k.id)}
              className={`h-8 rounded-lg text-[11px] font-bold transition ${
                active && playing
                  ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-900/40 ring-1 ring-indigo-300'
                  : active
                  ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/50'
                  : 'bg-zinc-950/70 text-zinc-400 hover:text-white hover:bg-zinc-800 border border-white/[0.06]'
              }`}
            >
              {k.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2.5 pt-1">
        <Volume2 size={13} className="text-zinc-400 shrink-0" />
        <input
          type="range"
          min="0"
          max="1"
          step="0.02"
          value={volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          aria-label="Volumen del pad de adoración"
          className="flex-1 accent-indigo-500 h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
        />
        <span className="text-[10px] font-mono text-zinc-400 w-9 text-right">
          {Math.round(volume * 100)}%
        </span>
      </div>
    </div>
  );
}
