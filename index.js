/*
 * PacMan - game engine
 * ---------------------------------------------------------------------------
 * Tile-based movement (smooth, frame-rate independent), ghost personalities,
 * scatter/chase/frightened modes, fruit bonuses, tunnels, 6 levels, lives,
 * difficulty settings, themes, leaderboard, sound and touch controls.
 *
 * Other modules (loaded before this file, see index.html):
 *   js/storage.js -> PM.store   settings + leaderboard (localStorage)
 *   js/audio.js   -> PM.audio   synthesized sfx + music
 *   js/levels.js  -> PM.levels / PM.fruits / PM.themes
 */
(function () {
    'use strict';

    const PM = (window.PM = window.PM || {});
    const TILE = 40;
    const DIRS = {
        up: { x: 0, y: -1 },
        left: { x: -1, y: 0 },
        down: { x: 0, y: 1 },
        right: { x: 1, y: 0 }
    };
    // Tie-break order when two directions are equally close (same as the arcade game)
    const DIR_ORDER = ['up', 'left', 'down', 'right'];

    const $ = (sel) => document.querySelector(sel);

    // ---- safe fallbacks so the game still runs if an optional module failed to load ----
    const noop = function () {};
    const audio = PM.audio || {
        init: noop, sfx: noop, setMuted: noop, isMuted: () => false, toggleMute: () => false,
        music: { start: noop, stop: noop, setMode: noop, setIntensity: noop }
    };
    const store = PM.store || {
        getSettings: () => ({ difficulty: 'normal', theme: 'auto', muted: false }),
        saveSettings: (p) => Object.assign({ difficulty: 'normal', theme: 'auto', muted: false }, p),
        getScores: () => [], isHighScore: () => false, addScore: () => 0, getHighScore: () => 0
    };
    const LEVELS = PM.levels || [];
    const FRUITS = PM.fruits || {};
    const THEMES = PM.themes || ['classic'];

    // ---- tuning -----------------------------------------------------------------------
    const DIFFICULTY = {
        easy:   { lives: 5, ghostSpeed: 0.82, fright: 8.0, scatterMul: 1.5, chaseMul: 0.7, releaseMul: 1.5 },
        normal: { lives: 3, ghostSpeed: 1.0,  fright: 6.0, scatterMul: 1.0, chaseMul: 1.0, releaseMul: 1.0 },
        hard:   { lives: 2, ghostSpeed: 1.15, fright: 3.5, scatterMul: 0.6, chaseMul: 1.4, releaseMul: 0.6 }
    };
    const PAC_SPEED = 6.4;            // tiles per second
    const GHOST_LEVEL_SPEED = [3.2, 3.7, 4.2, 4.7, 5.2, 5.6];   // tiles per second per level (normal difficulty)
    const FRIGHT_SPEED = 3.0;
    const EATEN_SPEED = 12;
    const PELLET_POINTS = 10;
    const POWER_POINTS = 50;
    const GHOST_BASE_POINTS = 50;     // 50, 100, 200, 400 for consecutive ghosts
    const EXTRA_LIFE_EVERY = 10000;
    const PHASES = [['scatter', 7], ['chase', 20], ['scatter', 7], ['chase', 20],
                    ['scatter', 5], ['chase', 20], ['scatter', 5], ['chase', Infinity]];
    const GHOST_DEFS = [
        { id: 'blinky', color: '#ff2a2a', release: 0 },
        { id: 'pinky',  color: '#ffb8ff', release: 1.5 },
        { id: 'inky',   color: '#27e8ff', release: 4 },
        { id: 'clyde',  color: '#ffb852', release: 7 }
    ];
    const THEME_PALETTE = {
        classic: { pellet: '#ffe9c4', power: '#ffd84a' },
        neon:    { pellet: '#a8fff2', power: '#ff4df0' },
        toxic:   { pellet: '#e9ffb0', power: '#b6ff00' },
        inferno: { pellet: '#ffd0a0', power: '#ff5a1f' },
        ice:     { pellet: '#e6f6ff', power: '#7fd8ff' },
        mono:    { pellet: '#f2f2f2', power: '#ffffff' }
    };

    // ---- DOM --------------------------------------------------------------------------
    const el = {};
    function bindDom() {
        el.app = $('#app');
        el.stage = $('#stage');
        el.maze = $('#mazeCanvas');
        el.canvas = $('#PacManCanvas');
        el.score = $('#scoreEl');
        el.hi = $('#hiEl');
        el.level = $('#levelEl');
        el.lives = $('#livesEl');
        el.fruit = $('#fruitEl');
        el.status = $('#statusEl');
        el.overlay = $('#overlay');
        el.panels = Array.prototype.slice.call(document.querySelectorAll('#overlay .panel'));
        el.themeSelect = $('#themeSelect');
        el.muteBtn = $('#muteBtn');
        el.scoresList = $('#scoresList');
        el.finalScore = $('#finalScore');
        el.finalRank = $('#finalRank');
        el.nameInput = $('#nameInput');
        el.goTitle = $('#goTitle');
        el.goScore = $('#goScore');
    }

    let c;    // dynamic canvas context
    let mc;   // maze canvas context

    // ---- sprites for the maze walls ----------------------------------------------------
    const SPRITE_FILES = {
        block: 'block', capBottom: 'capBottom', capLeft: 'capLeft', capRight: 'capRight', capTop: 'capTop',
        connBottom: 'pipeConnectorBottom', connLeft: 'pipeConnectorLeft', connRight: 'pipeConnectorRight',
        connTop: 'pipeConnectorTop', corner1: 'pipeCorner1', corner2: 'pipeCorner2', corner3: 'pipeCorner3',
        corner4: 'pipeCorner4', cross: 'pipeCross', horizontal: 'pipeHorizontal', vertical: 'pipeVertical'
    };
    const sprites = {};
    Object.keys(SPRITE_FILES).forEach((k) => {
        const img = new Image();
        img.onload = () => { if (level) drawMaze(); };
        img.src = './images/' + SPRITE_FILES[k] + '.png';
        sprites[k] = img;
    });
    // symbols of the original hand-drawn maps -> sprite name
    const ART_SPRITE = {
        '-': 'horizontal', '|': 'vertical', '1': 'corner1', '2': 'corner2', '3': 'corner3', '4': 'corner4',
        'b': 'block', '[': 'capLeft', ']': 'capRight', '_': 'capBottom', '^': 'capTop', '+': 'cross',
        '5': 'connTop', '6': 'connRight', '7': 'connBottom', '8': 'connLeft'
    };
    // neighbour bitmask: N=1, E=2, S=4, W=8  ->  sprite name
    const AUTOTILE = {
        0: 'block', 1: 'capBottom', 2: 'capLeft', 4: 'capTop', 8: 'capRight',
        5: 'vertical', 10: 'horizontal',
        6: 'corner1', 12: 'corner2', 9: 'corner3', 3: 'corner4',
        7: 'connRight', 14: 'connBottom', 13: 'connLeft', 11: 'connTop', 15: 'cross'
    };

    // ---- game state -------------------------------------------------------------------
    let settings = { difficulty: 'normal', theme: 'auto', muted: false };
    let state = 'menu';       // menu | ready | playing | paused | dying | levelclear | gameover | won
    let prevState = 'playing';
    let stateTimer = 0;
    let level = null;         // parsed current level
    let levelIndex = 0;
    let score = 0;
    let lives = 3;
    let nextExtraLife = EXTRA_LIFE_EVERY;
    let cheated = false;
    let pac = null;
    let ghosts = [];
    let pellets = [];         // pellets[row][col]: 0 none, 1 pellet, 2 power pellet
    let pelletsLeft = 0;
    let pelletsTotal = 0;
    let fruit = null;         // { kind, points, life, col, row }
    let fruitSpawned = 0;
    let phaseIndex = 0;
    let phaseTimer = 0;
    let frightTimer = 0;
    let ghostCombo = 0;
    let freezeTimer = 0;      // brief hit-stop when a ghost is eaten
    let particles = [];
    let popups = [];
    let rings = [];           // expanding shockwave rings
    let flash = null;         // screen-edge glow for big rewards
    let lastHudPulse = 0;
    let clock = 0;
    let lastChomp = 0;
    let shake = 0;
    const input = { want: null };
    const rainbowCode = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
    let rainbowPos = 0;
    let rainbow = false;
    let godMode = false;       // test hook: ghosts cannot kill (set via PM.debug.god)

    // ---- helpers ----------------------------------------------------------------------
    const diff = () => DIFFICULTY[settings.difficulty] || DIFFICULTY.normal;
    const opposite = (d) => ({ x: -d.x, y: -d.y });
    const sameDir = (a, b) => a && b && a.x === b.x && a.y === b.y;
    const rand = (a, b) => a + Math.random() * (b - a);
    function currentTheme() {
        if (settings.theme && settings.theme !== 'auto' && THEMES.indexOf(settings.theme) >= 0) return settings.theme;
        return (LEVELS[levelIndex] && LEVELS[levelIndex].theme) || 'classic';
    }

    // ---- level parsing ----------------------------------------------------------------
    function parseLevel(index) {
        const def = LEVELS[index];
        const rows = def.rows;
        const L = {
            index: index, def: def, cols: rows[0].length, rows: rows.length,
            grid: [], door: [], house: [], exit: null,
            tunnelRows: {}, start: null, ghostStarts: [], fruitTile: null
        };
        pellets = [];
        pelletsLeft = 0;
        for (let r = 0; r < L.rows; r++) {
            L.grid[r] = [];
            L.door[r] = [];
            L.house[r] = [];
            pellets[r] = [];
            for (let col = 0; col < L.cols; col++) {
                const ch = rows[r][col] || '#';
                L.grid[r][col] = ch === '#';           // true = wall
                L.door[r][col] = ch === 'D';           // ghost-house door: only ghosts may pass
                L.house[r][col] = false;
                if (ch === 'D' && (!L.exit || Math.abs(col - L.cols / 2) < Math.abs(L.exit.col - L.cols / 2))) L.exit = { col: col, row: r };
                pellets[r][col] = 0;
                if (ch === '.') { pellets[r][col] = 1; pelletsLeft++; }
                else if (ch === 'o') { pellets[r][col] = 2; pelletsLeft++; }
                else if (ch === 'P') L.start = { col: col, row: r };
                else if (ch === 'F') L.fruitTile = { col: col, row: r };
                else if (ch >= '1' && ch <= '4') L.ghostStarts[Number(ch) - 1] = { col: col, row: r };
            }
            if (!L.grid[r][0] && !L.grid[r][L.cols - 1]) L.tunnelRows[r] = true;
        }
        pelletsTotal = pelletsLeft;
        if (!L.fruitTile) L.fruitTile = L.start;
        // The ghost house = every open tile PacMan cannot reach without passing through a door.
        if (L.exit) {
            const seen = {};
            const queue = [L.start];
            seen[L.start.row + ',' + L.start.col] = true;
            while (queue.length) {
                const q = queue.shift();
                [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach((d) => {
                    let nr = q.row + d[1], nc = q.col + d[0];
                    if (nr < 0 || nr >= L.rows) return;
                    if (nc < 0 || nc >= L.cols) { if (!L.tunnelRows[nr]) return; nc = nc < 0 ? L.cols - 1 : 0; }
                    if (L.grid[nr][nc] || L.door[nr][nc] || seen[nr + ',' + nc]) return;
                    seen[nr + ',' + nc] = true;
                    queue.push({ col: nc, row: nr });
                });
            }
            for (let r = 0; r < L.rows; r++) for (let col = 0; col < L.cols; col++) {
                if (!L.grid[r][col] && !L.door[r][col] && !seen[r + ',' + col]) L.house[r][col] = true;
            }
        }
        return L;
    }

    function isWall(col, row) {
        if (row < 0 || row >= level.rows || col < 0 || col >= level.cols) return false; // outside counts as open for wall art
        return level.grid[row][col];
    }
    function wrapCol(col, row) {
        if (!level.tunnelRows[row]) return col;
        if (col < 0) return level.cols - 1;
        if (col >= level.cols) return 0;
        return col;
    }
    // `g` is the ghost asking (omit for PacMan, who may never enter the ghost house).
    function walkable(col, row, g) {
        if (row < 0 || row >= level.rows) return false;
        if (col < 0 || col >= level.cols) {
            if (!level.tunnelRows[row]) return false;
            col = wrapCol(col, row);
        }
        if (level.grid[row][col]) return false;
        if (!level.door[row][col] && !level.house[row][col]) return true;
        if (!g) return false;
        if (g.eaten) return true;                       // eyes may return home
        return level.house[g.a.row][g.a.col];           // only ghosts already inside may use the door
    }

    // ---- maze rendering ---------------------------------------------------------------
    function drawMaze() {
        if (!level) return;
        const w = level.cols * TILE, h = level.rows * TILE;
        if (el.maze.width !== w || el.maze.height !== h) { el.maze.width = w; el.maze.height = h; }
        mc.clearRect(0, 0, w, h);
        const art = level.def.art;      // hand-drawn wall symbols (levels 1 and 2 keep the original look)
        for (let r = 0; r < level.rows; r++) {
            for (let col = 0; col < level.cols; col++) {
                if (level.door[r][col]) {                     // pink ghost-house door
                    mc.fillStyle = '#ffb8de';
                    mc.fillRect(col * TILE, r * TILE + TILE / 2 - 3, TILE, 6);
                    continue;
                }
                if (!level.grid[r][col]) continue;
                if (art && art[r] && ART_SPRITE[art[r][col]]) {
                    // levels with hand-drawn art keep the original pipe sprites
                    const img = sprites[ART_SPRITE[art[r][col]]];
                    if (img && img.complete && img.naturalWidth) mc.drawImage(img, col * TILE, r * TILE, TILE, TILE);
                    else outlineTile(col, r);
                } else {
                    outlineTile(col, r);
                }
            }
        }
    }
    // Draws only the exposed edges of a wall tile, so thick wall blocks get one clean outline
    // (same blue line style as the pipe sprites) and thin walls look like pipes.
    const WALL_COLOR = '#1f3fd8';
    function outlineTile(col, r) {
        const x = col * TILE, y = r * TILE, B = 4;
        mc.fillStyle = WALL_COLOR;
        const up = !isWall(col, r - 1), down = !isWall(col, r + 1);
        const left = !isWall(col - 1, r), right = !isWall(col + 1, r);
        if (up) mc.fillRect(x, y, TILE, B);
        if (down) mc.fillRect(x, y + TILE - B, TILE, B);
        if (left) mc.fillRect(x, y, B, TILE);
        if (right) mc.fillRect(x + TILE - B, y, B, TILE);
        // inner corners: both side neighbours are wall but the diagonal is open
        if (!up && !left && !isWall(col - 1, r - 1)) mc.fillRect(x, y, B, B);
        if (!up && !right && !isWall(col + 1, r - 1)) mc.fillRect(x + TILE - B, y, B, B);
        if (!down && !left && !isWall(col - 1, r + 1)) mc.fillRect(x, y + TILE - B, B, B);
        if (!down && !right && !isWall(col + 1, r + 1)) mc.fillRect(x + TILE - B, y + TILE - B, B, B);
    }

    // ---- actors -----------------------------------------------------------------------
    function makeActor(tile) { return { col: tile.col, row: tile.row, t: 0, dir: null }; }
    function nextTile(a) {
        if (!a.dir) return { col: a.col, row: a.row };
        const row = a.row + a.dir.y;
        return { col: wrapCol(a.col + a.dir.x, row), row: row };
    }
    function actorPos(a) {
        return {
            x: (a.col + 0.5) * TILE + (a.dir ? a.dir.x * a.t * TILE : 0),
            y: (a.row + 0.5) * TILE + (a.dir ? a.dir.y * a.t * TILE : 0)
        };
    }
    function nearestTile(a) { return a.t < 0.5 ? { col: a.col, row: a.row } : nextTile(a); }

    // Move an actor `dist` tiles along its direction, calling onArrive() at every tile centre.
    function advance(a, dist, onArrive) {
        let rem = dist, guard = 0;
        while (rem > 1e-9 && guard++ < 8) {
            if (!a.dir) { onArrive(a); if (!a.dir) return; }
            const need = 1 - a.t;
            if (rem < need) { a.t += rem; return; }
            rem -= need;
            const n = nextTile(a);
            a.col = n.col; a.row = n.row; a.t = 0;
            onArrive(a);
            if (!a.dir) return;
        }
    }
    function reverseActor(a) {
        if (!a.dir) return;
        if (a.t > 0) {
            const n = nextTile(a);
            a.col = n.col; a.row = n.row; a.t = 1 - a.t;
        }
        a.dir = opposite(a.dir);
    }

    // ---- player -----------------------------------------------------------------------
    function pacArrive(a) {
        const w = input.want;
        if (w && walkable(a.col + w.x, a.row + w.y)) a.dir = w;
        else if (a.dir && walkable(a.col + a.dir.x, a.row + a.dir.y)) { /* keep going */ }
        else a.dir = null;
    }
    function updatePac(dt) {
        const w = input.want;
        // instant U-turn mid-corridor
        if (pac.dir && w && pac.t > 0 && sameDir(w, opposite(pac.dir))) reverseActor(pac);
        advance(pac, PAC_SPEED * dt, pacArrive);
        // eat whatever is on the nearest tile
        const tile = nearestTile(pac);
        const v = pellets[tile.row][tile.col];
        if (v) {
            pellets[tile.row][tile.col] = 0;
            pelletsLeft--;
            if (v === 2) {
                addScore(POWER_POINTS);
                startFright();
                audio.sfx('power');
                addPopup((tile.col + 0.5) * TILE, (tile.row + 0.5) * TILE - 10, '+' + POWER_POINTS, { color: THEME_PALETTE[currentTheme()].power, size: 26, life: 1.0, rings: 1, stars: 12 });
            } else {
                addScore(PELLET_POINTS);
                const now = performance.now();
                if (now - lastChomp > 110) { audio.sfx('chomp'); lastChomp = now; }
            }
            audio.music.setIntensity(Math.pow(1 - pelletsLeft / pelletsTotal, 2));
            maybeSpawnFruit();
        }
        // fruit
        if (fruit) {
            const p = actorPos(pac);
            const fx = (fruit.col + 0.5) * TILE, fy = (fruit.row + 0.5) * TILE;
            if (Math.hypot(p.x - fx, p.y - fy) < TILE * 0.6) {
                addScore(fruit.points);
                addPopup(fx, fy - 6, '+' + fruit.points, { color: '#ffe14d', size: 40, life: 1.7, rings: 2, stars: 20, flash: true });
                burst(fx, fy, '#ffffff', 12);
                audio.sfx('fruit');
                fruit = null;
            }
        }
    }

    // ---- ghosts -----------------------------------------------------------------------
    function makeGhosts() {
        const list = [];
        for (let i = 0; i < 4; i++) {
            const st = level.ghostStarts[i];
            if (!st) continue;
            const def = GHOST_DEFS[i];
            const g = { id: def.id, index: i, color: def.color, start: st, a: makeActor(st),
                        waiting: true, releaseAt: (level.def.headStart || 0) + def.release * diff().releaseMul * Math.max(0.5, 1 - levelIndex * 0.1),
                        fright: false, eaten: false, wobble: Math.random() * 6 };
            list.push(g);
        }
        return list;
    }
    function scatterTarget(g) {
        const corners = [
            { col: level.cols - 1, row: 0 },                 // blinky: top right
            { col: 0, row: 0 },                              // pinky: top left
            { col: level.cols - 1, row: level.rows - 1 },    // inky: bottom right
            { col: 0, row: level.rows - 1 }                  // clyde: bottom left
        ];
        return corners[g.index];
    }
    function chaseTarget(g) {
        const pt = nearestTile(pac);
        const pd = pac.dir || input.want || DIRS.left;
        switch (g.id) {
            case 'pinky':   // ambush: 4 tiles ahead of PacMan
                return { col: pt.col + pd.x * 4, row: pt.row + pd.y * 4 };
            case 'inky': {  // flank: mirror Blinky's position around the tile 2 ahead of PacMan
                const b = ghosts[0] ? nearestTile(ghosts[0].a) : pt;
                const ax = pt.col + pd.x * 2, ay = pt.row + pd.y * 2;
                return { col: ax + (ax - b.col), row: ay + (ay - b.row) };
            }
            case 'clyde': { // shy: chases when far, retreats to his corner when close
                const gt = nearestTile(g.a);
                return Math.hypot(gt.col - pt.col, gt.row - pt.row) > 8 ? pt : scatterTarget(g);
            }
            default:        // blinky: straight at PacMan
                return pt;
        }
    }
    // Eyes follow a true shortest path home (breadth-first search). The greedy "closest tile" rule
    // used for live ghosts can circle forever in some mazes.
    function homeStep(g) {
        const a = g.a, seen = {}, queue = [];
        seen[a.col + ',' + a.row] = true;
        const visit = (col, row, first) => {
            DIR_ORDER.forEach((name) => {
                const d = DIRS[name], r = row + d.y;
                if (!walkable(col + d.x, r, g)) return;
                const cl = wrapCol(col + d.x, r), key = cl + ',' + r;
                if (seen[key]) return;
                seen[key] = true;
                queue.push({ col: cl, row: r, first: first || d });
            });
        };
        visit(a.col, a.row, null);
        for (let i = 0; i < queue.length; i++) {
            const q = queue[i];
            if (q.col === g.start.col && q.row === g.start.row) return q.first;
            visit(q.col, q.row, q.first);
        }
        return null;
    }
    function ghostArrive(g) {
        const a = g.a;
        if (g.waiting) { a.dir = null; return; }
        if (g.eaten && a.col === g.start.col && a.row === g.start.row) {
            g.eaten = false; g.fright = false;       // back home: revive
            a.dir = null;
        }
        if (g.eaten) {
            const home = homeStep(g);
            if (home) { a.dir = home; return; }
        }
        const opts = [];
        DIR_ORDER.forEach((name) => {
            const d = DIRS[name];
            if (a.dir && sameDir(d, opposite(a.dir))) return;      // no U-turns
            if (walkable(a.col + d.x, a.row + d.y, g)) opts.push(d);
        });
        if (!opts.length && a.dir) opts.push(opposite(a.dir));
        if (!opts.length) { a.dir = null; return; }
        const inHouse = level.house[a.row][a.col];
        let pick;
        if (g.fright && !g.eaten && !inHouse) {
            pick = opts[Math.floor(Math.random() * opts.length)];
        } else {
            let target;
            if (g.eaten) target = g.start;                                   // only if no path was found
            else if (inHouse && level.exit) target = level.exit;            // head for the door
            else target = PHASES[phaseIndex][0] === 'scatter' ? scatterTarget(g) : chaseTarget(g);
            let best = Infinity;
            opts.forEach((d) => {
                const dx = (a.col + d.x) - target.col, dy = (a.row + d.y) - target.row;
                const dist = dx * dx + dy * dy;
                if (dist < best) { best = dist; pick = d; }
            });
        }
        a.dir = pick;
    }
    function ghostSpeed(g) {
        if (g.eaten) return EATEN_SPEED;
        const base = GHOST_LEVEL_SPEED[Math.min(levelIndex, GHOST_LEVEL_SPEED.length - 1)] * diff().ghostSpeed;
        if (g.fright) return Math.min(FRIGHT_SPEED, base * 0.6);    // scared ghosts are always slower
        let s = Math.min(6.2, base);
        if (g.id === 'blinky') {            // "Cruise Elroy": speeds up when few pellets remain
            const left = pelletsLeft / pelletsTotal;
            if (left < 0.1) s *= 1.15; else if (left < 0.2) s *= 1.07;
        }
        const t = nearestTile(g.a);
        if (level.tunnelRows[t.row] && (t.col < 3 || t.col > level.cols - 4)) s *= 0.6;   // slow in tunnels
        return s;
    }
    function startFright() {
        const dur = Math.max(2, diff().fright * Math.pow(0.92, levelIndex));
        frightTimer = dur;
        ghostCombo = 0;
        ghosts.forEach((g) => {
            if (g.eaten || g.waiting) return;
            if (!g.fright) reverseActor(g.a);
            g.fright = true;
        });
        audio.music.setMode('scared');
    }
    function endFright() {
        ghosts.forEach((g) => { g.fright = false; });
        audio.music.setMode('normal');
    }
    function updateGhosts(dt) {
        // scatter/chase timeline (paused while frightened)
        if (frightTimer > 0) {
            frightTimer -= dt;
            if (frightTimer <= 0) { frightTimer = 0; endFright(); }
        } else if (phaseIndex < PHASES.length - 1) {
            phaseTimer -= dt;
            if (phaseTimer <= 0) {
                phaseIndex++;
                setPhaseTimer();
                ghosts.forEach((g) => { if (!g.waiting && !g.eaten && !g.fright) reverseActor(g.a); });
            }
        }
        ghosts.forEach((g) => {
            g.wobble += dt * 6;
            if (g.waiting) {
                g.releaseAt -= dt;
                if (g.releaseAt <= 0) g.waiting = false;
                return;
            }
            advance(g.a, ghostSpeed(g) * dt, () => ghostArrive(g));
        });
    }
    function setPhaseTimer() {
        const p = PHASES[phaseIndex];
        const mul = p[0] === 'scatter' ? diff().scatterMul : diff().chaseMul;
        phaseTimer = p[1] * mul;
    }

    // ---- fruit ------------------------------------------------------------------------
    function maybeSpawnFruit() {
        const eaten = pelletsTotal - pelletsLeft;
        const thresholds = [Math.floor(pelletsTotal / 3), Math.floor(pelletsTotal * 2 / 3)];
        if (fruitSpawned < 2 && !fruit && eaten >= thresholds[fruitSpawned]) {
            fruitSpawned++;
            const kind = level.def.fruit || 'cherry';
            const f = FRUITS[kind] || { points: 100 };
            fruit = { kind: kind, points: f.points, life: 10, col: level.fruitTile.col, row: level.fruitTile.row };
        }
    }

    // ---- scoring / lives --------------------------------------------------------------
    function addScore(n) {
        score += n;
        while (score >= nextExtraLife) {
            nextExtraLife += EXTRA_LIFE_EVERY;
            if (lives < 9) { lives++; audio.sfx('extraLife'); addPopup(level.cols * TILE / 2, level.rows * TILE / 2, '1UP!', { color: '#7dff7d', size: 54, life: 1.9, rings: 3, stars: 28, flash: true }); }
        }
        updateHud();
    }
    function updateHud() {
        if (!el.score) return;
        el.score.textContent = score;
        const hs = Math.max(score, store.getHighScore(settings.difficulty) || 0);
        if (el.hi) el.hi.textContent = hs;
        if (el.level) el.level.textContent = levelIndex + 1;
        if (el.lives) {
            el.lives.textContent = '';
            const shown = Math.max(0, lives);
            for (let i = 0; i < shown; i++) el.lives.appendChild(iconCanvas(24, (cx, x, y) => drawPacShape(cx, x, y, 9, 0.55, 0, '#ffe14d')));
        }
        if (el.fruit) {
            el.fruit.textContent = '';
            const from = Math.max(0, levelIndex - 5);
            for (let i = from; i <= levelIndex && LEVELS[i]; i++) {
                const kind = LEVELS[i].fruit || 'cherry';
                el.fruit.appendChild(iconCanvas(28, (cx, x, y) => drawFruit(cx, kind, x, y, 22)));
            }
        }
    }
    function iconCanvas(size, painter) {
        const cv = document.createElement('canvas');
        cv.width = size; cv.height = size;
        cv.className = 'icon';
        cv.style.width = size + 'px'; cv.style.height = size + 'px';
        cv.style.verticalAlign = 'middle'; cv.style.marginRight = '2px';
        painter(cv.getContext('2d'), size / 2, size / 2);
        return cv;
    }

    // ---- drawing ----------------------------------------------------------------------
    function drawPacShape(g, x, y, r, mouth, rotation, color) {
        g.save();
        g.translate(x, y);
        g.rotate(rotation);
        g.beginPath();
        g.arc(0, 0, r, mouth, Math.PI * 2 - mouth);
        g.lineTo(0, 0);
        g.closePath();
        g.fillStyle = color;
        g.fill();
        g.restore();
    }
    function dirAngle(d) {
        if (!d) return 0;
        if (d.x > 0) return 0;
        if (d.x < 0) return Math.PI;
        return d.y > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    let lastPacAngle = 0;
    function drawPac() {
        const p = actorPos(pac);
        if (pac.dir) lastPacAngle = dirAngle(pac.dir);
        let mouth, color = '#ffe14d';
        if (rainbow) color = 'hsl(' + ((clock * 360) % 360) + ',100%,55%)';
        if (state === 'dying') {
            const k = Math.min(1, stateTimer / 1.4);
            mouth = 0.25 + k * (Math.PI - 0.25);
            if (k >= 1) return;
        } else {
            mouth = pac.dir ? Math.abs(Math.sin(clock * 16)) * 0.75 + 0.05 : 0.3;
        }
        wrapDraw(p.x, (x) => drawPacShape(c, x, p.y, 15, mouth, lastPacAngle, color));
    }
    // draw twice near the tunnel edges so wrapping looks seamless
    function wrapDraw(x, fn) {
        const W = level.cols * TILE;
        fn(x);
        if (x < TILE) fn(x + W);
        else if (x > W - TILE) fn(x - W);
    }
    function drawGhost(g) {
        const p = actorPos(g.a);
        const bob = g.waiting ? Math.sin(g.wobble) * 3 : 0;
        const flash = g.fright && frightTimer < 1.6 && Math.floor(clock * 8) % 2 === 0;
        wrapDraw(p.x, (x) => {
            const y = p.y + bob, r = 15;
            if (!g.eaten) {
                c.beginPath();
                c.arc(x, y - 1, r, Math.PI, 0);
                c.lineTo(x + r, y + r);
                const w = (2 * r) / 3, off = Math.sin(g.wobble * 2) * 1.5;
                for (let i = 0; i < 3; i++) {
                    const bx = x + r - i * w;
                    c.quadraticCurveTo(bx - w * 0.25, y + r - 5 + off, bx - w / 2, y + r);
                    c.quadraticCurveTo(bx - w * 0.75, y + r - 5 - off, bx - w, y + r);
                }
                c.closePath();
                c.fillStyle = g.fright ? (flash ? '#ffffff' : '#2a35ff') : g.color;
                c.fill();
            }
            if (g.fright && !g.eaten) {           // scared face
                c.fillStyle = flash ? '#e0242c' : '#ffd0c0';
                c.fillRect(x - 6, y - 4, 3, 3);
                c.fillRect(x + 3, y - 4, 3, 3);
                c.strokeStyle = c.fillStyle;
                c.lineWidth = 2;
                c.beginPath();
                c.moveTo(x - 8, y + 6);
                for (let i = 0; i < 4; i++) c.lineTo(x - 8 + (i + 1) * 4, y + (i % 2 === 0 ? 3 : 7));
                c.stroke();
            } else {                               // eyes that look where the ghost is heading
                const d = g.a.dir || { x: 0, y: 0 };
                [-5.5, 5.5].forEach((ex) => {
                    c.fillStyle = '#fff';
                    c.beginPath(); c.ellipse(x + ex, y - 4, 4.2, 5.2, 0, 0, Math.PI * 2); c.fill();
                    c.fillStyle = '#1b2cff';
                    c.beginPath(); c.arc(x + ex + d.x * 2, y - 4 + d.y * 2.5, 2.2, 0, Math.PI * 2); c.fill();
                });
            }
        });
    }
    function drawFruit(g, kind, x, y, size) {
        const s = size / 24;
        g.save();
        g.translate(x, y);
        g.scale(s, s);
        g.lineCap = 'round';
        switch (kind) {
            case 'strawberry':
                g.fillStyle = '#e8213b';
                g.beginPath(); g.moveTo(-10, -5); g.quadraticCurveTo(0, -11, 10, -5); g.quadraticCurveTo(8, 7, 0, 12); g.quadraticCurveTo(-8, 7, -10, -5); g.fill();
                g.fillStyle = '#ffe98a';
                [[-4, -1], [3, -2], [0, 3], [-5, 4], [5, 4]].forEach((p) => g.fillRect(p[0], p[1], 1.8, 2.4));
                g.fillStyle = '#2fbf4a';
                g.beginPath(); g.moveTo(-7, -7); g.lineTo(0, -12); g.lineTo(7, -7); g.lineTo(2, -5); g.lineTo(0, -8); g.lineTo(-2, -5); g.fill();
                break;
            case 'orange':
                g.fillStyle = '#ff9d1c'; g.beginPath(); g.arc(0, 2, 10, 0, Math.PI * 2); g.fill();
                g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(-3, -1, 3, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#2fbf4a'; g.beginPath(); g.ellipse(3, -9, 5, 2.5, -0.5, 0, Math.PI * 2); g.fill();
                break;
            case 'apple':
                g.fillStyle = '#e12525';
                g.beginPath(); g.arc(-4, 2, 8, 0, Math.PI * 2); g.arc(4, 2, 8, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#7a4a1a'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -5); g.lineTo(1, -10); g.stroke();
                g.fillStyle = '#2fbf4a'; g.beginPath(); g.ellipse(5, -9, 4.5, 2.2, -0.4, 0, Math.PI * 2); g.fill();
                g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(-6, 0, 2.5, 0, Math.PI * 2); g.fill();
                break;
            case 'melon':
                g.fillStyle = '#3fae3a'; g.beginPath(); g.arc(0, 1, 11, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#1d6e22'; g.lineWidth = 1.6;
                for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * 4, -9); g.quadraticCurveTo(i * 6, 1, i * 4, 11); g.stroke(); }
                g.strokeStyle = '#7a4a1a'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -10); g.lineTo(0, -13); g.stroke();
                break;
            case 'bell':
                g.fillStyle = '#ffd21c';
                g.beginPath(); g.moveTo(-10, 8); g.quadraticCurveTo(-8, -1, -6, -6); g.quadraticCurveTo(0, -13, 6, -6); g.quadraticCurveTo(8, -1, 10, 8); g.closePath(); g.fill();
                g.fillStyle = '#b8860b'; g.fillRect(-11, 7, 22, 3);
                g.fillStyle = '#7a4a1a'; g.beginPath(); g.arc(0, 12, 2.6, 0, Math.PI * 2); g.fill();
                g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(-5, -4, 2, 8);
                break;
            default: // cherry
                g.strokeStyle = '#2f7d32'; g.lineWidth = 1.8;
                g.beginPath(); g.moveTo(-6, 4); g.quadraticCurveTo(-3, -6, 3, -11); g.moveTo(6, 5); g.quadraticCurveTo(5, -4, 3, -11); g.stroke();
                g.fillStyle = '#2fbf4a'; g.beginPath(); g.ellipse(7, -10, 5, 2.4, -0.3, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#d4162b';
                g.beginPath(); g.arc(-6, 6, 5.5, 0, Math.PI * 2); g.arc(6, 7, 5.5, 0, Math.PI * 2); g.fill();
                g.fillStyle = 'rgba(255,255,255,.45)';
                g.beginPath(); g.arc(-8, 4, 1.6, 0, Math.PI * 2); g.arc(4, 5, 1.6, 0, Math.PI * 2); g.fill();
        }
        g.restore();
    }
    function burst(x, y, color, n) {
        for (let i = 0; i < n; i++) {
            const ang = rand(0, Math.PI * 2), sp = rand(40, 190);
            particles.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: rand(0.35, 0.8), max: 0.8, color: color, size: rand(2, 4.5) });
        }
    }
    function easeOutBack(t) { const c1 = 2.2, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
    function starBurst(x, y, color, n) {
        const colors = [color, '#ffffff', '#ffe14d'];
        for (let i = 0; i < n; i++) {
            const ang = rand(0, Math.PI * 2), sp = rand(80, 300);
            particles.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: rand(0.5, 1.1), max: 1.1,
                             color: colors[i % 3], size: rand(2.5, 5), star: true, rot: rand(0, 6), vr: rand(-9, 9) });
        }
    }
    // Reward popup: big number that bounces in, with shockwave rings, a star burst and a HUD pulse.
    function addPopup(x, y, text, o) {
        o = o || {};
        const size = o.size || 24, life = o.life || 1.3;
        const mx = Math.min(level.cols * TILE / 2, size * text.length * 0.42 + 10);
        x = Math.max(mx, Math.min(level.cols * TILE - mx, x));
        y = Math.max(size, Math.min(level.rows * TILE - size, y));
        popups.push({ x: x, y: y, text: text, color: o.color || '#ffffff', size: size, life: life, max: life, rise: o.rise == null ? 38 : o.rise });
        for (let i = 0; i < (o.rings || 0); i++) {
            rings.push({ x: x, y: y, r: 8, grow: 55 + size * 1.4 + i * 22, delay: i * 0.13, life: 0.6, max: 0.6, color: o.color || '#ffffff' });
        }
        if (o.stars) starBurst(x, y, o.color || '#ffffff', o.stars);
        if (o.flash) flash = { life: 0.4, max: 0.4, color: o.color || '#ffffff' };
        pulseHud();
    }
    // quick scale pulse on the HUD score number (Web Animations API, no CSS needed)
    function pulseHud() {
        const now = performance.now();
        if (!el.score || !el.score.animate || now - lastHudPulse < 90) return;
        lastHudPulse = now;
        try {
            el.score.style.display = 'inline-block';
            el.score.animate([{ transform: 'scale(1.7)', filter: 'brightness(2.2)' }, { transform: 'scale(1)', filter: 'brightness(1)' }],
                             { duration: 300, easing: 'ease-out' });
        } catch (e) { /* ignore */ }
    }
    function render() {
        if (!level) return;
        const w = level.cols * TILE, h = level.rows * TILE;
        if (el.canvas.width !== w || el.canvas.height !== h) { el.canvas.width = w; el.canvas.height = h; }
        c.clearRect(0, 0, w, h);
        const pal = THEME_PALETTE[currentTheme()] || THEME_PALETTE.classic;
        // pellets
        for (let r = 0; r < level.rows; r++) {
            for (let col = 0; col < level.cols; col++) {
                const v = pellets[r][col];
                if (!v) continue;
                const x = (col + 0.5) * TILE, y = (r + 0.5) * TILE;
                c.beginPath();
                if (v === 1) {
                    c.fillStyle = pal.pellet;
                    c.arc(x, y, 3, 0, Math.PI * 2);
                } else {
                    c.fillStyle = pal.power;
                    c.shadowColor = pal.power; c.shadowBlur = 10;
                    c.arc(x, y, 7 + Math.sin(clock * 8) * 1.5, 0, Math.PI * 2);
                }
                c.fill();
                c.shadowBlur = 0;
            }
        }
        // fruit
        if (fruit && !(fruit.life < 2 && Math.floor(clock * 8) % 2 === 0)) {
            drawFruit(c, fruit.kind, (fruit.col + 0.5) * TILE, (fruit.row + 0.5) * TILE + Math.sin(clock * 4) * 2, 30);
        }
        if (state !== 'menu') {
            if (!(state === 'dying' && stateTimer > 1.4)) drawPac();
            if (state !== 'dying' && state !== 'levelclear') ghosts.forEach(drawGhost);
        } else {
            ghosts.forEach(drawGhost);
            drawPac();
        }
        // rings (shockwaves)
        rings.forEach((rg) => {
            if (rg.delay > 0) return;
            const k = 1 - rg.life / rg.max;
            c.globalAlpha = Math.max(0, 1 - k);
            c.strokeStyle = rg.color;
            c.lineWidth = 6 * (1 - k) + 1;
            c.shadowColor = rg.color; c.shadowBlur = 14;
            c.beginPath(); c.arc(rg.x, rg.y, rg.r + rg.grow * k, 0, Math.PI * 2); c.stroke();
        });
        c.shadowBlur = 0; c.globalAlpha = 1;
        // particles (squares and spinning 4-point stars)
        particles.forEach((p) => {
            c.globalAlpha = Math.max(0, p.life / p.max);
            c.fillStyle = p.color;
            if (p.star) {
                c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
                const r = p.size * 1.6;
                c.beginPath();
                c.moveTo(0, -r); c.lineTo(r * 0.28, -r * 0.28); c.lineTo(r, 0); c.lineTo(r * 0.28, r * 0.28);
                c.lineTo(0, r); c.lineTo(-r * 0.28, r * 0.28); c.lineTo(-r, 0); c.lineTo(-r * 0.28, -r * 0.28);
                c.closePath(); c.fill(); c.restore();
            } else {
                c.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }
        });
        c.globalAlpha = 1;
        // big animated score popups: bounce in, glow, float up, fade out
        popups.forEach((p) => {
            const k = 1 - p.life / p.max;                       // 0 -> 1 over the popup's life
            const pop = k < 0.2 ? easeOutBack(k / 0.2) : 1 + Math.sin((k - 0.2) * 9) * 0.04 * (1 - k);
            const alpha = p.life < 0.45 ? p.life / 0.45 : 1;
            c.save();
            c.translate(p.x, p.y);
            c.scale(pop, pop);
            c.globalAlpha = Math.max(0, alpha);
            c.font = '900 ' + p.size + 'px "Righteous", "Trebuchet MS", Impact, sans-serif';
            c.textAlign = 'center'; c.textBaseline = 'middle';
            c.lineJoin = 'round';
            c.shadowColor = p.color; c.shadowBlur = p.size * 0.7;      // glow
            c.lineWidth = Math.max(4, p.size / 4); c.strokeStyle = '#120c2a';
            c.strokeText(p.text, 0, 0);
            const grad = c.createLinearGradient(0, -p.size / 2, 0, p.size / 2);
            grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.45, p.color); grad.addColorStop(1, p.color);
            c.shadowBlur = 0;
            c.fillStyle = grad;
            c.fillText(p.text, 0, 0);
            c.restore();
        });
        c.globalAlpha = 1;
        // screen-edge glow for the big rewards
        if (flash) {
            c.save();
            c.globalAlpha = Math.max(0, flash.life / flash.max) * 0.85;
            c.strokeStyle = flash.color; c.shadowColor = flash.color; c.shadowBlur = 40;
            c.lineWidth = 16;
            c.strokeRect(4, 4, w - 8, h - 8);
            c.restore();
        }
        c.globalAlpha = 1;
    }
    function updateEffects(dt) {
        particles = particles.filter((p) => {
            p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
            if (p.star) p.rot += p.vr * dt;
            return p.life > 0;
        });
        popups = popups.filter((p) => { p.life -= dt; p.y -= p.rise * dt; return p.life > 0; });
        rings = rings.filter((rg) => { if (rg.delay > 0) { rg.delay -= dt; return true; } rg.life -= dt; return rg.life > 0; });
        if (flash) { flash.life -= dt; if (flash.life <= 0) flash = null; }
        if (shake > 0) {
            shake = Math.max(0, shake - dt);
            const m = shake * 40;
            el.stage.style.transform = 'translate(' + rand(-m, m).toFixed(1) + 'px,' + rand(-m, m).toFixed(1) + 'px)';
            if (shake === 0) el.stage.style.transform = '';
        }
    }

    // ---- game flow --------------------------------------------------------------------
    function setState(s) {
        prevState = state;
        state = s;
        stateTimer = 0;
        el.app.setAttribute('data-state', s);
    }
    function say(text) {
        if (!el.status) return;
        el.status.textContent = text || '';
        el.status.classList.toggle('show', !!text);
    }
    function showPanel(id) {
        if (!el.overlay) return;
        el.overlay.classList.toggle('show', !!id);
        el.panels.forEach((p) => p.classList.toggle('active', p.id === id));
        if (id) {
            const panel = document.getElementById(id);
            const focusMe = panel && (panel.querySelector('[autofocus]') || panel.querySelector('input[type=text], button'));
            if (focusMe) setTimeout(() => { try { focusMe.focus(); } catch (e) { /* ignore */ } }, 30);
        }
    }
    function applyTheme() {
        const th = currentTheme();
        el.app.setAttribute('data-theme', th);
        if (el.themeSelect) el.themeSelect.value = settings.theme;
    }
    function setupLevel(index, keepScore) {
        levelIndex = index % LEVELS.length;
        level = parseLevel(levelIndex);
        el.stage.style.setProperty('--cols', level.cols);
        el.stage.style.setProperty('--rows', level.rows);
        el.maze.width = level.cols * TILE; el.maze.height = level.rows * TILE;
        el.canvas.width = level.cols * TILE; el.canvas.height = level.rows * TILE;
        applyTheme();
        drawMaze();
        fruit = null; fruitSpawned = 0;
        resetActors();
        if (!keepScore) updateHud();
    }
    function resetActors() {
        pac = makeActor(level.start);
        pac.dir = null;
        ghosts = makeGhosts();
        input.want = null;
        phaseIndex = 0;
        setPhaseTimer();
        frightTimer = 0;
        ghostCombo = 0;
        lastPacAngle = 0;
        audio.music.setMode('normal');
    }
    function newGame() {
        audio.init();
        score = 0;
        lives = diff().lives;
        nextExtraLife = EXTRA_LIFE_EVERY;
        particles = []; popups = []; rings = []; flash = null;
        setupLevel(0);
        showPanel(null);
        beginReady(true);
        audio.music.start(levelIndex);
        audio.music.setIntensity(0);
        updateHud();
    }
    function beginReady(withJingle) {
        setState('ready');
        say('READY!');
        if (withJingle) audio.sfx('levelStart');
        stateTimer = withJingle ? 0 : 0.8;   // after a death the pause is shorter
    }
    function startPlaying() {
        say('');
        setState('playing');
        audio.music.setMode('normal');
    }
    function nextLevel() {
        if (levelIndex + 1 >= LEVELS.length) { finishGame(true); return; }
        setupLevel(levelIndex + 1);
        audio.music.start(levelIndex);
        audio.music.setIntensity(0);
        say('LEVEL ' + (levelIndex + 1));
        setState('ready');
        audio.sfx('levelStart');
        setTimeout(() => { if (state === 'ready') say('READY!'); }, 900);
    }
    function loseLife() {
        audio.music.stop();
        audio.sfx('death');
        shake = 0.35;
        lives--;
        updateHud();
        setState('dying');
    }
    function finishGame(won) {
        audio.music.stop();
        say('');
        if (won) { score += lives * 1000; addPopup(level.cols * TILE / 2, level.rows * TILE / 2, 'BONUS +' + (lives * 1000), { color: '#ffe14d', size: 48, life: 2.6, rings: 3, stars: 30, flash: true }); updateHud(); }
        else audio.sfx('gameOver');
        setState(won ? 'won' : 'gameover');
        if (won) audio.sfx('levelClear');
        const title = won ? 'YOU WIN!' : 'GAME OVER';
        setTimeout(() => {
            if (state !== 'gameover' && state !== 'won') return;
            if (!cheated && store.isHighScore(settings.difficulty, score)) {
                const list = store.getScores(settings.difficulty) || [];
                let rank = 0;
                while (rank < list.length && list[rank].score >= score) rank++;
                if (el.finalScore) el.finalScore.textContent = score;
                if (el.finalRank) el.finalRank.textContent = '#' + (rank + 1);
                if (el.nameInput) el.nameInput.value = '';
                el.namePanelTitle = title;
                showPanel('namePanel');
            } else {
                showGameOver(title, null);
            }
        }, won ? 2200 : 1800);
    }
    function showGameOver(title, rank) {
        if (el.goTitle) el.goTitle.textContent = title;
        if (el.goScore) el.goScore.textContent = score + (rank != null ? '  (rank #' + (rank + 1) + ')' : '') + (cheated ? '  (cheat mode: not saved)' : '');
        showPanel('gameOverPanel');
    }
    function submitName() {
        const name = (el.nameInput && el.nameInput.value) || 'AAA';
        const rank = store.addScore(settings.difficulty, { name: name, score: score, level: levelIndex + 1 });
        updateHud();
        showGameOver(state === 'won' ? 'YOU WIN!' : 'GAME OVER', rank);
    }
    function renderScores(which) {
        const d = which || settings.difficulty;
        if (!el.scoresList) return;
        el.scoresList.textContent = '';
        const list = store.getScores(d) || [];
        if (!list.length) {
            const li = document.createElement('li');
            li.textContent = 'No scores yet. Be the first!';
            el.scoresList.appendChild(li);
        }
        list.forEach((s) => {
            const li = document.createElement('li');
            const parts = [['name', s.name], ['score', String(s.score)], ['lvl', 'L' + s.level]];
            parts.forEach((pt) => {
                const sp = document.createElement('span');
                sp.className = pt[0];
                sp.textContent = pt[1];
                li.appendChild(sp);
            });
            el.scoresList.appendChild(li);
        });
        Array.prototype.forEach.call(document.querySelectorAll('#scoresPanel .tab'), (t) => {
            const on = t.getAttribute('data-diff') === d;
            t.classList.toggle('active', on);
            t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
    }
    function goMenu() {
        audio.music.stop();
        say('');
        setState('menu');
        setupLevel(0);
        showPanel('menuPanel');
        syncMenu();
    }
    function syncMenu() {
        const radios = document.querySelectorAll('input[name=difficulty]');
        Array.prototype.forEach.call(radios, (r) => { r.checked = r.value === settings.difficulty; });
        if (el.themeSelect) el.themeSelect.value = settings.theme;
        if (el.muteBtn) el.muteBtn.textContent = audio.isMuted() ? 'Sound: off' : 'Sound: on';
        updateHud();
    }
    function togglePause() {
        if (state === 'playing') {
            setState('paused'); say('PAUSED'); audio.music.setMode('paused');
        } else if (state === 'paused') {
            say(''); setState('playing'); audio.music.setMode(frightTimer > 0 ? 'scared' : 'normal');
        }
    }
    function toggleMute() {
        const m = audio.toggleMute();
        settings = store.saveSettings({ muted: m });
        syncMenu();
    }
    function cycleTheme() {
        const order = ['auto'].concat(THEMES);
        const i = order.indexOf(settings.theme);
        settings = store.saveSettings({ theme: order[(i + 1) % order.length] });
        applyTheme();
        if (state === 'playing' || state === 'paused') {
            const t = currentTheme();
            addPopup(level.cols * TILE / 2, 30, (settings.theme === 'auto' ? 'THEME: AUTO' : 'THEME: ' + t.toUpperCase()), { color: '#ffffff', size: 22, life: 1.2, rise: 0 });
        }
        syncMenu();
    }

    // ---- main update ------------------------------------------------------------------
    function update(dt) {
        clock += dt;
        updateEffects(dt);
        if (!level) return;
        if (freezeTimer > 0) { freezeTimer -= dt; return; }
        stateTimer += dt;
        switch (state) {
            case 'ready':
                if (stateTimer >= 2.0 || (stateTimer >= 0.8 && prevState === 'dying')) startPlaying();
                break;
            case 'playing':
                updatePac(dt);
                updateGhosts(dt);
                if (fruit) { fruit.life -= dt; if (fruit.life <= 0) fruit = null; }
                checkCollisions();
                if (state === 'playing' && pelletsLeft <= 0) levelClear();
                break;
            case 'dying':
                if (stateTimer >= 1.9) {
                    if (lives > 0) { resetActors(); fruit = null; audio.music.start(levelIndex); beginReady(false); }
                    else finishGame(false);
                }
                break;
            case 'levelclear': {
                const flash = Math.floor(stateTimer * 6) % 2 === 0;
                el.maze.classList.toggle('flash', flash);
                if (stateTimer >= 2.2) { el.maze.classList.remove('flash'); nextLevel(); }
                break;
            }
            default:
                break;
        }
    }
    function levelClear() {
        audio.music.stop();
        audio.sfx('levelClear');
        fruit = null;
        const cx = level.cols * TILE / 2, cy = level.rows * TILE / 2;
        addPopup(cx, cy, 'LEVEL CLEAR!', { color: '#ffffff', size: 56, life: 2.1, rings: 3, stars: 30, flash: true });
        for (let i = 0; i < 4; i++) burst(cx + rand(-120, 120), cy + rand(-80, 80), ['#ffe14d', '#ff4df0', '#4dffea', '#ffffff'][i % 4], 16);
        setState('levelclear');
    }
    function checkCollisions() {
        const p = actorPos(pac);
        for (let i = 0; i < ghosts.length; i++) {
            const g = ghosts[i];
            if (g.waiting && !(g.a.dir)) { /* still collides while standing at start */ }
            if (g.eaten) continue;
            const q = actorPos(g.a);
            if (Math.hypot(p.x - q.x, p.y - q.y) < TILE * 0.55) {
                if (g.fright) {
                    g.eaten = true; g.fright = false;
                    const pts = GHOST_BASE_POINTS * Math.pow(2, Math.min(ghostCombo, 3));
                    ghostCombo++;
                    addScore(pts);
                    { const k = Math.min(ghostCombo - 1, 3);
                      addPopup(q.x, q.y - 6, '+' + pts, { color: ['#4dffea', '#7dffb0', '#ffe14d', '#ff5ad9'][k], size: [28, 34, 42, 52][k], life: 1.4, rings: 1 + k, stars: 8 + k * 6, flash: k >= 3 }); }
                    burst(q.x, q.y, g.color === '#2a35ff' ? '#4d6bff' : g.color, 16);
                    audio.sfx('eatGhost');
                    freezeTimer = 0.28;
                    if (!ghosts.some((x) => x.fright)) { frightTimer = 0; audio.music.setMode('normal'); }
                } else if (!godMode) {
                    loseLife();
                    return;
                }
            }
        }
    }

    // ---- input ------------------------------------------------------------------------
    function setWant(name) {
        input.want = DIRS[name] || null;
    }
    function typingTarget(t) {
        return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
    }
    function onKeyDown(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const key = e.key;
        // easter egg
        const expect = rainbowCode[rainbowPos];
        if (key === expect || key.toLowerCase() === expect) {
            rainbowPos++;
            if (rainbowPos === rainbowCode.length) { rainbowPos = 0; activateRainbow(); }
        } else {
            rainbowPos = (key === rainbowCode[0]) ? 1 : 0;
        }
        if (typingTarget(e.target)) {
            if (key === 'Enter' && e.target === el.nameInput) { e.preventDefault(); submitName(); }
            return;
        }
        const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
        if (map[key]) {
            e.preventDefault();
            setWant(map[key]);
            return;
        }
        switch (key) {
            case ' ': case 'p': case 'P':
                if (e.target && e.target.tagName === 'BUTTON' && key === ' ') return;   // let buttons handle Space
                e.preventDefault();
                togglePause();
                break;
            case 'r': case 'R':
                if (state !== 'menu') { cheated = false; rainbow = false; newGame(); }
                break;
            case 'm': case 'M': toggleMute(); break;
            case 't': case 'T': cycleTheme(); break;
            case 'Escape':
                if (state === 'playing') togglePause();
                else if (state === 'paused') goMenu();
                else if (el.overlay.classList.contains('show') && state === 'menu') showPanel('menuPanel');
                break;
            case 'Enter':
                if (state === 'menu' && e.target === document.body && el.overlay.classList.contains('show')) { e.preventDefault(); startFromMenu(); }
                break;
            default: break;
        }
    }
    function activateRainbow() {
        rainbow = true;
        cheated = true;
        if (level) {
            lives = Math.min(9, lives + 3);
            updateHud();
            addPopup(level.cols * TILE / 2, level.rows * TILE / 2, 'RAINBOW MODE! +3 lives', { color: '#ff4df0', size: 36, life: 2.6, rings: 3, stars: 30, flash: true });
            burst(level.cols * TILE / 2, level.rows * TILE / 2, '#ff4df0', 30);
        }
        audio.sfx('extraLife');
    }
    function startFromMenu() {
        const checked = document.querySelector('input[name=difficulty]:checked');
        if (checked) settings = store.saveSettings({ difficulty: checked.value });
        cheated = false; rainbow = false;
        newGame();
    }
    function bindUi() {
        document.addEventListener('keydown', onKeyDown);
        const on = (sel, ev, fn) => { const n = $(sel); if (n) n.addEventListener(ev, fn); };
        on('#startBtn', 'click', () => { audio.sfx('select'); startFromMenu(); });
        on('#scoresBtn', 'click', () => { audio.init(); audio.sfx('select'); renderScores(); showPanel('scoresPanel'); });
        on('#closeScoresBtn', 'click', () => showPanel(state === 'menu' ? 'menuPanel' : 'gameOverPanel'));
        on('#muteBtn', 'click', () => { audio.init(); toggleMute(); });
        on('#btnMute', 'click', () => { audio.init(); toggleMute(); });
        on('#btnPause', 'click', () => togglePause());
        on('#playAgainBtn', 'click', () => { cheated = false; rainbow = false; newGame(); });
        on('#menuBtn', 'click', goMenu);
        on('#nameSubmit', 'click', submitName);
        if (el.themeSelect) el.themeSelect.addEventListener('change', () => {
            settings = store.saveSettings({ theme: el.themeSelect.value });
            applyTheme();
        });
        Array.prototype.forEach.call(document.querySelectorAll('input[name=difficulty]'), (r) => {
            r.addEventListener('change', () => { settings = store.saveSettings({ difficulty: r.value }); updateHud(); });
        });
        Array.prototype.forEach.call(document.querySelectorAll('#scoresPanel .tab'), (t) => {
            t.addEventListener('click', () => renderScores(t.getAttribute('data-diff')));
        });
        Array.prototype.forEach.call(document.querySelectorAll('#touchControls [data-dir]'), (b) => {
            const go = (ev) => { ev.preventDefault(); audio.init(); setWant(b.getAttribute('data-dir')); };
            b.addEventListener('pointerdown', go);
        });
        // swipe anywhere on the stage
        let sx = 0, sy = 0, tracking = false;
        el.stage.style.touchAction = 'none';
        el.stage.addEventListener('pointerdown', (e) => {
            if (e.target.closest && e.target.closest('#overlay.show')) return;
            sx = e.clientX; sy = e.clientY; tracking = true;
            audio.init();
        });
        el.stage.addEventListener('pointermove', (e) => {
            if (!tracking) return;
            const dx = e.clientX - sx, dy = e.clientY - sy;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
            setWant(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
            sx = e.clientX; sy = e.clientY;   // allow chained swipes without lifting
        });
        const stop = () => { tracking = false; };
        el.stage.addEventListener('pointerup', stop);
        el.stage.addEventListener('pointercancel', stop);
        // tap the stage while paused to resume (touch users have no Space key)
        el.stage.addEventListener('click', () => { if (state === 'paused') togglePause(); });
        if ('ontouchstart' in window || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) el.app.classList.add('touch');
        document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') togglePause(); });
    }

    // ---- loop -------------------------------------------------------------------------
    let last = 0;
    function frame(ts) {
        requestAnimationFrame(frame);
        const dt = Math.min(0.05, (ts - last) / 1000 || 0);
        last = ts;
        if (state !== 'paused') update(dt);
        render();
    }

    // ---- debug / test hooks -----------------------------------------------------------
    PM.debug = {
        snapshot: function () {
            return {
                state: state, score: score, lives: lives, level: levelIndex, pelletsLeft: pelletsLeft, pelletsTotal: pelletsTotal,
                pac: pac && { col: pac.col, row: pac.row, t: pac.t, dir: pac.dir && (pac.dir.x + ',' + pac.dir.y) },
                ghosts: ghosts.map((g) => ({ id: g.id, col: g.a.col, row: g.a.row, waiting: g.waiting, fright: g.fright, eaten: g.eaten })),
                fruit: fruit && { kind: fruit.kind, life: fruit.life }, phase: PHASES[phaseIndex][0], fright: frightTimer,
                cols: level && level.cols, rows: level && level.rows, theme: currentTheme(), difficulty: settings.difficulty
            };
        },
        clearAllButOne: function () {
            let keep = false;
            for (let r = 0; r < level.rows; r++) for (let col = 0; col < level.cols; col++) {
                if (pellets[r][col] === 1 && !keep) { keep = true; continue; }
                if (pellets[r][col]) { pellets[r][col] = 0; pelletsLeft--; }
            }
        },
        gotoLevel: function (i) { setupLevel(i); beginReady(false); },
        setLives: function (n) { lives = n; updateHud(); },
        killPac: function () { loseLife(); },
        scare: function () { startFright(); },
        setPacTile: function (col, row) { pac.col = col; pac.row = row; pac.t = 0; pac.dir = null; },
        setScore: function (n) { score = n; updateHud(); },
        finish: function (won) { finishGame(!!won); },
        setWant: function (name) { setWant(name); },
        pellets: function () {
            const out = [];
            for (let r = 0; r < level.rows; r++) for (let col = 0; col < level.cols; col++) if (pellets[r][col]) out.push([col, r, pellets[r][col]]);
            return out;
        },
        isHouse: function (col, row) { return !!level.house[row][col]; },
        rainbow: function () { return rainbow; },
        god: function (v) { godMode = !!v; }
    };

    // ---- boot -------------------------------------------------------------------------
    function boot() {
        bindDom();
        if (!el.canvas || !el.maze || !LEVELS.length) {
            if (el.status) { el.status.textContent = 'Failed to load game files'; el.status.classList.add('show'); }
            return;
        }
        c = el.canvas.getContext('2d');
        mc = el.maze.getContext('2d');
        settings = store.getSettings();
        audio.setMuted(!!settings.muted);
        bindUi();
        goMenu();
        requestAnimationFrame(frame);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
