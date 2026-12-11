"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const preferenceKey = "araucana:sonido-de-avisos";
// Las páginas del panel comparten el contexto habilitado por el gesto del usuario.
let context: AudioContext | undefined;

function playChime(audio: AudioContext) {
  if (audio.state !== "running") return;
  const start = audio.currentTime;
  for (const [offset, frequency] of [[0, 660], [0.14, 880]]) {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const at = start + offset;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.065, at + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.31);
    tone.connect(volume);
    volume.connect(audio.destination);
    tone.onended = () => { tone.disconnect(); volume.disconnect(); };
    tone.start(at);
    tone.stop(at + 0.32);
  }
}

export function useBookingChime() {
  const [enabled, setEnabled] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const preference = useRef(false);

  useEffect(() => {
    function loadPreference() {
      try { preference.current = localStorage.getItem(preferenceKey) === "on"; } catch { /* Preferencia en memoria. */ }
      setEnabled(preference.current);
    }
    function unlock() {
      if (!preference.current || context?.state === "running") return;
      try {
        context ??= new AudioContext();
        void context.resume().catch(() => setUnavailable(true));
      } catch { setUnavailable(true); }
    }
    loadPreference();
    window.addEventListener("storage", loadPreference);
    document.addEventListener("click", unlock);
    document.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("storage", loadPreference);
      document.removeEventListener("click", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, []);

  function changePreference(next: boolean) {
    preference.current = next;
    setEnabled(next);
    try { localStorage.setItem(preferenceKey, next ? "on" : "off"); } catch { /* Preferencia en memoria. */ }
  }

  async function toggle() {
    setUnavailable(false);
    if (preference.current) {
      changePreference(false);
      return;
    }
    try {
      context ??= new AudioContext();
      changePreference(true);
      await context.resume();
      if (preference.current) playChime(context);
    } catch {
      changePreference(false);
      setUnavailable(true);
    }
  }

  const ring = useCallback(() => {
    if (preference.current && context) playChime(context);
  }, []);
  return { enabled, unavailable, toggle, ring };
}
