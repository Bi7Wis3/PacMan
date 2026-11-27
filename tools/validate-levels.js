#!/usr/bin/env node
/*
 * validate-levels.js - sanity checks for js/levels.js (no dependencies).
 *
 * Usage:
 *   node tools/validate-levels.js            validate, print summary table
 *   node tools/validate-levels.js --show     also print an ASCII preview of every level
 *   node tools/validate-levels.js path/to/levels.js [--show]   validate another file
 *
 * Exit code 0 when every level passes, 1 on any failure.
 *
 * Terms used below:
 *   walkable (PacMan)  any tile that is not '#' and not 'D' (the ghost-house door)
 *   outside            walkable tiles reachable from 'P' (with tunnel wrap)
 *   house              walkable tiles NOT reachable from 'P' that touch a 'D' door
 *                      (directly or through other house tiles); ghosts only
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const args = process.argv.slice(2);
const SHOW = args.includes('--show');
const fileArg = args.find((a) => !a.startsWith('--'));
const FILE = fileArg ? path.resolve(fileArg) : path.join(__dirname, '..', 'js', 'levels.js');

const ALLOWED = new Set(['#', '.', 'o', ' ', 'P', 'F', '1', '2', '3', '4', 'D']);
const ART_ALLOWED = new Set(['-', '|', '1', '2', '3', '4', 'b', '[', ']', '^', '_', '+', '5', '6', '7', '8', ' ']);
const GHOSTS = ['1', '2', '3', '4'];
const MIN_W = 11;
const MAX_W = 28;
const MIN_H = 11;
const MAX_H = 31;

/*
 * Allow-list for places where a faithfully reproduced classic maze genuinely
 * breaks a rule. Keyed by level name; values are "row,col" strings.
 * '2x2' entries are the top-left corner of the open 2x2 block.
 */
const ALLOW = {
    // (filled in only where the reference maze really has the feature)
};

function load(file) {
    const code = fs.readFileSync(file, 'utf8');
    const sandbox = { window: {} };
    sandbox.window.window = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: file });
    return sandbox.window.PM || {};
}

