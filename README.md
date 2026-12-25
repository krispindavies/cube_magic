# Cube Magic

A web-based multiplayer application for playing table-top role-playing games (e.g. Dungeons & Dragons, Pathfinder).

One PC acts as the host and runs a standalone C++ backend that tracks the game and shares it with everyone connected. The game master and one or more players connect to it with a web client, which renders the 3D environment, provides the user interface, and displays the game's text information.

Cube Magic does not implement the rules of any specific game. It focuses on the interactions such games share: where characters are in a voxel-based world, where they will move, what they will attack, and where they will cast spells. Players queue their intended actions for the group to see and discuss, then execute them.

## Status

Early design. There is no code to build or run yet.

See [DESIGN.md](DESIGN.md) for the architecture and open questions.

## Repository Layout

| Path | Contents |
| --- | --- |
| `README.md` | Project overview |
| `DESIGN.md` | Architecture, responsibilities, and open design questions |
