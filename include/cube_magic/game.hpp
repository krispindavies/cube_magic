#pragma once

#include "cube_magic/region.hpp"

#include <cstddef>
#include <cstdint>
#include <expected>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace cube_magic {

using UserId = std::size_t;
using CharacterId = std::size_t;

/// Success, or a message for the user explaining why something was refused.
using Result = std::expected<void, std::string>;

enum class Role {
    PLAYER,
    GAME_MASTER,
};

enum class CharacterSize {
    SMALL,
    MEDIUM,
    LARGE,
    HUGE_SIZE,  // <cmath> defines HUGE as a macro.
    GARGANTUAN,
};

/// Width of a character's square base in voxels.
[[nodiscard]] std::size_t baseWidth(CharacterSize size) noexcept;

struct User {
    UserId id_{0};
    std::string name_;
    Role role_{Role::PLAYER};
    /// Index into the web client's palette. No two users share a color.
    std::size_t color_{0};
    bool is_connected_{false};
};

struct Image {
    /// Hard to guess, because knowing it is enough to download the image.
    std::string id_;
    std::string_view mime_type_;
    std::string content_;
};

enum class ActionType {
    MOVE,
    ATTACK,
    CAST_SPHERE,
};

/// Something a character intends to do.
struct Action {
    ActionType type_{ActionType::MOVE};
    /// The open voxel above the chosen tile. For moves, this is the character's new position.
    GridVector target_;
    /// For spheres, a tile that the sphere reaches, which sets its radius.
    GridVector edge_;

    bool operator==(const Action&) const = default;
};

/// What a character's state was before its queue was executed.
struct Execution {
    GridVector position_;
    std::vector<Action> queue_;
};

struct Character {
    CharacterId id_{0};
    std::string name_;
    UserId owner_{0};
    CharacterSize size_{CharacterSize::MEDIUM};
    std::shared_ptr<const Image> image_;
    /// The corner of the base with the lowest x and y, in the lowest voxel the character fills.
    /// Empty while the character is not on the map.
    std::optional<GridVector> position_;
    /// Intended actions, oldest first. Empty while the character is not on the map.
    std::vector<Action> queue_;
    /// Past executions that can be undone, oldest first.
    std::vector<Execution> history_;
    /// Whether players can currently see the character on the map.
    bool is_visible_{true};
    /// Whether players have ever seen the character.
    bool was_seen_{false};
};

struct JoinRequest {
    std::string name_;
    Role role_{Role::PLAYER};
    /// Ignored for users who are rejoining, who keep their color.
    std::size_t color_{0};
};

/// The shared state of one game, and the rules for who may change what. Knows nothing about
/// networking.
class Game {
public:
    static constexpr std::size_t COLOR_COUNT = 12;
    static constexpr std::size_t MAX_CHARACTERS = 200;
    static constexpr std::size_t MAX_QUEUED_ACTIONS = 50;
    static constexpr std::size_t MAX_UNDOABLE_EXECUTIONS = 100;
    static constexpr std::size_t MAX_NAME_BYTES = 80;
    static constexpr std::size_t MAX_IMAGE_BYTES = 1024 * 1024;

    /// The region must outlive the game.
    explicit Game(const Region& region);

    /// Adds a user, or reconnects one who left. There is one game master, whose place anyone can
    /// take while it is free.
    [[nodiscard]] std::expected<UserId, std::string> join(const JoinRequest& request);

    /// Disconnects a user. Their characters stay. Users without characters are forgotten.
    void leave(UserId user);

    [[nodiscard]] Result setColor(UserId user, std::size_t color);

    [[nodiscard]] std::expected<CharacterId, std::string> createCharacter(UserId user, std::string_view name,
                                                                          CharacterSize size);
    [[nodiscard]] Result updateCharacter(UserId user, CharacterId character, std::string_view name,
                                         CharacterSize size);
    [[nodiscard]] Result setImage(UserId user, CharacterId character, std::string content);

    /// Puts a character on the map, at the end of the turn order.
    [[nodiscard]] Result placeCharacter(UserId user, CharacterId character, const GridVector& position);
    /// Takes a character off the map and out of the turn order. Its sheet is kept.
    [[nodiscard]] Result removeCharacter(UserId user, CharacterId character);
    [[nodiscard]] Result setVisible(UserId user, CharacterId character, bool is_visible);

    [[nodiscard]] Result queueAction(UserId user, CharacterId character, const Action& action);
    /// Moves the character to the target of its last queued move, if any, and empties the queue.
    [[nodiscard]] Result execute(UserId user, CharacterId character);
    /// Removes the newest queued action. If there are none, the game master undoes the newest
    /// execution instead, which returns the character to its earlier position and queue.
    [[nodiscard]] Result undo(UserId user, CharacterId character);

    /// Moves a character so that it ends up at an index in the turn order.
    [[nodiscard]] Result moveInTurnOrder(UserId user, CharacterId character, std::size_t index);
    /// Passes the turn to the next or previous character, wrapping around at the ends.
    [[nodiscard]] Result advanceTurn(UserId user, bool is_forward);

    [[nodiscard]] const std::vector<User>& users() const noexcept;
    [[nodiscard]] std::optional<User> findUser(UserId user) const;
    [[nodiscard]] const std::map<CharacterId, Character>& characters() const noexcept;
    [[nodiscard]] bool canControl(const User& user, const Character& character) const noexcept;
    /// Every character on the map, in turn order.
    [[nodiscard]] const std::vector<CharacterId>& turnOrder() const noexcept;
    [[nodiscard]] std::optional<CharacterId> currentTurn() const noexcept;
    /// Returns null if there is no such image.
    [[nodiscard]] std::shared_ptr<const Image> findImage(std::string_view id) const;

private:
    [[nodiscard]] Result requireGameMaster(UserId user) const;
    [[nodiscard]] bool isColorTaken(std::size_t color, UserId except) const;
    [[nodiscard]] Result checkPosition(const GridVector& position, CharacterSize size) const;
    /// Calls change(character) if the user controls the character.
    template <typename Change>
    [[nodiscard]] Result changeCharacter(UserId user, CharacterId character, const Change& change);

    const Region& region_;
    std::vector<User> users_;
    std::map<CharacterId, Character> characters_;
    std::vector<CharacterId> turn_order_;
    std::optional<CharacterId> current_turn_;
    UserId next_user_id_{1};
    CharacterId next_character_id_{1};
};

}  // namespace cube_magic
