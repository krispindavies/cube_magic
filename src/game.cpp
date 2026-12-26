#include "cube_magic/game.hpp"

#include <algorithm>
#include <random>
#include <utility>

namespace cube_magic {
namespace {

/// Removes surrounding spaces and checks that the rest can be shown as a name.
std::expected<std::string, std::string> cleanName(const std::string_view name) {
    const std::size_t first = name.find_first_not_of(' ');
    if (first == std::string_view::npos) {
        return std::unexpected{"Please enter a name"};
    }
    const std::string_view trimmed = name.substr(first, name.find_last_not_of(' ') - first + 1);
    if (trimmed.size() > Game::MAX_NAME_BYTES) {
        return std::unexpected{"That name is too long"};
    }
    const bool has_control_character = std::ranges::any_of(
        trimmed, [](const char character) { return static_cast<unsigned char>(character) < 0x20 || character == 0x7F; });
    if (has_control_character) {
        return std::unexpected{"That name has characters that cannot be shown"};
    }
    return std::string{trimmed};
}

/// Recognizes an image by its first bytes, rather than trusting what the uploader says it is.
std::optional<std::string_view> detectImageType(const std::string_view content) {
    using namespace std::string_view_literals;
    if (content.starts_with("\x89PNG\r\n\x1A\n"sv)) {
        return "image/png";
    }
    if (content.starts_with("\xFF\xD8\xFF"sv)) {
        return "image/jpeg";
    }
    if (content.starts_with("RIFF"sv) && content.size() >= 12 && content.substr(8, 4) == "WEBP"sv) {
        return "image/webp";
    }
    return std::nullopt;
}

std::string makeImageId() {
    constexpr std::string_view DIGITS = "0123456789abcdef";
    constexpr std::size_t LENGTH = 32;
    std::random_device random;
    std::uniform_int_distribution<std::size_t> pick{0, DIGITS.size() - 1};
    std::string id;
    for (std::size_t i = 0; i < LENGTH; i++) {
        id.push_back(DIGITS[pick(random)]);
    }
    return id;
}

}  // namespace

std::size_t baseWidth(const CharacterSize size) noexcept {
    switch (size) {
        case CharacterSize::SMALL:
        case CharacterSize::MEDIUM:
            return 1;
        case CharacterSize::LARGE:
            return 2;
        case CharacterSize::HUGE_SIZE:
            return 3;
        case CharacterSize::GARGANTUAN:
            return 4;
    }
    std::unreachable();
}

Game::Game(const Region& region) : region_{region} {}

std::expected<UserId, std::string> Game::join(const JoinRequest& request) {
    const auto name = cleanName(request.name_);
    if (!name) {
        return std::unexpected{name.error()};
    }
    const bool is_game_master = request.role_ == Role::GAME_MASTER;
    const auto same_name = std::ranges::find(users_, *name, &User::name_);
    // The game master is recognized by role, so that someone else can take over.
    const auto existing =
        is_game_master ? std::ranges::find(users_, Role::GAME_MASTER, &User::role_) : same_name;

    if (same_name != users_.end() && same_name != existing) {
        return std::unexpected{"A player already has that name"};
    }
    if (existing != users_.end()) {
        if (existing->is_connected_) {
            return std::unexpected{is_game_master ? "There is already a game master"
                                                  : "Someone with that name is already in the game"};
        }
        if (existing->role_ != request.role_) {
            return std::unexpected{"That name belongs to the game master"};
        }
        existing->name_ = *name;
        existing->is_connected_ = true;
        return existing->id_;
    }

    if (request.color_ >= COLOR_COUNT) {
        return std::unexpected{"Unknown color"};
    }
    if (isColorTaken(request.color_, 0)) {
        return std::unexpected{"Someone else already has that color"};
    }
    users_.push_back({
        .id_ = next_user_id_,
        .name_ = *name,
        .role_ = request.role_,
        .color_ = request.color_,
        .is_connected_ = true,
    });
    next_user_id_++;
    return users_.back().id_;
}

void Game::leave(const UserId user) {
    const auto found = std::ranges::find(users_, user, &User::id_);
    if (found == users_.end()) {
        return;
    }
    found->is_connected_ = false;
    const bool has_characters =
        std::ranges::any_of(characters_, [&](const auto& entry) { return entry.second.owner_ == user; });
    if (!has_characters) {
        users_.erase(found);
    }
}

Result Game::setColor(const UserId user, const std::size_t color) {
    const auto found = std::ranges::find(users_, user, &User::id_);
    if (found == users_.end()) {
        return std::unexpected{"Join the game first"};
    }
    if (color >= COLOR_COUNT) {
        return std::unexpected{"Unknown color"};
    }
    if (isColorTaken(color, user)) {
        return std::unexpected{"Someone else already has that color"};
    }
    found->color_ = color;
    return {};
}

std::expected<CharacterId, std::string> Game::createCharacter(const UserId user, const std::string_view name,
                                                              const CharacterSize size) {
    const auto owner = findUser(user);
    if (!owner) {
        return std::unexpected{"Join the game first"};
    }
    if (characters_.size() >= MAX_CHARACTERS) {
        return std::unexpected{"The game has too many characters"};
    }
    auto clean_name = cleanName(name);
    if (!clean_name) {
        return std::unexpected{std::move(clean_name.error())};
    }
    const CharacterId id = next_character_id_;
    next_character_id_++;
    characters_.emplace(id, Character{
                                .id_ = id,
                                .name_ = std::move(*clean_name),
                                .owner_ = user,
                                .size_ = size,
                                .image_ = nullptr,
                                .position_ = std::nullopt,
                                .queue_ = {},
                                .history_ = {},
                                // The game master chooses when to reveal their characters.
                                .is_visible_ = owner->role_ == Role::PLAYER,
                                .was_seen_ = false,
                            });
    return id;
}

template <typename Change>
Result Game::changeCharacter(const UserId user, const CharacterId character, const Change& change) {
    const auto acting_user = findUser(user);
    if (!acting_user) {
        return std::unexpected{"Join the game first"};
    }
    const auto found = characters_.find(character);
    // Say the same thing either way, so that players cannot probe for hidden characters.
    if (found == characters_.end() || !canControl(*acting_user, found->second)) {
        return std::unexpected{"You do not control that character"};
    }
    return change(found->second);
}

Result Game::updateCharacter(const UserId user, const CharacterId character, const std::string_view name,
                             const CharacterSize size) {
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        auto clean_name = cleanName(name);
        if (!clean_name) {
            return std::unexpected{std::move(clean_name.error())};
        }
        if (changed.position_) {
            if (const Result check = checkPosition(*changed.position_, size); !check) {
                return check;
            }
        }
        changed.name_ = std::move(*clean_name);
        changed.size_ = size;
        return {};
    });
}

