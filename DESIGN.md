# Cube Magic Design

This is a living document. Undecided items are listed under [Proposals](#proposals) (a suggested answer awaiting agreement) or [Open Questions](#open-questions). Everything else describes the agreed direction.

## Goals

- Let a group play table-top role-playing games together through a web client.
- Let players show each other their intended actions, so the group can discuss the outcome before anything happens.
- Show where characters are in the game world, where they will move, what they will attack, and where they will cast spells.
- Support the interactions common to this type of game, using Dungeons & Dragons as the basis for development.
- Present the game in a 3D environment that pans smoothly, even in large regions.
- Run the game from a single host PC.

## Non-Goals

- Implementing the specific rule set of any published game.
- Deciding the outcome of attacks and spells. The group does this through discussion.

## Architecture

```text
 +---------------+   +---------------+   +---------------+
 |  Web client   |   |  Web client   |   |  Web client   |
 | (game master) |   |  (player 1)   |   |  (player N)   |
 +-------+-------+   +-------+-------+   +-------+-------+
         |                   |                   |
         +-------------------+-------------------+
                             |
                 internet or local network
                             |
                 +-----------+-----------+
                 |        Host PC        |
                 |  C++ backend program  |
                 +-----------------------+
```

### Backend

A standalone C++ program running on the host PC. It is responsible for:

- Holding the authoritative game state, including the world, characters, and who owns them.
- Tracking the action queue of every character and broadcasting changes to the other clients.
- Working out what the players can see, and never sending them anything they should not see.
- Accepting connections from the game master and player clients.
- Serving the web client's files, so that the host runs a single program.

### Web Client

Used by the game master and every player. It is responsible for:

- Rendering the 3D environment, objects, and characters.
- Providing the user interface.
- Displaying the game's text information.

Clients send user actions to the backend and present the resulting state.

It is written in TypeScript with Three.js, using WebGPU where available and falling back to WebGL 2. It should run in any modern browser on reasonable hardware. The performance target is 60 frames per second at 1080p on an integrated AMD GPU.

By default the client lowers its drawing quality on slower computers, first by turning off edge smoothing and then by reducing resolution. Players can choose the highest quality instead.

To keep large regions smooth, terrain is drawn in blocks, only exposed voxel faces are drawn, and blocks outside the camera's view are skipped. Repeated objects such as trees are drawn with instancing.

### Roles

| Role | Count per game |
| --- | --- |
| Game master | Exactly 1 |
| Player | 1 or more |

Every character is owned by either the game master or one of the players.

### Network

Play is primarily over the internet, with one or more players possibly on the host's local network. Both must be supported in the same game.

Clients communicate with the backend using WebSocket over TLS. Region data uses the binary format described in `include/cube_magic/protocol.hpp`. Everything else is JSON, described in `include/cube_magic/game_messages.hpp`, except for uploaded images.

The owner's self-hosted web server acts as a reverse proxy. It handles TLS for a game address on the owner's domain and forwards that traffic to the backend. Local network players use the same address.

The web server and backend will probably run on the same PC, but must also work on two computers connected over the internet. The address of each is therefore configurable, and traffic between two computers must be encrypted.

## World

### Voxel Grid

The base world is a grid of rectangular prism voxels. X and Y are horizontal and Z is vertical.

| Axis | Voxel size |
| --- | --- |
| X | 5 ft |
| Y | 5 ft |
| Z | 2.5 ft |

### Region Size

Regions may be as large as about 1200 ft x 1200 ft x 150 ft. That is 240 x 240 x 60 voxels, or 3,456,000 in total. At 2 bytes per voxel this is about 7 MB uncompressed, so the main challenge is expected to be rendering rather than storage.

### Contents

| Content | Examples | Shape |
| --- | --- | --- |
| Base world | Stone, dirt, grass, brick, flagstone | Voxels |
| Environmental objects | Buildings, trees | Not restricted to voxel shapes |
| Characters | Player characters, non-player characters, enemies | See [Characters](#characters) |

### Visual Style

The base world should look similar to Minecraft. Environmental objects should match that style without being restricted to cube shapes.

### Levels

A level is one layer of voxels. The user chooses the highest level to show, so that they can see inside caverns and dungeons.

| Level | Appearance |
| --- | --- |
| Chosen level and below | Opaque, with a dark top where rock or walls are cut |
| Higher | Hidden |

R and Page Up raise the chosen level. F and Page Down lower it.

## Characters

The game master and players can all add characters.

A character is drawn as two parts:

- **Base:** a horizontal disc, 2 inches thick, in its owner's color. Each player has one color, and so does the game master.
- **Image:** an upright rectangle showing the image from the character's sheet. It always turns to face the camera, and its bottom edge always rests on the base. It is upright until the camera looks down at more than 60 degrees, then leans back gradually, up to 30 degrees when seen from directly above. It is at most 95% as wide as the base. The character's name is shown above it.

| Size | Base | Height |
| --- | --- | --- |
| Small | 5 ft x 5 ft | 4 ft |
| Medium | 5 ft x 5 ft | 8 ft |
| Large | 10 ft x 10 ft | 16 ft |
| Huge | 15 ft x 15 ft | 30 ft |
| Gargantuan | 20 ft x 20 ft | 50 ft |

A character is drawn in full if its base is on or below the chosen level, and not at all otherwise.

A character can be removed from the map by its owner or the game master, using the right click menu. This also takes it out of the turn order, but keeps its sheet, so that it can be placed again.

Until line of sight is added, the game master chooses when to reveal each of their characters to the players. The backend does not send players anything about a character they have not seen, except that it exists.

If a player disconnects, their characters and queues stay in place. They control them again after rejoining with the same name.

## Screen Layout

### Turn Order

A horizontal bar at the top of the screen shows a thumbnail for every character in the game world, including invisible ones, in turn order.

- A character that the players have seen at least once is shown by its image. Until then, players see a grey ghost icon.
- An arrow underneath marks the character whose turn it is.
- The game master can drag thumbnails left and right to change the order.
- Two arrows at the right end move the turn marker forward and back. Only the game master has these.

The turn order only informs players who goes next. It does not restrict actions.

### Side Panel

Buttons on the right of the screen open a panel from the right side, covering 40% of the screen's width by default.

| Icon | Panel |
| --- | --- |
| Gear | The player's settings |
| Bust of a person | Character sheets for the characters that the player controls |
| Book | Searchable library of game rules |

## Interactions

### Action Queue

A player builds a queue of intended actions for a character. Queued actions are drawn in translucent form on the other clients as well as the player's own, so the group can discuss what will result. Nothing moves until the player selects "execute".

| Action | Input | Depiction |
| --- | --- | --- |
| Select | Left click a character or its thumbnail | White ring around the base |
| Move | Right click a tile, then "move" | Translucent grey line from the start to the new position, with a translucent arrow at the destination |
| Attack | Right click a tile, then "attack" | Translucent red line from the character's planned position to the attacked tile |
| Cast sphere | Right click the center tile, then "cast" and "sphere", then left click a second tile to set the radius | Translucent blue sphere around the center tile |
| Undo | Right click, then "undo" | Removes the most recent action from the queue |
| Execute | Right click, then "execute" | Executes the entire queue: moves the character to the destination of the last move and clears all queued actions |

Each marker shows its distance in feet, measured in a straight line between the centers of the two ends. Moves are not checked against walls or movement limits.

Players can queue and execute actions at any time. Social convention, not the software, controls who acts when.

The game master's undo steps back through a character's actions one at a time, including executions. Undoing an execution returns the character to its earlier position and restores its queue. Further undos then remove the restored actions one by one. The last 100 executions of each character can be undone, until it is removed from the map.

The game master can queue and execute actions for every character. Each player can do so only for characters they own, and the backend enforces this.

### Example Turn

1. Player A selects their character.
2. They queue a move, then an attack from the new position.
3. They queue a sphere spell, then undo it.
4. The group discusses the plan while looking at the translucent markers.
5. Player A selects "execute", and everyone sees the character in its new location.

## Visibility

The players share one combined view, made up of everything their characters can see.

| Subject | Players | Game master |
| --- | --- | --- |
| Player-owned characters | Always shown | Always shown |
| Other characters | Shown only when in view of a player-owned character and not invisible | Always shown |
| Environment in view | Shown | Shown |
| Environment seen earlier, now out of view | Shown | Shown |
| Environment never seen | Hidden | Shown |

Invisible characters are drawn translucent to anyone who can see them.

If an area changes while out of the players' view, they keep seeing the version they last saw until one of their characters sees the area again.

### Queued Actions of Other Characters

The game master sees every queue in full. For characters owned by the game master, players see:

| Character | What players see of its queue |
| --- | --- |
| Not invisible or hidden | Only the sections in view of a player-owned character, including when the character is moving into or out of view |
| Invisible or hidden | Nothing |

### Line of Sight

At first, only solid obstacles block sight. Darkness, fog, rain, and similar factors will be added later, so the visibility code should allow for more factors.

## Map Creation

Maps are made in the application. The game master can edit the map during a game, using a toggle in their web client to switch edit mode on and off. Edits are sent to players only when the game master leaves edit mode, and are then subject to the visibility rules.

## Planned Features

- Full character sheets. For now, they hold a name, size, and image.
- Dice rolls.
- A searchable index of game rules.

## Proposals

These are suggestions and have not been agreed.

- **Link between two computers:** when the web server and backend are on different networks, the host PC opens an outbound encrypted link (e.g. WireGuard) to the web server, so the host's router needs no changes.
- **Game list:** a private page on the owner's website lists available games. The backend announces itself to the page using a secret key and repeats this regularly, so that stale games drop off. Players follow a link from the list to the game address. This can be added after direct links work.

## Open Questions

### Gameplay

- Which spell area shapes are needed besides spheres (e.g. cone, line, cube)?
- Are characters locked to the grid, and how is diagonal and vertical distance measured?

### Networking

- How do clients authenticate, and how is the game master role assigned?

### Web Client

- Are phones and tablets supported?

### Backend

- Which host operating systems should be supported besides Ubuntu?
- How are games saved and loaded?
- Can one backend run several games at once?

### Content

- What should the map editor offer (e.g. voxel brushes, object placement, generated starting terrain)?
- Where do object and character models come from, and in which format?
