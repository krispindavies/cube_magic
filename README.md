# Cube Magic

A web-based multiplayer application for playing table-top role-playing games (e.g. Dungeons & Dragons, Pathfinder).

One PC acts as the host and runs a standalone C++ backend that tracks the game and shares it with everyone connected. The game master and one or more players connect to it with a web client, which renders the 3D environment, provides the user interface, and displays the game's text information.

Cube Magic does not implement the rules of any specific game. It focuses on the interactions such games share: where characters are in a voxel-based world, where they will move, what they will attack, and where they will cast spells. Players queue their intended actions for the group to see and discuss, then execute them.

## Status

The backend generates a full-size region (1200 ft x 1200 ft x 150 ft), either open terrain or an underground map with caverns and a dungeon. The web client lets you pan around it and look inside one level at a time. There are no characters, actions, or logins yet.

See [DESIGN.md](DESIGN.md) for the architecture and open questions.

## Build and Run

These steps are for Ubuntu 24.04 or newer. The web client also needs [Node.js](https://nodejs.org) 22.12 or newer, which is more recent than Ubuntu 24.04's own package.

```sh
sudo apt install build-essential cmake libboost-dev libgtest-dev

# Web client
cd web
npm ci
npm run build
cd ..

# Backend
cmake -B build
cmake --build build --parallel
./build/cube_magic_server
```

Then open <http://localhost:8080>. Press Ctrl+C to stop the backend, and run it with `--help` to see its options.

By default only the same computer can connect. There are no logins or encryption yet, so do not expose the backend to the internet.

### Controls

| Input | Action |
| --- | --- |
| Left drag, WASD, or arrow keys | Pan |
| Right drag, Q, or E | Rotate |
| Mouse wheel | Zoom |
| R or Page Up | Show one level higher |
| F or Page Down | Show one level lower |

A level is one layer of voxels, 2.5 ft tall. The two levels above the chosen one are translucent, and higher ones are hidden.

### Test Maps

| Command | Map |
| --- | --- |
| `./build/cube_magic_server` | Open terrain with hills and lakes |
| `./build/cube_magic_server --map underground` | Caverns in the west, joined to a two-floor dungeon in the east |

Add `--seed <number>` for a different version. The dungeon's layout stays the same.

The top left corner shows the frame rate, the drawing quality, and whether WebGPU or WebGL 2 is in use.

### Page Address Options

There is no settings section yet, so these are set in the page address, for example <http://localhost:8080/?quality=high>.

| Option | Effect |
| --- | --- |
| `quality=auto` | Default. If the frame rate is low, turns off edge smoothing and then lowers the drawing resolution, keeping only changes that help. |
| `quality=high` | Always uses edge smoothing and full resolution |
| `renderer=webgl` | Uses WebGL 2 even if WebGPU is available |

## Tests

```sh
ctest --test-dir build

cd web
npm test
npx playwright install --with-deps chromium-headless-shell  # Once, before the first browser test
npm run test:e2e                                            # Needs the backend and web client built
```

For web client development, run the backend and then `npm run dev` in `web`. The page updates as you edit.

## Repository Layout

| Path | Contents |
| --- | --- |
| `include/cube_magic`, `src` | C++ backend |
| `test` | Backend tests |
| `web/src` | Web client |
| `web/test`, `web/e2e` | Web client unit tests and browser tests |
| `DESIGN.md` | Architecture, responsibilities, and open design questions |