Result Game::setImage(const UserId user, const CharacterId character, std::string content) {
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        if (content.size() > MAX_IMAGE_BYTES) {
            return std::unexpected{"That image is too large"};
        }
        const auto mime_type = detectImageType(content);
        if (!mime_type) {
            return std::unexpected{"Images must be PNG, JPEG, or WebP"};
        }
        changed.image_ = std::make_shared<const Image>(makeImageId(), *mime_type, std::move(content));
        return {};
    });
}

Result Game::placeCharacter(const UserId user, const CharacterId character, const GridVector& position) {
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        if (changed.position_) {
            return std::unexpected{"That character is already on the map"};
        }
        if (const Result check = checkPosition(position, changed.size_); !check) {
            return check;
        }
        changed.position_ = position;
        changed.was_seen_ = changed.was_seen_ || changed.is_visible_;
        turn_order_.push_back(character);
        if (!current_turn_) {
            current_turn_ = character;
        }
        return {};
    });
}

Result Game::removeCharacter(const UserId user, const CharacterId character) {
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        if (!changed.position_) {
            return std::unexpected{"That character is not on the map"};
        }
        changed.position_.reset();
        changed.queue_.clear();
        changed.history_.clear();
        const auto place = std::ranges::find(turn_order_, character);
        const auto next = turn_order_.erase(place);
        if (current_turn_ == character) {
            if (turn_order_.empty()) {
                current_turn_.reset();
            } else {
                current_turn_ = next == turn_order_.end() ? turn_order_.front() : *next;
            }
        }
        return {};
    });
}

Result Game::setVisible(const UserId user, const CharacterId character, const bool is_visible) {
    if (const Result check = requireGameMaster(user); !check) {
        return check;
    }
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        const auto owner = findUser(changed.owner_);
        if (owner && owner->role_ == Role::PLAYER) {
            return std::unexpected{"Players can always see each other's characters"};
        }
        changed.is_visible_ = is_visible;
        changed.was_seen_ = changed.was_seen_ || (is_visible && changed.position_.has_value());
        return {};
    });
}

Result Game::queueAction(const UserId user, const CharacterId character, const Action& action) {
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        if (!changed.position_) {
            return std::unexpected{"That character is not on the map"};
        }
        if (changed.queue_.size() >= MAX_QUEUED_ACTIONS) {
            return std::unexpected{"That character already has too many actions planned"};
        }
        if (action.type_ == ActionType::MOVE) {
            if (const Result check = checkPosition(action.target_, changed.size_); !check) {
                return check;
            }
        }
        if (!region_.contains(action.target_)) {
            return std::unexpected{"That tile is not on the map"};
        }
        if (action.type_ == ActionType::CAST_SPHERE) {
            if (!region_.contains(action.edge_)) {
                return std::unexpected{"That tile is not on the map"};
            }
            if (action.edge_ == action.target_) {
                return std::unexpected{"Choose a different tile to set the sphere's radius"};
            }
        }
        changed.queue_.push_back(action);
        return {};
    });
}

