/*
 * PacMan - settings + local leaderboard (PM.store)
 * ---------------------------------------------------------------------------
 * Everything is kept in localStorage under keys prefixed 'pacman.'.
 * localStorage can be missing or throw (file:// in some browsers, private mode,
 * quota, disabled cookies), so every access goes through safeGet/safeSet and an
 * in-memory copy is always kept: the game keeps working for the session even
 * when nothing can be persisted. Everything read back is validated, so corrupt
 * or hand-edited data falls back to defaults instead of crashing.
 */
(function () {
    'use strict';

    const PM = (window.PM = window.PM || {});

    const PREFIX = 'pacman.';
    const SETTINGS_KEY = PREFIX + 'settings';
    const SCORES_PREFIX = PREFIX + 'scores.';
    const MAX_SCORES = 10;
    const DIFFICULTIES = ['easy', 'normal', 'hard'];
    const THEMES = ['auto', 'classic', 'neon', 'toxic', 'inferno', 'ice', 'mono'];
    const DEFAULTS = { difficulty: 'normal', theme: 'auto', muted: false };

    // In-memory mirror of every value we wrote (raw strings), used when localStorage fails.
    const memory = {};

    function getLocalStorage() {
        try {
            return window.localStorage || null;   // the getter itself can throw (SecurityError)
        } catch (e) {
            return null;
        }
    }

    function safeGet(key) {
        // What we wrote this session wins: a write to localStorage may have failed (quota) and left a stale value.
        if (Object.prototype.hasOwnProperty.call(memory, key)) return memory[key];
        const ls = getLocalStorage();
        if (!ls) return null;
        try {
            const v = ls.getItem(key);
            return typeof v === 'string' ? v : null;
        } catch (e) {
            return null;
        }
    }

    function safeSet(key, value) {
        memory[key] = value;
        const ls = getLocalStorage();
        if (!ls) return;
        try {
            ls.setItem(key, value);
        } catch (e) { /* memory copy is enough for this session */ }
    }

    function safeRemove(key) {
        memory[key] = null;   // null = "removed" (wins over a stale localStorage value if removeItem fails)
        const ls = getLocalStorage();
        if (!ls) return;
        try {
            ls.removeItem(key);
        } catch (e) { /* ignore */ }
    }

    function readJson(key) {
        const raw = safeGet(key);
        if (raw == null) return null;
        try {
            return JSON.parse(raw);
        } catch (e) {
            return null;
        }
    }

    // ---- sanitizers -----------------------------------------------------------------

    function cleanDifficulty(d) {
        return DIFFICULTIES.indexOf(d) >= 0 ? d : DEFAULTS.difficulty;
    }

    function cleanSettings(obj) {
        const src = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
        return {
            difficulty: DIFFICULTIES.indexOf(src.difficulty) >= 0 ? src.difficulty : DEFAULTS.difficulty,
            theme: THEMES.indexOf(src.theme) >= 0 ? src.theme : DEFAULTS.theme,
            muted: typeof src.muted === 'boolean' ? src.muted : DEFAULTS.muted
        };
    }

    function cleanName(name) {
        const s = String(name == null ? '' : name).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
        return s || 'AAA';
    }

    function today() {
        const d = new Date();
        const pad = (n) => (n < 10 ? '0' : '') + n;
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }

    function cleanDate(d) {
        return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
    }

    // Returns a clean entry or null when the entry is unusable (score not a finite number).
    function cleanEntry(e) {
        if (!e || typeof e !== 'object') return null;
        const score = typeof e.score === 'number' ? e.score : NaN;
        if (!isFinite(score) || score < 0) return null;
        const level = typeof e.level === 'number' && isFinite(e.level) ? Math.max(1, Math.floor(e.level)) : 1;
        return { name: cleanName(e.name), score: Math.floor(score), level: level, date: cleanDate(e.date) };
    }

    // Best first; for equal scores the older entry (lower original index) stays ahead.
    function sortScores(list) {
        return list
            .map((e, i) => ({ e: e, i: i }))
            .sort((a, b) => (b.e.score - a.e.score) || (a.i - b.i))
            .map((x) => x.e);
    }

    function loadScores(difficulty) {
        const data = readJson(SCORES_PREFIX + cleanDifficulty(difficulty));
        if (!Array.isArray(data)) return [];
        const out = [];
        data.forEach((e) => {
            const c = cleanEntry(e);
            if (c) out.push(c);
        });
        return sortScores(out).slice(0, MAX_SCORES);
    }

    function saveScores(difficulty, list) {
        try {
            safeSet(SCORES_PREFIX + cleanDifficulty(difficulty), JSON.stringify(list));
        } catch (e) { /* ignore */ }
    }

    const copy = (list) => list.map((e) => ({ name: e.name, score: e.score, level: e.level, date: e.date }));

    // ---- public API -----------------------------------------------------------------

    PM.store = {
        getSettings: function () {
            return cleanSettings(readJson(SETTINGS_KEY));
        },

        saveSettings: function (patch) {
            const merged = cleanSettings(readJson(SETTINGS_KEY));
            if (patch && typeof patch === 'object') {
                // only accept valid values from the patch; invalid ones keep the current value
                if (DIFFICULTIES.indexOf(patch.difficulty) >= 0) merged.difficulty = patch.difficulty;
                if (THEMES.indexOf(patch.theme) >= 0) merged.theme = patch.theme;
                if (typeof patch.muted === 'boolean') merged.muted = patch.muted;
            }
            try {
                safeSet(SETTINGS_KEY, JSON.stringify(merged));
            } catch (e) { /* ignore */ }
            return { difficulty: merged.difficulty, theme: merged.theme, muted: merged.muted };
        },

        getScores: function (difficulty) {
            return copy(loadScores(difficulty));
        },

        isHighScore: function (difficulty, score) {
            if (typeof score !== 'number' || !isFinite(score) || score <= 0) return false;
            const list = loadScores(difficulty);
            if (list.length < MAX_SCORES) return true;
            // a new entry goes after existing equal scores, so it must strictly beat the 10th
            return Math.floor(score) > list[list.length - 1].score;
        },

        addScore: function (difficulty, entry) {
            const src = entry && typeof entry === 'object' ? entry : {};
            const clean = cleanEntry({ name: src.name, score: src.score, level: src.level, date: today() });
            if (!clean) return -1;
            const list = loadScores(difficulty);
            // insert after all entries with a score >= ours (older first on ties)
            let rank = 0;
            while (rank < list.length && list[rank].score >= clean.score) rank++;
            list.splice(rank, 0, clean);
            saveScores(difficulty, list.slice(0, MAX_SCORES));
            return rank;
        },

        getHighScore: function (difficulty) {
            const list = loadScores(difficulty);
            return list.length ? list[0].score : 0;
        },

        clearScores: function (difficulty) {
            if (difficulty === undefined || difficulty === null) {
                DIFFICULTIES.forEach((d) => safeRemove(SCORES_PREFIX + d));
            } else if (DIFFICULTIES.indexOf(difficulty) >= 0) {
                safeRemove(SCORES_PREFIX + difficulty);
            }
        }
    };
})();
