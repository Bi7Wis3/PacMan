/*
 * PM.audio - fully synthesized sound effects and procedural chiptune music.
 *
 * Everything is generated live with the Web Audio API (oscillators, gain envelopes, a white-noise buffer and
 * biquad filters). No audio files. Every public method is wrapped so that no exception can ever escape; before
 * init() (or in browsers without Web Audio) every call is a silent no-op.
 *
 * Signal chain:
 *     sfx voices   -> sfxGain (1.0)   \
 *                                       -> master (0.25) -> DynamicsCompressor -> destination
 *     music voices -> session -> musicGain (0.35) /
 *
 * Music uses a classic look-ahead scheduler: a 25 ms setInterval schedules notes up to 100 ms ahead on the
 * AudioContext clock, so timing stays tight even when the main thread is busy.
 */
(function () {
    'use strict';
    const PM = (window.PM = window.PM || {});

    // ---------------------------------------------------------------- constants
    const MASTER_VOLUME = 0.25;
    const MUSIC_VOLUME = 0.35;
    const SFX_VOLUME = 1.0;
    const SILENT = 0.0001;          // exponential ramps need a strictly positive target
    const LOOKAHEAD = 0.1;          // seconds of music scheduled ahead of currentTime
    const TICK_MS = 25;             // scheduler interval
    const MAX_TEMPO_BOOST = 0.25;   // setIntensity(1) -> +25% tempo

    // ---------------------------------------------------------------- state
    let ctx = null;
    let master = null;
    let compressor = null;
    let musicGain = null;
    let sfxGain = null;
    let noiseBuffer = null;
    let muted = false;
    let chompToggle = false;
    const pulseWaves = {};          // duty -> PeriodicWave (cached)

    // ---------------------------------------------------------------- small helpers
    function isNum(x) {
        return typeof x === 'number' && isFinite(x);
    }

    function clamp(x, lo, hi) {
        return x < lo ? lo : x > hi ? hi : x;
    }

    function safeFreq(f) {
        return isNum(f) ? clamp(f, 20, 20000) : 440;
    }

    function safeLevel(v) {
        return isNum(v) && v > SILENT ? v : SILENT;
    }

    function midiToFreq(m) {
        return 440 * Math.pow(2, (m - 69) / 12);
    }

    function ready() {
        return !!(ctx && master);
    }

    function now() {
        return ctx ? ctx.currentTime : 0;
    }

    function tryResume() {
        try {
            if (ctx && ctx.state !== 'running' && ctx.state !== 'closed' && typeof ctx.resume === 'function') {
                const p = ctx.resume();
                if (p && typeof p.catch === 'function') p.catch(function () { /* needs a gesture; ignore */ });
            }
        } catch (e) { /* ignore */ }
    }

    // Smoothly move an AudioParam to a target (linear, so 0 is allowed) without clicks.
    function glideParam(param, target, time, duration) {
        try {
            const current = isNum(param.value) ? param.value : target;
            param.cancelScheduledValues(time);
            param.setValueAtTime(current, time);
            param.linearRampToValueAtTime(target, time + duration);
        } catch (e) { /* ignore */ }
    }

    function stopSource(src, when) {
        try { src.stop(when); } catch (e) { /* already stopped */ }
    }

    // Band-limited pulse wave via Fourier series, giving the NES-style 12.5% / 25% duty timbres.
    function pulseWave(duty) {
        if (pulseWaves[duty] !== undefined) return pulseWaves[duty];
        let wave = null;
        try {
            if (ctx && typeof ctx.createPeriodicWave === 'function') {
                const n = 32;
                const real = new Float32Array(n);
                const imag = new Float32Array(n);
                for (let k = 1; k < n; k++) {
                    real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
                }
                wave = ctx.createPeriodicWave(real, imag);
            }
        } catch (e) {
            wave = null;
        }
        pulseWaves[duty] = wave;
        return wave;
    }

    // Create an oscillator. type: 'sine' | 'triangle' | 'square' | 'sawtooth' | 'pulse25' | 'pulse12'
    function makeOsc(type, freq, t) {
        const osc = ctx.createOscillator();
        let wave = null;
        if (type === 'pulse25') wave = pulseWave(0.25);
        else if (type === 'pulse12') wave = pulseWave(0.125);
        if (wave && typeof osc.setPeriodicWave === 'function') {
            osc.setPeriodicWave(wave);
        } else {
            osc.type = (type === 'pulse25' || type === 'pulse12') ? 'square' : type;
        }
        osc.frequency.setValueAtTime(safeFreq(freq), t);
        return osc;
    }

    /*
     * Play one enveloped tone. Options:
     *   t, dur          start time and length (seconds) of the note body
     *   freq, to        start frequency and optional glide target
     *   glide           'exp' (default) or 'lin'
     *   type            oscillator type (see makeOsc)
     *   vol             peak gain
     *   a, rel          attack and release times
     *   sus             level (fraction of vol) reached at the end of the body (default 0.6)
     *   vib             { rate, depth } vibrato in Hz / fraction of freq
     *   filter          { type, freq, q } optional per-voice biquad
     *   dest            destination node (default sfxGain)
     * Returns { osc, lfo, end } so music can track voices.
     */
    function tone(o) {
        const t = isNum(o.t) ? Math.max(o.t, now()) : now();
        const dur = isNum(o.dur) ? Math.max(0.01, o.dur) : 0.1;
        const a = isNum(o.a) ? Math.max(0.002, o.a) : 0.005;
        const rel = isNum(o.rel) ? Math.max(0.01, o.rel) : 0.04;
        const vol = safeLevel(o.vol === undefined ? 0.2 : o.vol);
        const sus = isNum(o.sus) ? clamp(o.sus, 0.01, 1) : 0.6;
        const freq = safeFreq(o.freq);
        const end = t + dur + rel;

        const osc = makeOsc(o.type || 'square', freq, t);
        if (o.to !== undefined && isNum(o.to)) {
            if (o.glide === 'lin') osc.frequency.linearRampToValueAtTime(safeFreq(o.to), t + dur);
            else osc.frequency.exponentialRampToValueAtTime(safeFreq(o.to), t + dur);
        }

        const g = ctx.createGain();
        g.gain.setValueAtTime(SILENT, t);
        g.gain.linearRampToValueAtTime(vol, t + a);
        g.gain.exponentialRampToValueAtTime(safeLevel(vol * sus), t + Math.max(a + 0.005, dur));
        g.gain.exponentialRampToValueAtTime(SILENT, end);

        let lfo = null;
        if (o.vib && isNum(o.vib.rate) && isNum(o.vib.depth)) {
            lfo = ctx.createOscillator();
            lfo.type = 'sine';
            lfo.frequency.setValueAtTime(safeFreq(o.vib.rate), t);
            const depth = ctx.createGain();
            depth.gain.setValueAtTime(freq * o.vib.depth, t);
            lfo.connect(depth);
            depth.connect(osc.frequency);
            lfo.start(t);
            lfo.stop(end + 0.02);
        }

        let head = osc;
        if (o.filter) {
            const f = ctx.createBiquadFilter();
            f.type = o.filter.type || 'lowpass';
            f.frequency.setValueAtTime(safeFreq(o.filter.freq || 2000), t);
            f.Q.setValueAtTime(isNum(o.filter.q) ? o.filter.q : 0.7, t);
            osc.connect(f);
            head = f;
        }
        head.connect(g);
        g.connect(o.dest || sfxGain);
        osc.start(t);
        osc.stop(end + 0.02);
        return { osc: osc, lfo: lfo, end: end };
    }

    // Filtered white-noise burst (hats, pops, sparkle).
    function noise(o) {
        const t = isNum(o.t) ? Math.max(o.t, now()) : now();
        const dur = isNum(o.dur) ? Math.max(0.005, o.dur) : 0.05;
        const vol = safeLevel(o.vol === undefined ? 0.1 : o.vol);
        const end = t + dur;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        let head = src;
        if (o.filter) {
            const f = ctx.createBiquadFilter();
            f.type = o.filter.type || 'highpass';
            f.frequency.setValueAtTime(safeFreq(o.filter.freq || 6000), t);
            f.Q.setValueAtTime(isNum(o.filter.q) ? o.filter.q : 0.7, t);
            src.connect(f);
            head = f;
        }
        const g = ctx.createGain();
        g.gain.setValueAtTime(SILENT, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.002);
        g.gain.exponentialRampToValueAtTime(SILENT, end);
        head.connect(g);
        g.connect(o.dest || sfxGain);
        // Random offset into the buffer so consecutive hits do not sound identical.
        const offset = Math.random() * 0.5;
        src.start(t, offset);
        src.stop(end + 0.02);
        return { osc: src, lfo: null, end: end };
    }

    // Play a list of [midi, lengthInBeats] notes back to back.
    function sequence(notes, t0, beat, opts) {
        let t = t0;
        for (let i = 0; i < notes.length; i++) {
            const n = notes[i];
            const len = n[1] * beat;
            if (n[0] !== null) {
                tone(Object.assign({}, opts, {
                    t: t,
                    dur: len * (opts.gate || 0.85),
                    freq: midiToFreq(n[0])
                }));
            }
            t += len;
        }
        return t;
    }

    // ---------------------------------------------------------------- sound effects
    const SFX = {
        // Classic "waka-waka": alternating falling and rising buzz.
        chomp: function (t) {
            chompToggle = !chompToggle;
            const hi = 520, lo = 250;
            tone({
                t: t, dur: 0.085, freq: chompToggle ? hi : lo, to: chompToggle ? lo : hi,
                type: 'square', vol: 0.16, a: 0.004, rel: 0.02, sus: 0.7,
                filter: { type: 'lowpass', freq: 1700, q: 1 }
            });
        },

        // Power pellet: rising, wobbling sweep with a triangle shadow an octave down.
        power: function (t) {
            tone({ t: t, dur: 0.45, freq: 220, to: 990, type: 'pulse25', vol: 0.2, sus: 0.8, rel: 0.08,
                vib: { rate: 16, depth: 0.04 } });
            tone({ t: t, dur: 0.45, freq: 110, to: 495, type: 'triangle', vol: 0.25, sus: 0.8, rel: 0.08 });
        },

        // Ghost eaten: fast upward arpeggio of blips over a quick sweep.
        eatGhost: function (t) {
            let f = 392;
            for (let i = 0; i < 8; i++) {
                tone({ t: t + i * 0.032, dur: 0.028, freq: f, type: 'pulse12', vol: 0.18, rel: 0.02, sus: 0.8 });
                f *= 1.2;
            }
            tone({ t: t, dur: 0.26, freq: 300, to: 1600, type: 'triangle', vol: 0.2, sus: 0.7, rel: 0.05 });
        },

        // Death: descending wobbling sweep, then two little pops.
        death: function (t) {
            tone({ t: t, dur: 1.15, freq: 880, to: 98, type: 'square', vol: 0.13, sus: 0.5, a: 0.01, rel: 0.06,
                vib: { rate: 11, depth: 0.06 }, filter: { type: 'lowpass', freq: 2400, q: 1 } });
            tone({ t: t, dur: 1.15, freq: 440, to: 49, type: 'triangle', vol: 0.22, sus: 0.5, a: 0.01, rel: 0.06,
                vib: { rate: 11, depth: 0.06 } });
            const pops = [1.24, 1.4];
            for (let i = 0; i < pops.length; i++) {
                const pt = t + pops[i];
                tone({ t: pt, dur: 0.08, freq: 330 - i * 90, to: 55, type: 'sine', vol: 0.35, sus: 0.3, rel: 0.03 });
                noise({ t: pt, dur: 0.06, vol: 0.12, filter: { type: 'lowpass', freq: 1800 } });
            }
        },

        // Fruit: bright two-note bell chime.
        fruit: function (t) {
            const notes = [1318.5, 1760];
            for (let i = 0; i < notes.length; i++) {
                const nt = t + i * 0.09;
                tone({ t: nt, dur: 0.22, freq: notes[i], type: 'triangle', vol: 0.28, sus: 0.25, a: 0.003, rel: 0.15 });
                tone({ t: nt, dur: 0.12, freq: notes[i] * 2, type: 'sine', vol: 0.08, sus: 0.2, a: 0.003, rel: 0.1 });
            }
        },

        // Level start: original ~2 s fanfare (C major, I - V - IV - V - I feel).
        levelStart: function (t) {
            const beat = 0.125; // eighth notes at 120 bpm
            sequence([[72, 1], [76, 1], [79, 1], [84, 2], [83, 1], [79, 1], [81, 1], [77, 1], [74, 1], [77, 1],
                [79, 2], [84, 3]], t, beat, { type: 'pulse25', vol: 0.18, sus: 0.7, rel: 0.05, gate: 0.85 });
            sequence([[67, 2], [64, 2], [67, 2], [71, 2], [69, 2], [65, 2], [71, 2], [76, 2]], t, beat,
                { type: 'pulse12', vol: 0.07, sus: 0.6, rel: 0.04, gate: 0.6 });
            sequence([[48, 2], [55, 2], [43, 2], [55, 2], [41, 2], [53, 2], [43, 2], [48, 2]], t, beat,
                { type: 'triangle', vol: 0.32, sus: 0.7, rel: 0.04, gate: 0.8 });
            for (let i = 0; i < 8; i++) {
                noise({ t: t + i * beat * 2, dur: 0.03, vol: i % 2 ? 0.05 : 0.08, filter: { type: 'highpass', freq: 7000 } });
            }
        },

        // Level clear: cheerful ascending run that lands on a bright chord.
        levelClear: function (t) {
            const run = [72, 74, 76, 79, 81, 84, 86, 88, 91, 96];
            for (let i = 0; i < run.length; i++) {
                tone({ t: t + i * 0.055, dur: 0.05, freq: midiToFreq(run[i]), type: 'pulse25', vol: 0.15, sus: 0.8, rel: 0.03 });
            }
            const ct = t + run.length * 0.055 + 0.03;
            const chord = [72, 76, 79, 84];
            for (let j = 0; j < chord.length; j++) {
                tone({ t: ct, dur: 0.55, freq: midiToFreq(chord[j]), type: j === 0 ? 'triangle' : 'pulse12',
                    vol: j === 0 ? 0.3 : 0.07, sus: 0.4, a: 0.01, rel: 0.25 });
            }
            noise({ t: ct, dur: 0.25, vol: 0.05, filter: { type: 'highpass', freq: 9000 } });
        },

        // Game over: sad descending phrase, last note bends down with vibrato.
        gameOver: function (t) {
            const notes = [67, 66, 65];
            for (let i = 0; i < notes.length; i++) {
                const nt = t + i * 0.38;
                const f = midiToFreq(notes[i]);
                tone({ t: nt, dur: 0.32, freq: f, to: f * 0.97, type: 'pulse25', vol: 0.16, sus: 0.6, a: 0.01, rel: 0.05 });
                tone({ t: nt, dur: 0.32, freq: f / 2, to: f / 2 * 0.97, type: 'triangle', vol: 0.25, sus: 0.6, a: 0.01, rel: 0.05 });
            }
            const lt = t + 3 * 0.38;
            const lf = midiToFreq(64);
            tone({ t: lt, dur: 1.0, freq: lf, to: lf * 0.94, type: 'pulse25', vol: 0.16, sus: 0.4, a: 0.01, rel: 0.2,
                vib: { rate: 5.5, depth: 0.015 } });
            tone({ t: lt, dur: 1.0, freq: lf / 2, to: lf / 2 * 0.94, type: 'triangle', vol: 0.26, sus: 0.4, a: 0.01, rel: 0.2,
                vib: { rate: 5.5, depth: 0.015 } });
        },

        // Extra life: sparkling rising triplets, twice, then a high ding.
        extraLife: function (t) {
            const notes = [76, 79, 84, 79, 84, 88];
            for (let i = 0; i < notes.length; i++) {
                tone({ t: t + i * 0.07, dur: 0.06, freq: midiToFreq(notes[i]), type: 'pulse12', vol: 0.16, sus: 0.7, rel: 0.03 });
            }
            tone({ t: t + 6 * 0.07, dur: 0.3, freq: midiToFreq(91), type: 'triangle', vol: 0.3, sus: 0.3, rel: 0.2 });
        },

        // UI confirm: quick two-note blip.
        select: function (t) {
            tone({ t: t, dur: 0.04, freq: 660, type: 'pulse25', vol: 0.14, sus: 0.8, rel: 0.02 });
            tone({ t: t + 0.05, dur: 0.06, freq: 990, type: 'pulse25', vol: 0.14, sus: 0.6, rel: 0.03 });
        },

        // UI focus move: tiny soft tick.
        move: function (t) {
            tone({ t: t, dur: 0.018, freq: 1400, type: 'triangle', vol: 0.1, sus: 0.5, a: 0.002, rel: 0.015 });
        }
    };

    // ---------------------------------------------------------------- music data
    /*
     * Six original songs. Melodies are written as scale degrees (0 = tonic of the song's mode, 7 = octave up,
     * negatives below). Tokens per 16-step bar: number = new note, '_' = hold previous, '.' = rest.
     * Each song has 8 lead bars over a 4-chord loop (played twice); chords are scale-degree roots of diatonic
     * triads. Bass tokens: r = root, t = third, f = fifth, o = octave. harm = chord-tone index per step (0..3).
     */
    const SCALES = {
        aeolian: [0, 2, 3, 5, 7, 8, 10],
        dorian: [0, 2, 3, 5, 7, 9, 10],
        phrygian: [0, 1, 3, 5, 7, 8, 10],
        harmonic: [0, 2, 3, 5, 7, 8, 11]
    };

    const _ = null;
    const SONG_DATA = [
        { // 0 - A minor, bouncy
            root: 69, scale: 'aeolian', bpm: 128, chords: [0, 5, 3, 4],
            lead: [
                '4 _ 2 0 2 _ 4 _ 7 _ _ 4 6 _ 7 _',
                '9 _ 7 _ 5 _ 7 9 7 _ 5 _ 4 _ . .',
                '3 _ 5 _ 7 _ 5 3 2 _ 3 _ 5 _ 7 _',
                '8 _ _ _ 6 _ 4 _ 6 _ 8 _ 11 _ _ _',
                '7 _ 9 _ 11 _ 9 7 6 _ 7 _ 4 _ _ _',
                '7 _ 5 _ 9 _ _ 7 5 _ 4 _ 2 _ 0 _',
                '3 _ 3 5 7 _ 3 _ 10 _ 9 _ 7 _ 5 _',
                '4 _ 6 _ 8 _ 6 _ 4 _ _ _ . . 1 2'
            ],
            harm: [0, _, 1, _, 2, _, 1, _, 3, _, 2, _, 1, _, 2, _],
            bass: 'r _ . r o . r . f _ . f o . f .',
            hat: 'x.x.X.x.x.x.X.x.'
        },
        { // 1 - D dorian, brisk
            root: 62, scale: 'dorian', bpm: 140, chords: [0, 3, 0, 6],
            lead: [
                '0 _ 2 4 7 _ 4 _ 2 4 _ 2 0 _ . .',
                '5 _ _ 3 5 _ 7 _ 8 _ 7 _ 5 _ 3 _',
                '4 _ 7 _ 9 _ 7 4 2 _ 4 _ 0 _ _ _',
                '6 _ 4 _ 6 _ 8 _ 10 _ _ _ 8 _ 7 _',
                '7 _ 7 9 11 _ 9 _ 7 _ 4 _ 2 _ 4 _',
                '10 _ 8 _ 7 _ 5 _ 3 _ 5 _ 7 _ . .',
                '9 _ 7 _ 4 _ 7 _ 2 _ 4 _ 0 _ 2 _',
                '3 _ 4 _ 6 _ _ _ 8 _ 6 _ 4 _ 1 _'
            ],
            harm: [0, _, 2, _, 1, _, 2, 3, _, 2, _, 1, _, 2, _, _],
            bass: 'r . r o r . r o r . r o f . o .',
            hat: 'x.x.X.x.x.x.X.xx'
        },
        { // 2 - E phrygian, moody and swaying
            root: 64, scale: 'phrygian', bpm: 118, chords: [0, 1, 0, 6],
            lead: [
                '0 _ _ 1 0 _ 2 _ 4 _ _ _ 2 _ 1 _',
                '1 _ 3 _ 5 _ _ 3 1 _ 0 _ 1 _ . .',
                '4 _ 5 _ 4 _ 2 _ 7 _ _ _ 6 _ 4 _',
                '6 _ 5 _ 3 _ _ _ 1 _ 3 _ 6 _ _ _',
                '7 _ 8 _ 7 _ 4 _ 9 _ 8 _ 7 _ 4 _',
                '8 _ 10 _ 12 _ 10 8 7 _ 8 _ 5 _ _ _',
                '7 _ 4 _ 2 _ 4 _ 1 _ 0 _ 2 _ 4 _',
                '3 _ 1 _ -1 _ _ _ 1 _ _ _ 0 _ _ _'
            ],
            harm: [0, _, _, 1, _, _, 2, _, 0, _, _, 1, _, 2, _, _],
            bass: 'r _ _ r _ _ r _ r _ _ r _ _ o _',
            hat: 'x.x.X.x.x.x.X.x.'
        },
        { // 3 - G harmonic minor, driving
            root: 67, scale: 'harmonic', bpm: 136, chords: [0, 5, 3, 4],
            lead: [
                '0 _ 4 _ 2 _ 4 7 _ 4 2 _ 0 _ . .',
                '5 _ 7 _ 9 _ 7 5 4 _ 5 _ 7 _ _ _',
                '3 _ 2 3 5 _ 3 _ 7 _ 5 _ 3 _ 2 _',
                '4 _ 6 _ 8 _ 6 4 6 _ _ _ 4 _ . .',
                '7 _ 9 _ 11 _ 9 7 11 _ 12 _ 11 _ 9 _',
                '12 _ 11 _ 9 _ 7 _ 9 _ _ _ 5 _ 7 _',
                '10 _ 9 _ 7 _ 5 _ 3 _ 5 _ 7 _ 9 _',
                '8 _ 6 _ 4 _ 6 _ 8 _ 11 _ 13 _ _ _'
            ],
            harm: [0, _, 1, 2, _, 1, 0, _, 0, _, 1, 2, _, 1, 3, _],
            bass: 'r . o . r . o . r . o . f . o .',
            hat: 'x.xxX.xxx.xxX.xX'
        },
        { // 4 - F# dorian, airy and glassy
            root: 66, scale: 'dorian', bpm: 112, chords: [0, 2, 6, 3],
            lead: [
                '4 _ _ _ 2 _ 4 _ 7 _ _ _ 4 _ 2 _',
                '2 _ _ _ 4 _ 6 _ 9 _ _ _ 8 _ 6 _',
                '6 _ _ _ 8 _ 10 _ 8 _ 6 _ 5 _ 6 _',
                '7 _ _ _ 5 _ 3 _ 5 _ _ _ 4 _ _ _',
                '9 _ 11 _ 14 _ _ _ 11 _ 9 _ 7 _ _ _',
                '9 _ 8 _ 6 _ 4 _ 6 _ 8 _ 9 _ 11 _',
                '13 _ _ _ 10 _ 8 _ 10 _ _ _ 6 _ 8 _',
                '10 _ 9 _ 7 _ 5 _ 3 _ 4 _ 5 _ 6 _'
            ],
            harm: [0, _, 2, _, 3, _, 2, _, 1, _, 2, _, 3, _, 2, _],
            bass: 'r _ _ _ _ _ f _ r _ _ _ o _ f _',
            hat: 'x...X...x...X.x.'
        },
        { // 5 - C minor, fast finale
            root: 72, scale: 'aeolian', bpm: 150, chords: [0, 6, 5, 4],
            lead: [
                '7 _ 4 _ 2 _ 4 _ 0 _ 2 4 _ 2 4 _',
                '6 _ 3 _ 1 _ 3 _ -1 _ 1 3 _ 1 3 _',
                '5 _ 2 _ 0 _ 2 _ -2 _ 0 2 _ 0 2 _',
                '4 _ 6 _ 8 _ 6 _ 4 _ 3 _ 1 _ -1 _',
                '0 _ 2 _ 4 _ 7 _ 9 _ 7 _ 4 _ 2 _',
                '1 _ 3 _ 6 _ 8 _ 10 _ 8 _ 6 _ 3 _',
                '5 _ 7 _ 9 _ 12 _ 11 _ 9 _ 7 _ 5 _',
                '4 _ _ _ 6 _ _ _ 8 _ _ _ 11 _ _ _'
            ],
            harm: [0, _, 2, _, 1, _, 2, _, 0, _, 2, _, 1, _, 3, _],
            bass: 'r . r o r . r o r . r o r . f o',
            hat: 'x.X.x.X.x.X.x.Xx'
        }
    ];

    function tokens16(str) {
        const t = String(str).trim().split(/\s+/);
        while (t.length < 16) t.push('.');
        return t.slice(0, 16);
    }

    // Parse a bar string into per-step events [{ v, len }] plus the "sounding" value for each step.
    function parseBar(str, parseValue) {
        const toks = tokens16(str);
        const events = new Array(16).fill(null);
        const sounding = new Array(16).fill(null);
        let cur = null;
        for (let i = 0; i < 16; i++) {
            const tok = toks[i];
            if (tok === '_') {
                if (cur) { cur.len++; sounding[i] = cur.v; }
            } else if (tok === '.') {
                cur = null;
            } else {
                const v = parseValue(tok);
                if (v === null) { cur = null; continue; }
                cur = { v: v, len: 1 };
                events[i] = cur;
                sounding[i] = v;
            }
        }
        return { events: events, sounding: sounding };
    }

    const BASS_MAP = { r: 0, t: 2, f: 4, o: 7 };

    function compileSong(d) {
        const lead = d.lead.map(function (s) {
            return parseBar(s, function (tok) {
                const n = parseInt(tok, 10);
                return isNum(n) ? n : null;
            });
        });
        const bass = parseBar(d.bass, function (tok) {
            return BASS_MAP[tok] !== undefined ? BASS_MAP[tok] : null;
        });
        const hat = d.hat.split('').slice(0, 16);
        // Harmony: each note lasts until the next one (max 2 steps).
        const harm = d.harm.map(function (v, i) {
            if (v === null) return null;
            let len = 1;
            if (d.harm[(i + 1) % 16] === null) len = 2;
            return { v: v, len: len };
        });
        return {
            root: d.root,
            scale: SCALES[d.scale] || SCALES.aeolian,
            bpm: d.bpm,
            chords: d.chords,
            lead: lead,
            bass: bass,
            harm: harm,
            hat: hat
        };
    }

    let SONGS = [];
    try {
        SONGS = SONG_DATA.map(compileSong);
    } catch (e) {
        SONGS = [];
    }

    function degToSemi(scale, d) {
        const oct = Math.floor(d / 7);
        const i = d - oct * 7;
        return scale[i] + 12 * oct;
    }

    // ---------------------------------------------------------------- music engine
    const M = {
        playing: false,
        timer: null,
        songIndex: 0,
        song: null,
        step: 0,        // 0..15 within bar
        bar: 0,         // 0..7 within the form
        pass: 0,        // how many times the 8-bar form has looped
        nextTime: 0,
        mode: 'normal',
        intensity: 0,
        tempoMul: 1,
        session: null,  // { out, lead, leadDry, bass, hat, nodes[] }
        voices: []
    };

    function buildSession(stepDur) {
        const out = ctx.createGain();
        out.gain.setValueAtTime(SILENT, now());
        out.gain.linearRampToValueAtTime(1, now() + 0.05);
        out.connect(musicGain);
        const nodes = [out];

        // Lead bus with a gentle tempo-synced echo (if DelayNode is available).
        const lead = ctx.createGain();
        lead.gain.setValueAtTime(1, now());
        lead.connect(out);
        nodes.push(lead);
        try {
            if (typeof ctx.createDelay === 'function') {
                const delay = ctx.createDelay(1.0);
                delay.delayTime.setValueAtTime(clamp(stepDur * 3, 0.05, 0.9), now());
                const fb = ctx.createGain();
                fb.gain.setValueAtTime(0.28, now());
                const wet = ctx.createGain();
                wet.gain.setValueAtTime(0.2, now());
                lead.connect(delay);
                delay.connect(fb);
                fb.connect(delay);
                delay.connect(wet);
                wet.connect(out);
                nodes.push(delay, fb, wet);
            }
        } catch (e) { /* echo is optional */ }

        // Warm bass: shared lowpass.
        const bass = ctx.createBiquadFilter();
        bass.type = 'lowpass';
        bass.frequency.setValueAtTime(700, now());
        bass.Q.setValueAtTime(1, now());
        bass.connect(out);
        nodes.push(bass);

        // Hats: shared highpass.
        const hat = ctx.createBiquadFilter();
        hat.type = 'highpass';
        hat.frequency.setValueAtTime(7000, now());
        hat.Q.setValueAtTime(0.7, now());
        hat.connect(out);
        nodes.push(hat);

        return { out: out, lead: lead, bass: bass, hat: hat, nodes: nodes };
    }

    function stepDuration() {
        const song = M.song;
        const target = 1 + MAX_TEMPO_BOOST * M.intensity;
        M.tempoMul += (target - M.tempoMul) * 0.06;           // ease towards the target tempo
        const modeMul = M.mode === 'scared' ? 1.12 : 1;
        return 60 / (song.bpm * M.tempoMul * modeMul) / 4;    // 16th notes
    }

    function track(v) {
        if (v) M.voices.push(v);
    }

    function scheduleStep(t, stepDur) {
        const song = M.song;
        const s = M.session;
        if (!song || !s || muted) return;  // muted: keep time, skip creating nodes
        const step = M.step;
        const scared = M.mode === 'scared';
        const odd = M.pass % 2 === 1;
        const transpose = scared ? 5 : 0;            // up a fourth when ghosts are frightened
        const chordDeg = song.chords[M.bar % song.chords.length];
        const chordSemi = degToSemi(song.scale, chordDeg);
        const low = chordSemi >= 7 ? -12 : 0;        // keep harmony / bass in their register

        // Lead (pulse)
        const leadBar = song.lead[M.bar % song.lead.length];
        const ev = leadBar.events[step];
        let leadDeg = null;
        let leadLen = 0;
        if (ev) {
            leadDeg = ev.v;
            leadLen = scared ? 1 : ev.len;
        } else if (scared && step % 2 === 0 && leadBar.sounding[step] !== null) {
            leadDeg = leadBar.sounding[step];          // urgent re-triggered 8ths
            leadLen = 1;
        }
        if (leadDeg !== null) {
            const midi = song.root + degToSemi(song.scale, leadDeg) + transpose;
            track(tone({
                t: t, dur: leadLen * stepDur * (scared ? 0.6 : 0.9), freq: midiToFreq(midi),
                type: scared ? 'pulse12' : (odd ? 'square' : 'pulse25'),
                vol: scared ? 0.17 : 0.2, sus: 0.55, a: 0.004, rel: 0.05, dest: s.lead,
                vib: scared ? { rate: 9, depth: 0.025 } : (leadLen >= 4 ? { rate: 5, depth: 0.006 } : null)
            }));
        }

        // Harmony / counter voice (triangle arpeggio). On odd passes and when scared, fill the gaps.
        let h = song.harm[step];
        if (!h && (odd || scared)) h = { v: (step >> 1) % 3, len: 1 };
        if (h) {
            const midi = song.root - 12 + low + degToSemi(song.scale, chordDeg + [0, 2, 4, 7][h.v]) + transpose;
            track(tone({
                t: t, dur: h.len * stepDur * 0.9, freq: midiToFreq(midi), type: 'triangle',
                vol: 0.22, sus: 0.5, a: 0.004, rel: 0.04, dest: s.out
            }));
        }

        // Bass (square through shared lowpass). Scared: pumping octaves on every 8th.
        let b = song.bass.events[step];
        if (scared) b = step % 2 === 0 ? { v: step % 4 === 0 ? 0 : 7, len: 1 } : null;
        if (b) {
            const midi = song.root - 24 + low + degToSemi(song.scale, chordDeg + b.v) + transpose;
            track(tone({
                t: t, dur: b.len * stepDur * 0.85, freq: midiToFreq(midi), type: 'square',
                vol: 0.26, sus: 0.6, a: 0.004, rel: 0.04, dest: s.bass
            }));
        }

        // Hi-hat (noise). Scared or odd pass: steady 16ths.
        const hc = song.hat[step];
        const dense = scared || (odd && M.bar % 2 === 1);
        if (hc === 'x' || hc === 'X' || dense) {
            const accent = hc === 'X';
            track(noise({ t: t, dur: accent ? 0.06 : 0.03, vol: accent ? 0.13 : 0.07, dest: s.hat }));
        }
    }

    function advance(stepDur) {
        M.nextTime += stepDur;
        M.step++;
        if (M.step >= 16) {
            M.step = 0;
            M.bar++;
            if (M.bar >= 8) {
                M.bar = 0;
                M.pass++;
            }
        }
    }

    function pruneVoices() {
        const t = now();
        if (M.voices.length > 0) {
            M.voices = M.voices.filter(function (v) { return v.end > t; });
        }
    }

    function tick() {
        try {
            if (!M.playing || !ready() || !M.song) return;
            pruneVoices();
            if (M.mode === 'paused') return;
            const t = now();
            // Tab was throttled / context was suspended: resync instead of bursting a backlog of notes.
            if (M.nextTime < t - 0.25) M.nextTime = t + 0.03;
            let guard = 0;
            while (M.nextTime < t + LOOKAHEAD && guard < 64) {
                const sd = stepDuration();
                scheduleStep(M.nextTime, sd);
                advance(sd);
                guard++;
            }
        } catch (e) { /* never let the scheduler throw */ }
    }

    // Quickly silence all scheduled/sounding music voices (used by stop and pause).
    function silenceVoices(fade) {
        const t = now();
        if (M.session) glideParam(M.session.out.gain, 0, t, fade);
        const cut = t + fade + 0.02;
        for (let i = 0; i < M.voices.length; i++) {
            const v = M.voices[i];
            if (v.end > cut) {
                stopSource(v.osc, cut);
                if (v.lfo) stopSource(v.lfo, cut);
            }
        }
        M.voices = [];
    }

    function musicStop() {
        if (!M.playing) return;
        M.playing = false;
        if (M.timer !== null) {
            try { clearInterval(M.timer); } catch (e) { /* ignore */ }
            M.timer = null;
        }
        if (!ready()) { M.session = null; return; }
        silenceVoices(0.12);
        const old = M.session;
        M.session = null;
        if (old) {
            // Detach the old session once its fade has finished.
            try {
                setTimeout(function () {
                    for (let i = 0; i < old.nodes.length; i++) {
                        try { old.nodes[i].disconnect(); } catch (e) { /* ignore */ }
                    }
                }, 400);
            } catch (e) { /* ignore */ }
        }
    }

    function musicStart(levelIndex) {
        if (!ready() || SONGS.length === 0) return;
        let idx = Math.floor(Number(levelIndex));
        if (!isNum(idx)) idx = 0;
        idx = ((idx % SONGS.length) + SONGS.length) % SONGS.length;
        if (M.playing && M.songIndex === idx) return;   // idempotent
        if (M.playing) musicStop();
        tryResume();

        M.songIndex = idx;
        M.song = SONGS[idx];
        M.step = 0;
        M.bar = 0;
        M.pass = 0;
        M.mode = 'normal';
        M.intensity = 0;
        M.tempoMul = 1;
        M.voices = [];
        M.session = buildSession(60 / M.song.bpm / 4);
        M.nextTime = now() + 0.06;
        M.playing = true;
        M.timer = setInterval(tick, TICK_MS);
        tick();
    }

    function musicSetMode(mode) {
        if (mode !== 'normal' && mode !== 'scared' && mode !== 'paused') return;
        const prev = M.mode;
        if (prev === mode) return;
        M.mode = mode;
        if (!M.playing || !ready() || !M.session) return;
        const t = now();
        if (mode === 'paused') {
            silenceVoices(0.08);
        } else if (prev === 'paused') {
            // Resume from the kept position; notes start again a moment from now.
            glideParam(M.session.out.gain, 1, t, 0.1);
            M.nextTime = t + 0.05;
            tick();
        }
    }

    function musicSetIntensity(x) {
        const n = Number(x);
        if (!isNum(n)) return;
        M.intensity = clamp(n, 0, 1);
    }

    // ---------------------------------------------------------------- public: init / mute / sfx
    function init() {
        if (ctx) {
            tryResume();
            return true;
        }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        let c = null;
        try {
            c = new AC();
            const comp = c.createDynamicsCompressor();
            const setIf = function (p, v) { try { if (p) p.setValueAtTime(v, c.currentTime); } catch (e) { /* ignore */ } };
            setIf(comp.threshold, -14);
            setIf(comp.knee, 18);
            setIf(comp.ratio, 4);
            setIf(comp.attack, 0.004);
            setIf(comp.release, 0.2);
            comp.connect(c.destination);

            const m = c.createGain();
            m.gain.setValueAtTime(muted ? 0 : MASTER_VOLUME, c.currentTime);
            m.connect(comp);

            const mg = c.createGain();
            mg.gain.setValueAtTime(MUSIC_VOLUME, c.currentTime);
            mg.connect(m);

            const sg = c.createGain();
            sg.gain.setValueAtTime(SFX_VOLUME, c.currentTime);
            sg.connect(m);

            const len = Math.max(1, Math.floor((c.sampleRate || 44100) * 1));
            const buf = c.createBuffer(1, len, c.sampleRate || 44100);
            const data = buf.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

            ctx = c;
            compressor = comp;
            master = m;
            musicGain = mg;
            sfxGain = sg;
            noiseBuffer = buf;
        } catch (e) {
            ctx = null;
            master = null;
            try { if (c && typeof c.close === 'function') c.close(); } catch (e2) { /* ignore */ }
            return false;
        }
        tryResume();
        return true;
    }

    function setMuted(b) {
        muted = !!b;
        if (ready()) {
            glideParam(master.gain, muted ? 0 : MASTER_VOLUME, now(), 0.08);
        }
        return muted;
    }

    function sfx(name) {
        if (!ready() || muted) return;
        if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(SFX, name)) return;
        if (ctx.state === 'suspended') tryResume();
        SFX[name](now() + 0.005);
    }

    // Wrap so no exception can ever escape a public method.
    function safe(fn, fallback) {
        return function () {
            try {
                return fn.apply(null, arguments);
            } catch (e) {
                return typeof fallback === 'function' ? fallback() : fallback;
            }
        };
    }

    PM.audio = {
        init: safe(init, false),
        setMuted: safe(setMuted, function () { return muted; }),
        isMuted: safe(function () { return muted; }, function () { return muted; }),
        toggleMute: safe(function () { return setMuted(!muted); }, function () { return muted; }),
        sfx: safe(sfx, undefined),
        music: {
            start: safe(musicStart, undefined),
            stop: safe(musicStop, undefined),
            setMode: safe(musicSetMode, undefined),
            setIntensity: safe(musicSetIntensity, undefined)
        }
    };
})();
