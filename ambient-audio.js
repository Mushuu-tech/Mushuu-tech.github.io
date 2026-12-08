(function () {
  'use strict';

  const STORAGE_KEY = 'jaytech_ambient_sound';
  const MASTER_VOLUME = 0.24; // Soft, cozy lo-fi study/coding volume

  // Note frequencies (Hz)
  const N = {
    C2: 65.41,  D2: 73.42,  E2: 82.41,  F2: 87.31,  G2: 98.00,  A2: 110.00, B2: 123.47,
    C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, B3: 246.94,
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00,
  };

  // 74 BPM chill lo-fi groove (16th-note grid = ~202ms, 64 steps = 4 bars)
  const STEP_MS = 202;
  const TOTAL_STEPS = 64;

  // Lush jazzy lo-fi Rhodes chord progression: Fmaj9 -> Em7 -> Dm9 -> Cmaj9
  const CHORD_EVENTS = {
    0:  [N.F3, N.A3, N.C4, N.E4, N.G4], // Bar 1: Fmaj9
    10: [N.F3, N.A3, N.C4, N.E4],       // Gentle anticipation comp
    16: [N.E3, N.G3, N.B3, N.D4, N.G4], // Bar 2: Em7
    26: [N.E3, N.G3, N.B3, N.D4],
    32: [N.D3, N.F3, N.A3, N.C4, N.E4], // Bar 3: Dm9
    42: [N.D3, N.F3, N.A3, N.C4],
    48: [N.C3, N.E3, N.G3, N.B3, N.D4], // Bar 4: Cmaj9
    58: [N.G3, N.B3, N.D4, N.E4],       // Warm turnaround
  };

  // Warm round lo-fi bass line
  const BASS_EVENTS = {
    0:  N.F2,
    10: N.F2,
    14: N.E2,
    16: N.E2,
    26: N.E2,
    30: N.D2,
    32: N.D2,
    42: N.D2,
    46: N.G2,
    48: N.C2,
    58: N.G2,
  };

  // Sparse, mellow, soulful Rhodes / pixel-bell top notes (plenty of space!)
  const MELODY_EVENTS = {
    4:  N.A4,
    7:  N.G4,
    12: N.E4,
    20: N.G4,
    24: N.B4,
    28: N.A4,
    36: N.E4,
    39: N.F4,
    44: N.G4,
    52: N.E4,
    55: N.D4,
    60: N.C4,
  };

  // Muffled lo-fi boom-bap drum pattern (per 16-step bar)
  const KICK_STEPS  = new Set([0, 7, 10]);
  const SNARE_STEPS = new Set([4, 12]);
  const HAT_STEPS   = new Set([0, 2, 4, 6, 8, 10, 12, 14]);

  let audioCtx = null;
  let masterGain = null;
  let delayInput = null;
  let noiseBuffer = null;
  let vinylSource = null;
  let stepTimer = null;
  let stepIndex = 0;

  let userWantsSound = true;
  try {
    userWantsSound = localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch (_) {
    userWantsSound = true;
  }

  let isPlaying = false;
  let waitingForGesture = false;

  const toggleBtn = document.getElementById('sound-toggle');

  function updateButtonUI() {
    if (!toggleBtn) return;
    toggleBtn.classList.toggle('is-playing', isPlaying);
    toggleBtn.classList.toggle('is-armed', !isPlaying && userWantsSound && waitingForGesture);
    toggleBtn.classList.toggle('is-muted', !userWantsSound);
    toggleBtn.setAttribute('aria-pressed', String(isPlaying));

    if (isPlaying) {
      toggleBtn.setAttribute('title', 'Lo-Fi BGM: On (Click to mute)');
      toggleBtn.setAttribute('aria-label', 'Mute lo-fi background music');
    } else if (userWantsSound && waitingForGesture) {
      toggleBtn.setAttribute('title', 'Lo-Fi BGM: Click to play');
      toggleBtn.setAttribute('aria-label', 'Play lo-fi background music');
    } else {
      toggleBtn.setAttribute('title', 'Lo-Fi BGM: Off (Click to play)');
      toggleBtn.setAttribute('aria-label', 'Enable lo-fi background music');
    }
  }

  function createNoiseBuffer(ctx, durationSec) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  // Subtle sparse vinyl dust pops (cozy warmth, ZERO loud hiss)
  function createVinylCrackleBuffer(ctx) {
    const length = ctx.sampleRate * 6;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      // Very rare micro-crackle specks
      const r = Math.random();
      if (r > 0.9994) {
        data[i] = (Math.random() * 2 - 1) * 0.22;
      } else if (r > 0.997) {
        data[i] = (Math.random() * 2 - 1) * 0.035;
      } else {
        data[i] = (Math.random() * 2 - 1) * 0.0025;
      }
    }
    return buffer;
  }

  function initAudioGraph() {
    if (audioCtx) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    audioCtx = new AudioContextClass();
    noiseBuffer = createNoiseBuffer(audioCtx, 0.4);

    // Master gain (click-free fade in/out)
    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0.0001, audioCtx.currentTime);

    // Warm cassette-tape lowpass filter for signature cozy lo-fi softness
    const tapeFilter = audioCtx.createBiquadFilter();
    tapeFilter.type = 'lowpass';
    tapeFilter.frequency.setValueAtTime(1750, audioCtx.currentTime);
    tapeFilter.Q.setValueAtTime(0.55, audioCtx.currentTime);

    masterGain.connect(tapeFilter);
    tapeFilter.connect(audioCtx.destination);

    // Dreamy tape echo on chords & melody
    delayInput = audioCtx.createGain();
    delayInput.gain.setValueAtTime(0.24, audioCtx.currentTime);

    const delayNode = audioCtx.createDelay(1.0);
    delayNode.delayTime.setValueAtTime((STEP_MS * 3) / 1000, audioCtx.currentTime);

    const delayFilter = audioCtx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.setValueAtTime(1100, audioCtx.currentTime);

    const delayFeedback = audioCtx.createGain();
    delayFeedback.gain.setValueAtTime(0.28, audioCtx.currentTime);

    delayInput.connect(delayNode);
    delayNode.connect(delayFilter);
    delayFilter.connect(masterGain);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(delayNode);

    // Whisper-quiet vinyl dust warmth
    vinylSource = audioCtx.createBufferSource();
    vinylSource.buffer = createVinylCrackleBuffer(audioCtx);
    vinylSource.loop = true;

    const vinylFilter = audioCtx.createBiquadFilter();
    vinylFilter.type = 'bandpass';
    vinylFilter.frequency.setValueAtTime(1400, audioCtx.currentTime);
    vinylFilter.Q.setValueAtTime(0.8, audioCtx.currentTime);

    const vinylGain = audioCtx.createGain();
    vinylGain.gain.setValueAtTime(0.06, audioCtx.currentTime);

    vinylSource.connect(vinylFilter);
    vinylFilter.connect(vinylGain);
    vinylGain.connect(masterGain);
    vinylSource.start();
  }

  // Warm lo-fi Rhodes electric piano note with subtle tape pitch drift
  function playRhodesNote(freq, startTime, duration, volume, sendToDelay) {
    const drift = (Math.random() - 0.5) * 7; // Organic tape imperfection (+/- 3.5 cents)

    const bodyOsc = audioCtx.createOscillator();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(freq, startTime);
    bodyOsc.detune.setValueAtTime(drift, startTime);

    // Subtle warm tine harmonic (electric piano bell warmth)
    const tineOsc = audioCtx.createOscillator();
    tineOsc.type = 'triangle';
    tineOsc.frequency.setValueAtTime(freq * 2, startTime);
    tineOsc.detune.setValueAtTime(drift + 2, startTime);

    const tineEnv = audioCtx.createGain();
    tineEnv.gain.setValueAtTime(0.0001, startTime);
    tineEnv.gain.linearRampToValueAtTime(volume * 0.16, startTime + 0.015);
    tineEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.35);

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, startTime);

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + 0.03);
    env.gain.exponentialRampToValueAtTime(volume * 0.52, startTime + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    bodyOsc.connect(filter);
    tineOsc.connect(tineEnv);
    tineEnv.connect(filter);
    filter.connect(env);
    env.connect(masterGain);

    if (sendToDelay && delayInput) {
      env.connect(delayInput);
    }

    bodyOsc.start(startTime);
    tineOsc.start(startTime);
    bodyOsc.stop(startTime + duration + 0.06);
    tineOsc.stop(startTime + duration + 0.06);
  }

  // Strummed lo-fi Rhodes chord
  function playChord(notes, startTime, isSoftComp) {
    const dur = isSoftComp ? 1.15 : 2.35;
    const vol = isSoftComp ? 0.055 : 0.085;
    notes.forEach((freq, idx) => {
      // Gentle rolled strum like fingers on an electric piano
      const strumOffset = idx * 0.022;
      playRhodesNote(freq, startTime + strumOffset, dur, vol, idx >= 2);
    });
  }

  // Warm round lo-fi bass
  function playBass(freq, startTime) {
    const osc = audioCtx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    const warmOsc = audioCtx.createOscillator();
    warmOsc.type = 'triangle';
    warmOsc.frequency.setValueAtTime(freq, startTime);

    const warmMix = audioCtx.createGain();
    warmMix.gain.setValueAtTime(0.22, startTime);

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, startTime);

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.24, startTime + 0.025);
    env.gain.exponentialRampToValueAtTime(0.11, startTime + 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 1.45);

    osc.connect(filter);
    warmOsc.connect(warmMix);
    warmMix.connect(filter);
    filter.connect(env);
    env.connect(masterGain);

    osc.start(startTime);
    warmOsc.start(startTime);
    osc.stop(startTime + 1.5);
    warmOsc.stop(startTime + 1.5);
  }

  // Soft muffled lo-fi kick drum
  function playKick(startTime) {
    const osc = audioCtx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.09);

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(170, startTime);

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.26, startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);

    osc.connect(filter);
    filter.connect(env);
    env.connect(masterGain);

    osc.start(startTime);
    osc.stop(startTime + 0.26);
  }

  // Soft dusty brushed lo-fi snare / rim
  function playSnare(startTime) {
    if (!noiseBuffer) return;

    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920, startTime);
    filter.Q.setValueAtTime(1.1, startTime);

    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(0.085, startTime + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.14);

    src.connect(filter);
    filter.connect(env);
    env.connect(masterGain);

    src.start(startTime);
    src.stop(startTime + 0.16);

    // Tiny warm woody body
    const rim = audioCtx.createOscillator();
    rim.type = 'triangle';
    rim.frequency.setValueAtTime(195, startTime);
    rim.frequency.exponentialRampToValueAtTime(110, startTime + 0.05);

    const rimEnv = audioCtx.createGain();
    rimEnv.gain.setValueAtTime(0.0001, startTime);
    rimEnv.gain.linearRampToValueAtTime(0.06, startTime + 0.004);
    rimEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.065);

    rim.connect(rimEnv);
    rimEnv.connect(masterGain);

    rim.start(startTime);
    rim.stop(startTime + 0.08);
  }

  // Whisper-soft muffled lo-fi hi-hat
  function playHat(startTime, isOffBeat) {
    if (!noiseBuffer) return;

    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;

    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3200, startTime);

    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5200, startTime);

    const env = audioCtx.createGain();
    const peak = isOffBeat ? 0.022 : 0.036;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(env);
    env.connect(masterGain);

    src.start(startTime);
    src.stop(startTime + 0.07);
  }

  function tickSequencer() {
    if (!audioCtx || !isPlaying || document.hidden) return;

    // Subtle laid-back lo-fi swing on odd 16th steps (~22ms delay)
    const swingSec = (stepIndex % 2 === 1) ? 0.022 : 0;
    const now = audioCtx.currentTime + 0.025 + swingSec;
    const barStep = stepIndex % 16;

    // Chords
    if (CHORD_EVENTS[stepIndex]) {
      const isSoftComp = barStep === 10;
      playChord(CHORD_EVENTS[stepIndex], now, isSoftComp);
    }

    // Bass
    if (BASS_EVENTS[stepIndex]) {
      playBass(BASS_EVENTS[stepIndex], now);
    }

    // Sparse mellow Rhodes melody
    if (MELODY_EVENTS[stepIndex]) {
      playRhodesNote(MELODY_EVENTS[stepIndex], now + 0.01, 1.35, 0.095, true);
    }

    // Gentle lo-fi boom-bap beat
    if (KICK_STEPS.has(barStep)) playKick(now);
    if (SNARE_STEPS.has(barStep)) playSnare(now + 0.008); // Slightly laid-back snare pocket
    if (HAT_STEPS.has(barStep)) playHat(now, barStep % 4 !== 0);

    stepIndex = (stepIndex + 1) % TOTAL_STEPS;
  }

  function startSequencer() {
    if (stepTimer) clearInterval(stepTimer);
    tickSequencer();
    stepTimer = setInterval(tickSequencer, STEP_MS);
  }

  function stopSequencer() {
    if (stepTimer) {
      clearInterval(stepTimer);
      stepTimer = null;
    }
  }

  async function fadeInSound() {
    initAudioGraph();
    if (!audioCtx || !masterGain) return false;

    try {
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
    } catch (_) {
      return false;
    }

    if (audioCtx.state !== 'running') {
      return false;
    }

    const now = audioCtx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(Math.max(masterGain.gain.value, 0.0001), now);
    masterGain.gain.linearRampToValueAtTime(MASTER_VOLUME, now + 0.9);

    isPlaying = true;
    waitingForGesture = false;
    startSequencer();
    updateButtonUI();
    return true;
  }

  function fadeOutSound(suspendAfter) {
    isPlaying = false;
    stopSequencer();
    if (audioCtx && masterGain) {
      const now = audioCtx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(masterGain.gain.value, now);
      masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.35);
      if (suspendAfter) {
        setTimeout(() => {
          if (!isPlaying && audioCtx && audioCtx.state === 'running') {
            audioCtx.suspend().catch(() => {});
          }
        }, 420);
      }
    }
    updateButtonUI();
  }

  function removeGestureListeners() {
    window.removeEventListener('pointerdown', handleFirstGesture, true);
    window.removeEventListener('keydown', handleFirstGesture, true);
  }

  async function handleFirstGesture(e) {
    if (toggleBtn && toggleBtn.contains(e.target)) {
      removeGestureListeners();
      return;
    }
    removeGestureListeners();
    if (!userWantsSound || isPlaying) return;
    await fadeInSound();
  }

  function armAutoStart() {
    if (!userWantsSound) {
      updateButtonUI();
      return;
    }

    fadeInSound().then((started) => {
      if (!started && userWantsSound) {
        waitingForGesture = true;
        updateButtonUI();
        window.addEventListener('pointerdown', handleFirstGesture, true);
        window.addEventListener('keydown', handleFirstGesture, true);
      }
    });
  }

  if (toggleBtn) {
    toggleBtn.addEventListener('click', async () => {
      removeGestureListeners();
      if (isPlaying) {
        userWantsSound = false;
        waitingForGesture = false;
        try { localStorage.setItem(STORAGE_KEY, 'off'); } catch (_) {}
        fadeOutSound(true);
      } else {
        userWantsSound = true;
        try { localStorage.setItem(STORAGE_KEY, 'on'); } catch (_) {}
        await fadeInSound();
      }
    });
  }

  // Respectfully pause when switching tabs and resume when returning
  document.addEventListener('visibilitychange', () => {
    if (!audioCtx || !masterGain || !userWantsSound) return;
    if (document.hidden && isPlaying) {
      stopSequencer();
      const now = audioCtx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(masterGain.gain.value, now);
      masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
    } else if (!document.hidden && isPlaying) {
      const now = audioCtx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(masterGain.gain.value, 0.0001), now);
      masterGain.gain.linearRampToValueAtTime(MASTER_VOLUME, now + 0.7);
      startSequencer();
    }
  });

  updateButtonUI();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', armAutoStart, { once: true });
  } else {
    armAutoStart();
  }
})();
