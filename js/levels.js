/*
 * levels.js - maze data for the PacMan engine (classic script, no modules).
 *
 * Legend for `rows` (every row of a level has the same length):
 *   '#'  wall (auto-tiled by the engine unless the level has `art`)
 *   '.'  pellet
 *   'o'  power pellet
 *   ' '  walkable, no pellet
 *   'P'  player start (walkable, no pellet; exactly one)
 *   '1'  Blinky start   '2' Pinky start   '3' Inky start   '4' Clyde start
 *        (walkable, no pellet; a level uses ghosts 1..N contiguously).
 *        '1' starts outside the ghost house, just above the door.
 *   'F'  fruit tile (walkable, no pellet; exactly one)
 *   'D'  ghost-house door: ghosts may pass, PacMan never can. The 'house' is
 *        the walkable area that can only be reached through a door.
 *
 * Tunnels: a row whose first AND last characters are both not '#' wraps
 * left <-> right. Size limits: width 11..28, height 11..31, and each level is
 * at least as wide and as tall as the previous one, with a larger area.
 *
 * Optional `art`: same size as `rows`, holding the original game's wall glyphs
 * (- | 1 2 3 4 b [ ] ^ _ + 5 6 7 8) where rows has '#', and ' ' everywhere else.
 * When present the engine draws those pipe images instead of auto-tiling.
 *
 * Level 1 is the original game's `map2`. Levels 2-4 are new mazes built in the
 * style of the arcade mazes. Levels 5 and 6 are inspired by the layout
 * structure of the Ms. Pac-Man (maze 1) and 1980 Pac-Man arcade mazes; no
 * graphics are copied, only the corridor layout.
 * Run `node tools/validate-levels.js --show` after editing.
 */
