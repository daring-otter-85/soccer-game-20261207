# Kickoff Clash — a 2D soccer game

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/daring-otter-85/soccer-game-20261207/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/daring-otter-85/soccer-game-20261207/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

Kickoff Clash is a fast top-down 2D soccer game that runs entirely from static files in a desktop browser — no network requests, no downloads, no setup. Red takes on Blue in a two-minute match on a marked pitch: two goals, five players a side (four outfielders plus a goalkeeper), a live scoreboard and a match clock that runs down to the full-time whistle.

## How to play

- **Move:** WASD or arrow keys. You control the red outfielder nearest the ball (yellow ring); control switches automatically as the play moves.
- **Shoot / pass:** Space, or click the mouse. The ball flies toward your mouse position — or straight at the goal if you have not aimed yet. Shots are powerful; gentle touches dribble the ball at a jog.
- **Scoring:** Get the ball through the goal mouth. After each goal there is a short celebration, then kickoff resumes for the team that conceded.
- **Full time:** The match lasts 2:00. When the clock hits 0:00 the result screen appears. Press R or click to play again.

The blue team is AI-controlled: its nearest players chase the ball, the next one marks goal-side, and they shoot when they get close. Your red teammates spread out and support, and both goalkeepers shuffle along their line and dive at shots.

## Run it

Open `game/index.html` in a browser, or serve the `game/` folder with any static server (for example `npx serve game` or `python3 -m http.server` inside `game/`).

Built for the [make.fun best soccer game bounty](https://make.fun/bounty/best-soccer-game-20261207-1600).
