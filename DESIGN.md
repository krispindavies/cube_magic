# Cube Magic Design

This is a living document. Sections other than [Open Questions](#open-questions) describe the agreed direction; anything undecided is listed as an open question.

## Goals

- Let a group play table-top role-playing games together through a web client.
- Support more than one game system (e.g. Dungeons & Dragons, Pathfinder).
- Present the game in a 3D environment.
- Run the game from a single host PC.

## Architecture

```text
 +---------------+   +---------------+   +---------------+
 |  Web client   |   |  Web client   |   |  Web client   |
 | (game master) |   |  (player 1)   |   |  (player N)   |
 +-------+-------+   +-------+-------+   +-------+-------+
         |                   |                   |
         +-------------------+-------------------+
                             |
                          network
                             |
                 +-----------+-----------+
                 |        Host PC        |
                 |  C++ backend program  |
                 +-----------------------+
```

### Backend

A standalone C++ program running on the host PC. It is responsible for:

- Making game decisions.
- Accepting connections from the game master and player clients.

### Web Client

Used by the game master and every player. It is responsible for:

- Rendering the 3D environment.
- Providing the user interface.
- Displaying the game's text information.

Clients send user actions to the backend and present the results. They do not make game decisions themselves.

### Roles

| Role | Count per game |
| --- | --- |
| Game master | Exactly 1 |
| Player | 1 or more |

## Open Questions

### Gameplay

- Which game system and edition should be supported first?
- How are rules represented: compiled C++, data files, scripts, or a mix?
- How much is automated, and what can the game master override?
- Is the world grid-based, and if so, is it square, hex, or voxel?
- What licensing constraints apply to published rules and content?

### Networking

- Which transport and message format should be used?
- Is play limited to a local network, or must it work over the internet?
- How do clients authenticate, and how is the game master role assigned?
- How is information hidden from players (e.g. unexplored areas, secret rolls)?
- What happens when a client disconnects and reconnects?

### Web Client

- Which language, UI framework, and 3D library should be used?
- Does the backend serve the web client's files, or is a separate web server used?
- Which browsers and devices must be supported?

### Backend

- Which build system, compilers, and host operating systems should be supported?
- How are games saved and loaded?
- Can one backend run several games at once?

### Content

- How are maps, characters, and 3D assets created and imported?