(function () {
    'use strict';
    const PM = (window.PM = window.PM || {});

    PM.fruits = {
        cherry: { points: 100 },
        strawberry: { points: 300 },
        orange: { points: 500 },
        apple: { points: 700 },
        melon: { points: 1000 },
        bell: { points: 2000 }
    };

    PM.themes = ['classic', 'neon', 'toxic', 'inferno', 'ice', 'mono'];

    PM.levels = [
        {
            // Original map2 from the first version of this game (19x13), with its pipe art.
            // No ghost house in the original: three ghosts start in the lower middle lane.
            name: 'Classic Pipes',
            theme: 'classic',
            fruit: 'cherry',
            headStart: 3,           // gentle start: ghosts wait this many extra seconds
            rows: [
                '###################',
                '#P................#',
                '#.#.###.#.#.###.#.#',
                '#....#.......#....#',
                '#.##...##F##...##.#',
                '#....#.......#....#',
                '#.#.###.#o#.###.#o#',
                '#....#.......#....#',
                '#.##...##.##...##.#',
                '#....#..12 ..#....#',
                '#.#.###.#.#.###.#.#',
                '#.................#',
                '###################'
            ],
            // Original wall glyphs (- | corners 1-4, b, [ ], ^ _ +, 5-8), drawn instead of auto-tiling.
            art: [
                '1-----------------2',
                '|                 |',
                '| b [7] b b [7] b |',
                '|    _       _    |',
                '| []   [] []   [] |',
                '|    ^       ^    |',
                '| b [+] b b [+] b |',
                '|    _       _    |',
                '| []   [] []   [] |',
                '|    ^       ^    |',
                '| b [5] b b [5] b |',
                '|                 |',
                '4-----------------3'
            ]
        },
        {
            // Small arcade-style maze: ghost house with door, one tunnel through the house row.
            name: 'Mini Arcade',
            theme: 'neon',
            fruit: 'strawberry',
            rows: [
                '#####################',
                '#.........#.........#',
                '#o##.####.#.####.##o#',
                '#.##.####.#.####.##.#',
                '#...................#',
                '#.##.#.#######.#.##.#',
                '#....#....#....#....#',
                '####.####.#.####.####',
                '####.#    1    #.####',
                '####.# ###D### #.####',
                '    .  # 2 3 #  .    ',
                '####.# ####### #.####',
                '####.#    F    #.####',
                '####.#.#######.#.####',
                '#o........P........o#',
                '#.##.##.#####.##.##.#',
                '#.##.##.#####.##.##.#',
                '#...................#',
                '#####################'
            ]
        },
        {
            // Arcade-style maze with two tunnels (house row and fruit row).
            name: 'Twin Tunnels',
            theme: 'toxic',
            fruit: 'orange',
            rows: [
                '#######################',
                '#..........#..........#',
                '#o###.####.#.####.###o#',
                '#.###.####.#.####.###.#',
                '#.....................#',
                '#.###.#.#######.#.###.#',
                '#.....#....#....#.....#',
                '#####.####.#.####.#####',
                '#####.#    1    #.#####',
                '#####.# ###D### #.#####',
                '     .  #  2  #  .     ',
                '#####.# #3   4# #.#####',
                '#####.# ####### #.#####',
                '     .#    F    #.     ',
                '#####.#.#######.#.#####',
                '#..........#..........#',
                '#.###.####.#.####.###.#',
                '#o..#......P......#..o#',
                '#.#.##.##.###.##.##.#.#',
                '#.....................#',
                '#######################'
            ]
        },
        {
            // Arcade-style maze modelled on the classic layout, compressed to 25x25.
            name: 'Arcade Junior',
            theme: 'inferno',
            fruit: 'apple',
            rows: [
                '#########################',
                '#...........#...........#',
                '#o####.####.#.####.####o#',
                '#.####.####.#.####.####.#',
                '#.......................#',
                '#.####.#.#######.#.####.#',
                '#.####.#.#######.#.####.#',
                '#......#....#....#......#',
                '######.#### # ####.######',
                '######.#    1    #.######',
                '######.# ###D### #.######',
                '      .  #  2  #  .      ',
                '######.# #3   4# #.######',
                '######.# ####### #.######',
                '######.#    F    #.######',
                '######.# ####### #.######',
                '#...........#...........#',
                '#.####.####.#.####.####.#',
                '#o..#.......P.......#..o#',
                '###.#.###.#####.###.#.###',
                '###.#.###.#####.###.#.###',
                '#.....###...#...###.....#',
                '#.#########.#.#########.#',
                '#.......................#',
                '#########################'
            ]
        },
        {
            // Inspired by the first Ms. Pac-Man maze (layout structure only), centre column
            // merged so it is 27 wide with a single door tile; two tunnels.
            name: 'Ms. Maze 1',
            theme: 'ice',
            fruit: 'melon',
            rows: [
                '###########################',
                '#......##.........##......#',
                '#o####.##.#######.##.####o#',
                '#.####.##.#######.##.####.#',
                '#.........................#',
                '###.##.#####.#.#####.##.###',
                '###.##.#####.#.#####.##.###',
                '###.##.#####.#.#####.##.###',
                '   .##.......#.......##.   ',
                '###.##### ####### #####.###',
                '###.##### ####### #####.###',
                '###.         1         .###',
                '###.##### ###D### #####.###',
                '###.##### #     # #####.###',
                '###.##    #3 2 4#    ##.###',
                '###.## ## #     # ## ##.###',
                '###.## ## ####### ## ##.###',
                '   .   ##    F    ##   .   ',
                '###.######## # ########.###',
                '###.######## # ########.###',
                '###.......   #   .......###',
                '###.#####.#######.#####.###',
                '###.#####.#######.#####.###',
                '#............P............#',
                '#.####.#####.#.#####.####.#',
                '#.####.#####.#.#####.####.#',
                '#.####.##....#....##.####.#',
                '#o####.##.#######.##.####o#',
                '#.####.##.#######.##.####.#',
                '#.........................#',
                '###########################'
            ]
        },
        {
            // Inspired by the classic 1980 arcade Pac-Man maze (layout structure only): 28x31,
            // central ghost house with a two-tile door, tunnel on the middle row, 4 energizers.
            name: 'Arcade Classic',
            theme: 'mono',
            fruit: 'bell',
            rows: [
                '############################',
                '#............##............#',
                '#.####.#####.##.#####.####.#',
                '#o####.#####.##.#####.####o#',
                '#.####.#####.##.#####.####.#',
                '#..........................#',
                '#.####.##.########.##.####.#',
                '#.####.##.########.##.####.#',
                '#......##....##....##......#',
                '######.##### ## #####.######',
                '######.##### ## #####.######',
                '######.##    1     ##.######',
                '######.## ###DD### ##.######',
                '######.## #      # ##.######',
                '      .   #3 2  4#   .      ',
                '######.## #      # ##.######',
                '######.## ######## ##.######',
                '######.##    F     ##.######',
                '######.## ######## ##.######',
                '######.## ######## ##.######',
                '#............##............#',
                '#.####.#####.##.#####.####.#',
                '#.####.#####.##.#####.####.#',
                '#o..##.......P .......##..o#',
                '###.##.##.########.##.##.###',
                '###.##.##.########.##.##.###',
                '#......##....##....##......#',
                '#.##########.##.##########.#',
                '#.##########.##.##########.#',
                '#..........................#',
                '############################'
            ]
        }
    ];
})();