function validateLevel(level, PM) {
    const errors = [];
    const err = (msg, r, c) => errors.push(r === undefined ? msg : `${msg} at (${r},${c})`);
    const info = { name: '?', w: 0, h: 0, pellets: 0, power: 0, ghosts: 0, tunnels: [], house: 0, doors: 0, art: false, theme: '?', fruit: '?' };

    if (!level || typeof level !== 'object') {
        err('level is not an object');
        return { errors, info };
    }
    info.name = String(level.name || '');
    info.theme = String(level.theme);
    info.fruit = String(level.fruit);
    if (!info.name) err('missing name');
    if (!PM.fruits || !Object.prototype.hasOwnProperty.call(PM.fruits, level.fruit)) err(`unknown fruit '${level.fruit}'`);
    if (!Array.isArray(PM.themes) || !PM.themes.includes(level.theme)) err(`unknown theme '${level.theme}'`);
    const allow = ALLOW[info.name] || {};
    const allowed = (rule, r, c) => Array.isArray(allow[rule]) && allow[rule].includes(r + ',' + c);

    const rows = level.rows;
    if (!Array.isArray(rows) || rows.length === 0 || !rows.every((r) => typeof r === 'string')) {
        err('rows must be a non-empty array of strings');
        return { errors, info };
    }
    const h = rows.length;
    const w = rows[0].length;
    info.w = w;
    info.h = h;
    let widthOk = true;
    rows.forEach((row, r) => {
        if (row.length !== w) {
            err(`row ${r} has length ${row.length}, expected ${w}`);
            widthOk = false;
        }
    });
    if (w < MIN_W || w > MAX_W) err(`width ${w} outside ${MIN_W}..${MAX_W}`);
    if (h < MIN_H || h > MAX_H) err(`height ${h} outside ${MIN_H}..${MAX_H}`);
    if (!widthOk) return { errors, info }; // geometry checks below need a rectangle

    const at = (r, c) => rows[r][c];
    const inside = (r, c) => r >= 0 && r < h && c >= 0 && c < w;
    const walkGhost = (r, c) => inside(r, c) && at(r, c) !== '#';
    const walkPac = (r, c) => walkGhost(r, c) && at(r, c) !== 'D';

    // Optional original wall art: must mirror the '#' layout exactly.
    if (level.art !== undefined) {
        info.art = true;
        const art = level.art;
        if (!Array.isArray(art) || art.length !== h || !art.every((a) => typeof a === 'string' && a.length === w)) {
            err(`art must be ${h} strings of length ${w}`);
        } else {
            for (let r = 0; r < h; r++) {
                for (let c = 0; c < w; c++) {
                    const a = art[r][c];
                    if (!ART_ALLOWED.has(a)) err(`illegal art glyph '${a}'`, r, c);
                    else if ((a !== ' ') !== (at(r, c) === '#')) {
                        err(`art '${a}' does not match rows '${at(r, c)}'`, r, c);
                    }
                }
            }
        }
    }

    // Character census.
    const counts = {};
    let player = null;
    for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
            const ch = at(r, c);
            if (!ALLOWED.has(ch)) err(`illegal character '${ch}'`, r, c);
            counts[ch] = (counts[ch] || 0) + 1;
            if (ch === 'P') player = [r, c];
        }
    }
    info.pellets = counts['.'] || 0;
    info.power = counts.o || 0;
    info.doors = counts.D || 0;
    if ((counts.P || 0) !== 1) err(`expected exactly 1 'P', found ${counts.P || 0}`);
    if ((counts.F || 0) !== 1) err(`expected exactly 1 'F', found ${counts.F || 0}`);
    if (info.power < 1) err("no power pellet 'o'");
    if (info.pellets < 60) err(`only ${info.pellets} pellets (need 60+)`);

    // Ghost digits must be 1..N contiguous, one tile each, N >= 2.
    let n = 0;
    while (n < GHOSTS.length && counts[GHOSTS[n]]) n++;
    info.ghosts = n;
    if (n < 2) err(`need ghosts '1'..'N' with N>=2, found N=${n}`);
    GHOSTS.forEach((g, i) => {
        const k = counts[g] || 0;
        if (i >= n && k) err(`ghost '${g}' present but '${GHOSTS[n]}' missing (not contiguous)`);
        if (k > 1) err(`ghost '${g}' appears ${k} times`);
    });

    // Tunnels and border.
    const isTunnel = (r) => at(r, 0) !== '#' && at(r, w - 1) !== '#';
    for (let r = 0; r < h; r++) {
        if (isTunnel(r)) {
            if (r === 0 || r === h - 1) err(`tunnel on top/bottom border row ${r}`);
            if (at(r, 0) === 'D' || at(r, w - 1) === 'D') err('door on a tunnel end', r, 0);
            info.tunnels.push(r);
        } else {
            if (at(r, 0) !== '#') err('border open on one side only (tunnel needs both ends open)', r, 0);
            if (at(r, w - 1) !== '#') err('border open on one side only (tunnel needs both ends open)', r, w - 1);
        }
    }
    for (let c = 0; c < w; c++) {
        if (at(0, c) !== '#') err('top border not wall', 0, c);
        if (at(h - 1, c) !== '#') err('bottom border not wall', h - 1, c);
    }

    // Neighbours with left<->right wrap on tunnel rows, filtered by a walk test.
    const neighbours = (r, c, ok) => {
        const out = [];
        [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => {
            const nr = r + dr;
            let nc = c + dc;
            if (dr === 0 && (nc < 0 || nc >= w) && isTunnel(r)) nc = (nc + w) % w;
            if (ok(nr, nc)) out.push([nr, nc]);
        });
        return out;
    };
    const flood = (start, ok) => {
        const seen = new Set([start.join(',')]);
        const queue = [start];
        while (queue.length) {
            const [r, c] = queue.shift();
            neighbours(r, c, ok).forEach(([nr, nc]) => {
                const key = nr + ',' + nc;
                if (!seen.has(key)) {
                    seen.add(key);
                    queue.push([nr, nc]);
                }
            });
        }
        return seen;
    };

    const outside = player ? flood(player, walkPac) : new Set();
    const house = new Set();

    if (player) {
        // Anything PacMan cannot reach must be a ghost house sealed by a door.
        const done = new Set();
        for (let r = 0; r < h; r++) {
            for (let c = 0; c < w; c++) {
                const key = r + ',' + c;
                if (!walkPac(r, c) || outside.has(key) || done.has(key)) continue;
                const comp = flood([r, c], walkPac);
                comp.forEach((k) => done.add(k));
                let touchesDoor = false;
                comp.forEach((k) => {
                    const [cr, cc] = k.split(',').map(Number);
                    if (neighbours(cr, cc, (a, b) => inside(a, b) && at(a, b) === 'D').length) touchesDoor = true;
                });
                comp.forEach((k) => {
                    const [cr, cc] = k.split(',').map(Number);
                    const ch = at(cr, cc);
                    if (!touchesDoor) {
                        err(GHOSTS.includes(ch) ? `ghost start '${ch}' unreachable` : `unreachable tile '${ch}'`, cr, cc);
                        return;
                    }
                    house.add(k);
                    if (ch === '.' || ch === 'o') err('pellet inside the ghost house (PacMan cannot eat it)', cr, cc);
                    if (ch === 'P' || ch === 'F' || ch === '1') err(`'${ch}' must be outside the ghost house`, cr, cc);
                });
            }
        }
        info.house = house.size;

        // Ghosts may pass doors: every non-wall tile must be reachable for them.
        const ghostSeen = flood(player, walkGhost);
        for (let r = 0; r < h; r++) {
            for (let c = 0; c < w; c++) {
                if (walkGhost(r, c) && !ghostSeen.has(r + ',' + c) && GHOSTS.includes(at(r, c))) {
                    err(`ghost start '${at(r, c)}' unreachable even through doors`, r, c);
                }
            }
        }

        // Doors: one axis must have an outside tile on one side and a house tile on the other.
        for (let r = 0; r < h; r++) {
            for (let c = 0; c < w; c++) {
                if (at(r, c) !== 'D') continue;
                const side = (a, b) => (outside.has(a + ',' + b) ? 'out' : house.has(a + ',' + b) ? 'house' : null);
                const pairs = [[side(r - 1, c), side(r + 1, c)], [side(r, c - 1), side(r, c + 1)]];
                const okDoor = pairs.some(([a, b]) => a && b && a !== b);
                if (!okDoor) err('door needs an outside tile on one side and a house tile on the opposite side', r, c);
            }
        }

        // Power pellets must be more than 3 tiles (Manhattan) from P.
        for (let r = 0; r < h; r++) {
            for (let c = 0; c < w; c++) {
                if (at(r, c) === 'o' && Math.abs(r - player[0]) + Math.abs(c - player[1]) <= 3) {
                    err('power pellet within 3 tiles of P', r, c);
                }
            }
        }
    }

    // Dead ends and 2x2 open blocks (outside the house only; doors count as wall).
    const out = (r, c) => outside.has(r + ',' + c);
    for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
            if (out(r, c) && neighbours(r, c, walkPac).length < 2 && !allowed('deadend', r, c)) err('dead end', r, c);
            if (out(r, c) && out(r + 1, c) && out(r, c + 1) && out(r + 1, c + 1) && !allowed('2x2', r, c)) {
                err('2x2 open block (top-left corner)', r, c);
            }
        }
    }
    return { errors, info };
}

