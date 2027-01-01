# Dive to Survive

**[Play it in your browser](https://alexanderhaberzettl.github.io/Dive-to-survive/)** · [What's new](#changelog)

A 3D cartoon ultimate frisbee game for the browser. One to four people share one screen; the computer fills the other spots.

## Run it

    npm start        # then open http://localhost:8080
    npm test         # rules, physics and long AI-match checks

Needs Node 20+ and nothing else: no install, no build step. Three.js and the fonts are in `vendor/`.

## Put it online

The game is live from `main` through GitHub Pages (Settings > Pages > Deploy from a branch, folder `/ (root)`): every push to `main`
updates the site. `.nojekyll` tells Pages to serve the files untouched.
Run `npm run stamp` before committing changes to `src/`, so browsers fetch the new files (a test checks this).

## Controls

| | Keyboard left | Keyboard right | Gamepad |
|---|---|---|---|
| Run / aim | WASD | Arrows | Left stick |
| Throw / switch player | F or Space | , | A |
| Jump / high throw | G | . | X |
| Dive / fake a throw | H | / (the - key on German layouts) | B |

On phones and tablets the controls are on screen: a stick on the left, Throw / Jump / Dive on the right. Two people can
share the screen, half each: set "Touch 2" to a team in Match settings. Sideways gives the best view. Android has a Full screen
button; on an iPhone, use Share > Add to Home Screen and open the game from there.

Esc pauses. Tap throw for a quick pass, hold it to move the target out and let go on green, or let go while still turning to bend the disc.

## Rules in this version

The pitch grows with the team size: 72 x 30 m for 3v3, 80 x 33 m for 4v4, 90 x 36 m for 5v5.

Pull, no running with the disc, seven-second stall (only while exactly one defender is within 3 m), turnover on a drop,
block, stall or out of bounds, brick mark, end-zone goals, Callahans, and swapping ends after each point.

Simplified or missing: contact fouls, picks and travel calls, substitutions, half-time. The pitch is smaller than
regulation (100 x 37 m) to suit 3v3 to 5v5. After a turnover in an end zone, play restarts at the goal line.

## Code

- `src/sim.js`: rules, disc flight, movement, AI. No browser code, so tests run it in Node.
- `src/tutorial.js`: the playable lessons.
- `src/render.js`: Three.js scene, characters, crowd, camera.
- `src/replay.js`: remembers the last seconds and shows the best dive again after the match.
- `src/audio.js`: synthesised crowd, effects and menu tune (no audio files).
- `src/input.js`: keyboard halves and gamepads.
- `src/touch.js`: on-screen controls.
- `src/main.js`: menus, HUD, game loop.

Tuning knobs are at the top of `sim.js`: pitch size, run speed, difficulty levels, throw power.

## Changelog

Dates are in UTC.

### 1 January 2027
- "Dive!" cue, more forgiving dive timing, and a fix for discs slipping over a diver's hands
- After the match: slow-motion replay of the best dive, player of the match and longest pass
- Five places: park, stadium, rain, evening and beach
- The ground matters: long skids and slippery discs in the rain; slower running, lower jumps and short dives on sand
- Green ring under free team-mates on Very easy and Easy
- Normal is easier and sits between Easy and Hard
- Computer players usually risk a throw before the stall count runs out
- Simpler menu that appears at once, with the rest under "Match settings"
- Fixed: pause menu cut off on sideways phones

### 31 December 2026
- Fairer catching: same reach for both teams, shown by the ring under your player
- Hands reach for the disc, and a flash shows who touched it
- Menu music with an on/off switch, lighter cheers, final stall warning tick is back

### 28 December 2026
- A fooled defender hops to the side you look at, which opens the other side
- Runners change direction when their defender keeps up
- Fixed: getting stuck zoomed in on Safari, freeze at match start

### 27 December 2026
- Smarter team-mates: they take turns cutting, and one stays near you
- Bigger pitch that grows with team size, with arrows to team-mates off screen

### 26 December 2026
- Marking works: bots get stuck or rush their throws, and markers wave their arms
- Stall count cut from 10 to 7 seconds
- Fixed: crowd jumping too fast, feet sunk in the grass, pause icon

### 25 December 2026
- First playable version: 3D ultimate frisbee with local multiplayer, jumps, dives and a cheering crowd
- Touch controls, full screen and Home Screen install
- Very easy level, fakes, and a tutorial with 11 lessons
- Teams: Treasure Divers (sea blue) and Flying Flamingos (pink)
- New throwing: landing target, power bar and steadier aim
