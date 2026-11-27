# 🎮 PacMan Game

A classic PacMan game built with vanilla JavaScript and HTML5 Canvas. Navigate through mazes, collect pellets, avoid ghosts, and beat all six levels! No build step and no dependencies.

### ▶️ [Play now](https://bi7wis3.github.io/PacMan/)

![PacMan Game Screenshot](screenshot.png)

## 🕹️ The Classic Version

This game started as a simple example of object-oriented programming, written about 20 years ago and uploaded to GitHub much later. It lives in the [`classic/`](classic/) folder. The code is still the simple original, now with:

- Three full-screen 27x17 mazes with one-wide corridors and no dead ends (add more in `classic/levels.js`)
- A ghost hideout, with one more ghost on each level; eaten ghosts return there
- Restart with Enter, Space, R or a click when the game ends
- A tunnel: leave through the gate on one side and come back on the other
- Wall pieces drawn at one size

- [Play the classic version](https://bi7wis3.github.io/PacMan/classic/)
- [Download the first GitHub state as a ZIP](https://github.com/Bi7Wis3/PacMan/archive/refs/tags/classic.zip) (starts with the small 11x13 maze)

## ✨ Features

- **6 mazes that grow** - from the original 19x13 maze up to a 28x31 arcade-size maze
- **Rising speed** - ghosts start slowly and get faster with every level
- **Ghost personalities** - Blinky chases, Pinky ambushes, Inky flanks and Clyde is shy, with scatter and chase phases
- **Power pellets** - turn the ghosts blue and eat them for a growing combo bonus
- **Fruit bonuses** - cherry, strawberry, orange, apple, melon and bell
- **Tunnels** - leave one side of the maze and come back on the other
- **3 difficulty settings** - Easy, Normal and Hard
- **6 maze themes** - Classic, Neon, Toxic, Inferno, Ice and Mono (or automatic per level)
- **Sound and music** - synthesized in the browser with Web Audio, with a mute option
- **Leaderboard** - top 10 per difficulty, saved in your browser
- **Touch controls** - swipe or use the on-screen D-pad
- **Big reward effects** - bouncing score popups, shockwaves and star bursts
- **A hidden surprise** - old-school gamers may know the code

## 🎯 How to Play

### Controls
| Key | Action |
| --- | --- |
| Arrow keys / WASD | Move |
| Space / P | Pause or resume |
| M | Sound on or off |
| T | Change theme |
| R | Restart |
| Esc | Pause; press again for the main menu |

On touch devices, swipe on the maze or use the D-pad and buttons.

### Objective
- Eat all pellets to complete a level; finish all six to win
- Avoid the ghosts, or eat a power pellet and eat them
- Remaining lives give a 1000 point bonus each when you win

### Scoring
| Item | Points |
| --- | --- |
| Pellet | 10 |
| Power pellet | 50 |
| Ghosts (in one power-up) | 50, 100, 200, 400 |
| Fruit | 100 to 2000 |
| Extra life | every 10,000 points |

### Difficulty
| Setting | Lives | Ghosts | Power-up time (level 1) |
| --- | --- | --- | --- |
| Easy | 5 | slower | 8 s |
| Normal | 3 | standard | 6 s |
| Hard | 2 | faster | 3.5 s |

## 🚀 Getting Started

You only need a modern web browser.

```bash
git clone https://github.com/Bi7Wis3/PacMan.git
cd PacMan
xdg-open index.html   # macOS: open index.html, Windows: start index.html
```

## 📁 Project Structure

```
PacMan/
├── index.html               # Page, menus and touch controls
├── index.js                 # Game engine
├── css/style.css            # Layout and themes
├── js/
│   ├── levels.js            # Maze data, fruit and theme names
│   ├── audio.js             # Synthesized sound effects and music
│   └── storage.js           # Settings and leaderboard (localStorage)
├── tools/validate-levels.js # Level checker (needs Node.js)
├── images/                  # Wall sprites
└── background.jpg           # Page background
```

## 🎮 Level Design

| Level | Name | Size |
| --- | --- | --- |
| 1 | Classic Pipes | 19x13 |
| 2 | Mini Arcade | 21x19 |
| 3 | Twin Tunnels | 23x21 |
| 4 | Arcade Junior | 25x25 |
| 5 | Ms. Maze 1 | 27x31 |
| 6 | Arcade Classic | 28x31 |

Level 1 is the original maze with its pipe art. Levels 2-4 are new arcade-style mazes, and levels 5-6 are inspired by the Ms. Pac-Man and Pac-Man arcade layouts.

## 📝 Adding New Levels

Add an entry to `PM.levels` in `js/levels.js`. The symbols are documented at the top of that file:

| Symbol | Meaning |
| --- | --- |
| `#` | Wall |
| `.` / `o` | Pellet / power pellet |
| space | Open tile without a pellet |
| `P` | PacMan start |
| `1`-`4` | Ghost starts |
| `F` | Fruit position |
| `D` | Ghost-house door |

Then check the maze:

```bash
node tools/validate-levels.js --show
```

## 🐛 Known Issues

None at the moment! Feel free to report any bugs in the Issues section.

## 🤝 Contributing

Contributions, issues, and feature requests are welcome!

1. Fork the project
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## 📜 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 👏 Credits

- Game Design: Inspired by the classic PacMan arcade game
- Powered by [Kixx-Customs.Net](https://www.Kixx-Customs.net)
- Graphics: Custom pipe and maze graphics

---

Made with ❤️ and JavaScript | [Report Bug](../../issues) | [Request Feature](../../issues)