Result Game::execute(const UserId user, const CharacterId character) {
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        if (!changed.position_ || changed.queue_.empty()) {
            return std::unexpected{"That character has no planned actions"};
        }
        GridVector destination = *changed.position_;
        for (const Action& action : changed.queue_) {
            if (action.type_ == ActionType::MOVE) {
                destination = action.target_;
            }
        }
        // The character may have grown since the move was planned.
        if (const Result check = checkPosition(destination, changed.size_); !check) {
            return check;
        }
        if (changed.history_.size() >= MAX_UNDOABLE_EXECUTIONS) {
            changed.history_.erase(changed.history_.begin());
        }
        changed.history_.push_back({*changed.position_, std::move(changed.queue_)});
        changed.queue_.clear();
        changed.position_ = destination;
        return {};
    });
}

Result Game::undo(const UserId user, const CharacterId character) {
    const bool is_game_master = requireGameMaster(user).has_value();
    return changeCharacter(user, character, [&](Character& changed) -> Result {
        if (!changed.queue_.empty()) {
            changed.queue_.pop_back();
            return {};
        }
        if (changed.history_.empty() || !is_game_master) {
            return std::unexpected{"There is nothing to undo"};
        }
        Execution& last = changed.history_.back();
        if (const Result check = checkPosition(last.position_, changed.size_); !check) {
            return check;
        }
        changed.position_ = last.position_;
        changed.queue_ = std::move(last.queue_);
        changed.history_.pop_back();
        return {};
    });
}

Result Game::moveInTurnOrder(const UserId user, const CharacterId character, const std::size_t index) {
    if (const Result check = requireGameMaster(user); !check) {
        return check;
    }
    const auto place = std::ranges::find(turn_order_, character);
    if (place == turn_order_.end() || index >= turn_order_.size()) {
        return std::unexpected{"That character cannot be moved there in the turn order"};
    }
    turn_order_.erase(place);
    turn_order_.insert(turn_order_.begin() + static_cast<std::ptrdiff_t>(index), character);
    return {};
}

Result Game::advanceTurn(const UserId user, const bool is_forward) {
    if (const Result check = requireGameMaster(user); !check) {
        return check;
    }
    if (!current_turn_) {
        return std::unexpected{"There are no characters on the map"};
    }
    const auto place = std::ranges::find(turn_order_, *current_turn_);
    const auto index = static_cast<std::size_t>(place - turn_order_.begin());
    const std::size_t step = is_forward ? 1 : turn_order_.size() - 1;
    current_turn_ = turn_order_[(index + step) % turn_order_.size()];
    return {};
}

const std::vector<User>& Game::users() const noexcept {
    return users_;
}

std::optional<User> Game::findUser(const UserId user) const {
    const auto found = std::ranges::find(users_, user, &User::id_);
    return found == users_.end() ? std::nullopt : std::optional{*found};
}

const std::map<CharacterId, Character>& Game::characters() const noexcept {
    return characters_;
}

bool Game::canControl(const User& user, const Character& character) const noexcept {
    return user.role_ == Role::GAME_MASTER || character.owner_ == user.id_;
}

const std::vector<CharacterId>& Game::turnOrder() const noexcept {
    return turn_order_;
}

std::optional<CharacterId> Game::currentTurn() const noexcept {
    return current_turn_;
}

std::shared_ptr<const Image> Game::findImage(const std::string_view id) const {
    for (const auto& [character_id, character] : characters_) {
        if (character.image_ && character.image_->id_ == id) {
            return character.image_;
        }
    }
    return nullptr;
}

Result Game::requireGameMaster(const UserId user) const {
    const auto found = findUser(user);
    if (!found || found->role_ != Role::GAME_MASTER) {
        return std::unexpected{"Only the game master can do that"};
    }
    return {};
}

bool Game::isColorTaken(const std::size_t color, const UserId except) const {
    return std::ranges::any_of(users_, [&](const User& user) { return user.color_ == color && user.id_ != except; });
}

Result Game::checkPosition(const GridVector& position, const CharacterSize size) const {
    // Check the corner first, so that adding the width cannot overflow.
    const std::size_t reach = baseWidth(size) - 1;
    if (!region_.contains(position) || !region_.contains({position.x_ + reach, position.y_ + reach, position.z_})) {
        return std::unexpected{"The character does not fit on the map there"};
    }
    // Only the chosen tile has to be suitable, so that large characters can stand on rough ground.
    const bool has_ground =
        position.z_ > 0 && region_.at({position.x_, position.y_, position.z_ - 1}) != VoxelType::AIR;
    if (!has_ground || region_.at(position) != VoxelType::AIR) {
        return std::unexpected{"Characters must stand on open ground"};
    }
    return {};
}

}  // namespace cube_magic