function preview(level) {
    return level.rows
        .map((row) => '    ' + row.replace(/#/g, '█').replace(/\./g, '·').replace(/D/g, '═'))
        .join('\n');
}

function pad(s, n) {
    s = String(s);
    return s.length >= n ? s.slice(0, n) : s + ' '.repeat(n - s.length);
}

function main() {
    let PM;
    try {
        PM = load(FILE);
    } catch (e) {
        console.error(`FAIL: could not load ${FILE}: ${e.message}`);
        process.exit(1);
    }
    const allErrors = [];
    if (!Array.isArray(PM.levels) || PM.levels.length === 0) {
        console.error('FAIL: PM.levels is missing or empty');
        process.exit(1);
    }
    if (PM.levels.length !== 6) allErrors.push('PM.levels: expected 6 levels, found ' + PM.levels.length);

    // Levels must grow: width and height never shrink, area strictly increases.
    const dims = PM.levels.map((l) => (l && Array.isArray(l.rows) && l.rows.length
        ? { w: String(l.rows[0]).length, h: l.rows.length } : null));
    for (let i = 1; i < dims.length; i++) {
        const a = dims[i - 1];
        const b = dims[i];
        if (!a || !b) continue;
        if (b.w < a.w) allErrors.push(`Level ${i + 1}: width ${b.w} is smaller than level ${i}'s ${a.w}`);
        if (b.h < a.h) allErrors.push(`Level ${i + 1}: height ${b.h} is smaller than level ${i}'s ${a.h}`);
        if (b.w * b.h <= a.w * a.h) allErrors.push(`Level ${i + 1}: area ${b.w * b.h} is not larger than level ${i}'s ${a.w * a.h}`);
    }

    const cols = [['Lvl', 4], ['Name', 18], ['WxH', 7], ['Pellets', 8], ['Power', 6], ['Ghosts', 7],
        ['Tunnels', 9], ['House', 6], ['Doors', 6], ['Art', 4], ['Theme', 8], ['Fruit', 10]];
    console.log(`Validating ${FILE}\n`);
    console.log(cols.map(([t, n]) => pad(t, n)).join(' '));
    console.log(cols.map(([, n]) => '-'.repeat(n)).join(' '));

    PM.levels.forEach((level, i) => {
        const { errors, info } = validateLevel(level, PM);
        const cells = [i + 1, info.name, `${info.w}x${info.h}`, info.pellets, info.power, info.ghosts,
            info.tunnels.length ? info.tunnels.join(',') : '-', info.house, info.doors, info.art ? 'yes' : '-',
            info.theme, info.fruit];
        console.log(cells.map((v, k) => pad(v, cols[k][1])).join(' ') + (errors.length ? '  FAIL' : '  ok'));
        errors.forEach((e) => allErrors.push(`Level ${i + 1}: ${e}`));
    });

    if (SHOW) {
        PM.levels.forEach((level, i) => {
            if (level && Array.isArray(level.rows)) {
                console.log(`\nLevel ${i + 1}: ${level.name} (${level.theme}, ${level.fruit})`);
                console.log(preview(level));
            }
        });
    }

    console.log('');
    if (allErrors.length) {
        allErrors.forEach((e) => console.log('  ERROR ' + e));
        console.log(`\nFAIL (${allErrors.length} error${allErrors.length === 1 ? '' : 's'})`);
        process.exit(1);
    }
    console.log('PASS');
    process.exit(0);
}

main();
