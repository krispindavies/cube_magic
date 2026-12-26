#include "cube_magic/game_messages.hpp"

#include <boost/json.hpp>

#include <algorithm>
#include <array>
#include <exception>
#include <utility>

namespace cube_magic {
namespace {

namespace json = boost::json;

/// Thrown while reading a message that does not have the expected fields.
class InvalidMessage : public std::exception {};

constexpr std::array<std::pair<CharacterSize, std::string_view>, 5> SIZE_NAMES{{
    {CharacterSize::SMALL, "small"},
    {CharacterSize::MEDIUM, "medium"},
    {CharacterSize::LARGE, "large"},
    {CharacterSize::HUGE_SIZE, "huge"},
    {CharacterSize::GARGANTUAN, "gargantuan"},
}};

constexpr std::array<std::pair<ActionType, std::string_view>, 3> ACTION_NAMES{{
    {ActionType::MOVE, "move"},
    {ActionType::ATTACK, "attack"},
    {ActionType::CAST_SPHERE, "castSphere"},
}};

std::string_view nameOf(const ActionType type) {
    return std::ranges::find(ACTION_NAMES, type, &decltype(ACTION_NAMES)::value_type::first)->second;
}

std::string_view nameOf(const CharacterSize size) {
    return std::ranges::find(SIZE_NAMES, size, &decltype(SIZE_NAMES)::value_type::first)->second;
}

std::string_view nameOf(const Role role) {
    return role == Role::GAME_MASTER ? "gameMaster" : "player";
}

const json::value& readField(const json::object& message, const std::string_view name) {
    const auto* const field = message.if_contains(name);
    if (field == nullptr) {
        throw InvalidMessage{};
    }
    return *field;
}

std::string_view readString(const json::object& message, const std::string_view name) {
    const json::string* const value = readField(message, name).if_string();
    if (value == nullptr) {
        throw InvalidMessage{};
    }
    return *value;
}

std::size_t readCount(const json::value& value) {
    const std::int64_t* const number = value.if_int64();
    if (number == nullptr || *number < 0) {
        throw InvalidMessage{};
    }
    return static_cast<std::size_t>(*number);
}

std::size_t readCount(const json::object& message, const std::string_view name) {
    return readCount(readField(message, name));
}

bool readBool(const json::object& message, const std::string_view name) {
    const bool* const value = readField(message, name).if_bool();
    if (value == nullptr) {
        throw InvalidMessage{};
    }
    return *value;
}

CharacterSize readSize(const json::object& message) {
    const auto* const found =
        std::ranges::find(SIZE_NAMES, readString(message, "size"), &decltype(SIZE_NAMES)::value_type::second);
    if (found == SIZE_NAMES.end()) {
        throw InvalidMessage{};
    }
    return found->first;
}

Role readRole(const json::object& message) {
    const std::string_view role = readString(message, "role");
    if (role != nameOf(Role::GAME_MASTER) && role != nameOf(Role::PLAYER)) {
        throw InvalidMessage{};
    }
    return role == nameOf(Role::GAME_MASTER) ? Role::GAME_MASTER : Role::PLAYER;
}

GridVector readPosition(const json::object& message, const std::string_view name) {
    const json::array* const values = readField(message, name).if_array();
    if (values == nullptr || values->size() != 3) {
        throw InvalidMessage{};
    }
    return {readCount((*values)[0]), readCount((*values)[1]), readCount((*values)[2])};
}

Action readAction(const json::object& message) {
    const auto* const found =
        std::ranges::find(ACTION_NAMES, readString(message, "action"), &decltype(ACTION_NAMES)::value_type::second);
    if (found == ACTION_NAMES.end()) {
        throw InvalidMessage{};
    }
    Action action{.type_ = found->first, .target_ = readPosition(message, "target"), .edge_ = {}};
    if (action.type_ == ActionType::CAST_SPHERE) {
        action.edge_ = readPosition(message, "edge");
    }
    return action;
}

Result handleJoin(Game& game, std::optional<UserId>& user, const json::object& message) {
    if (user) {
        return std::unexpected{"You have already joined"};
    }
    const auto joined = game.join({
        .name_ = std::string{readString(message, "name")},
        .role_ = readRole(message),
        .color_ = readCount(message, "color"),
    });
    if (!joined) {
        return std::unexpected{joined.error()};
    }
    user = *joined;
    return {};
}

Result handleGameMessage(Game& game, const UserId user, const std::string_view type, const json::object& message) {
    if (type == "setColor") {
        return game.setColor(user, readCount(message, "color"));
    }
    if (type == "createCharacter") {
        const auto created = game.createCharacter(user, readString(message, "name"), readSize(message));
        return created ? Result{} : std::unexpected{created.error()};
    }
    if (type == "advanceTurn") {
        return game.advanceTurn(user, readBool(message, "forward"));
    }

    const CharacterId character = readCount(message, "character");
    if (type == "updateCharacter") {
        return game.updateCharacter(user, character, readString(message, "name"), readSize(message));
    }
    if (type == "placeCharacter") {
        return game.placeCharacter(user, character, readPosition(message, "position"));
    }
    if (type == "queueAction") {
        return game.queueAction(user, character, readAction(message));
    }
    if (type == "execute") {
        return game.execute(user, character);
    }
    if (type == "undo") {
        return game.undo(user, character);
    }
    if (type == "removeCharacter") {
        return game.removeCharacter(user, character);
    }
    if (type == "setVisible") {
        return game.setVisible(user, character, readBool(message, "visible"));
    }
    if (type == "moveInTurnOrder") {
        return game.moveInTurnOrder(user, character, readCount(message, "index"));
    }
    throw InvalidMessage{};
}

json::value encodePosition(const std::optional<GridVector>& position) {
    if (!position) {
        return nullptr;
    }
    return json::array{position->x_, position->y_, position->z_};
}

json::array encodeQueue(const std::vector<Action>& queue) {
    json::array actions;
    for (const Action& action : queue) {
        json::object encoded{{"action", nameOf(action.type_)}, {"target", encodePosition(action.target_)}};
        if (action.type_ == ActionType::CAST_SPHERE) {
            encoded["edge"] = encodePosition(action.edge_);
        }
        actions.push_back(std::move(encoded));
    }
    return actions;
}

/// Describes a character, or returns nothing if the viewer should not know that it exists.
std::optional<json::object> encodeCharacter(const Game& game, const User& viewer, const Character& character) {
    const bool can_control = game.canControl(viewer, character);
    if (!can_control && !character.position_) {
        return std::nullopt;
    }
    if (!can_control && !character.was_seen_) {
        return json::object{{"id", character.id_}, {"known", false}};
    }
    const bool shows_position = can_control || character.is_visible_;
    return json::object{
        {"id", character.id_},
        {"known", true},
        {"name", character.name_},
        {"owner", character.owner_},
        {"size", nameOf(character.size_)},
        {"image", character.image_ ? json::value(character.image_->id_) : json::value(nullptr)},
        {"position", encodePosition(shows_position ? character.position_ : std::nullopt)},
        {"visible", character.is_visible_},
        {"canControl", can_control},
        // Plans would give away where a hidden character is.
        {"queue", shows_position ? encodeQueue(character.queue_) : json::array{}},
        {"canUndo", can_control && (!character.queue_.empty() ||
                                    (viewer.role_ == Role::GAME_MASTER && !character.history_.empty()))},
    };
}

}  // namespace

Result handleTextMessage(Game& game, std::optional<UserId>& user, const std::string_view message) {
    try {
        const json::value parsed = json::parse(message);
        const json::object* const object = parsed.if_object();
        if (object == nullptr) {
            throw InvalidMessage{};
        }
        const std::string_view type = readString(*object, "type");
        if (type == "join") {
            return handleJoin(game, user, *object);
        }
        if (!user) {
            return std::unexpected{"Join the game first"};
        }
        return handleGameMessage(game, *user, type, *object);
    } catch (const InvalidMessage&) {
        return std::unexpected{"The host did not understand that request"};
    } catch (const boost::system::system_error&) {
        return std::unexpected{"The host did not understand that request"};
    }
}

Result handleBinaryMessage(Game& game, const std::optional<UserId>& user, const std::string_view message) {
    if (!user) {
        return std::unexpected{"Join the game first"};
    }
    const auto byte_at = [&](const std::size_t index) {
        return static_cast<std::size_t>(static_cast<unsigned char>(message[index]));
    };
    if (message.size() <= IMAGE_UPLOAD_HEADER_BYTES || byte_at(0) != IMAGE_UPLOAD_TYPE) {
        return std::unexpected{"The host did not understand that request"};
    }
    const CharacterId character = byte_at(2) | byte_at(3) << 8U | byte_at(4) << 16U | byte_at(5) << 24U;
    return game.setImage(*user, character, std::string{message.substr(IMAGE_UPLOAD_HEADER_BYTES)});
}

std::string encodeState(const Game& game, const std::optional<UserId>& user) {
    json::array users;
    for (const User& other : game.users()) {
        users.push_back(json::object{
            {"id", other.id_},
            {"name", other.name_},
            {"role", nameOf(other.role_)},
            {"color", other.color_},
            {"connected", other.is_connected_},
        });
    }
    const auto viewer = user ? game.findUser(*user) : std::nullopt;
    if (!viewer) {
        return json::serialize(json::object{{"type", "lobby"}, {"users", std::move(users)}});
    }

    json::array characters;
    for (const auto& [id, character] : game.characters()) {
        if (auto encoded = encodeCharacter(game, *viewer, character)) {
            characters.push_back(std::move(*encoded));
        }
    }
    const auto current_turn = game.currentTurn();
    return json::serialize(json::object{
        {"type", "state"},
        {"you", viewer->id_},
        {"users", std::move(users)},
        {"characters", std::move(characters)},
        {"turnOrder", json::value_from(game.turnOrder())},
        {"currentTurn", current_turn ? json::value(*current_turn) : json::value(nullptr)},
    });
}

std::string encodeError(const std::string_view error) {
    return json::serialize(json::object{{"type", "error"}, {"message", error}});
}

}  // namespace cube_magic
