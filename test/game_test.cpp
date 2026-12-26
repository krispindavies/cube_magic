#include "cube_magic/game.hpp"

#include <gtest/gtest.h>

#include <string>
#include <vector>

namespace cube_magic {
namespace {

/// A flat 10 x 10 floor, where characters stand at z = 1.
Region makeFloor() {
    Region region{{10, 10, 5}};
    for (std::size_t y = 0; y < 10; y++) {
        for (std::size_t x = 0; x < 10; x++) {
            region.set({x, y, 0}, VoxelType::STONE);
        }
    }
    return region;
}

class GameTest : public testing::Test {
protected:
    [[nodiscard]] CharacterId addPlaced(const UserId user, const std::string& name, const GridVector& position) {
        const CharacterId id = game_.createCharacter(user, name, CharacterSize::MEDIUM).value();
        EXPECT_TRUE(game_.placeCharacter(user, id, position));
        return id;
    }

    [[nodiscard]] const Character& character(const CharacterId id) const {
        return game_.characters().at(id);
    }

    const Region region_{makeFloor()};
    Game game_{region_};
    const UserId master_{game_.join({"Morgan", Role::GAME_MASTER, 0}).value()};
    const UserId alice_{game_.join({"Alice", Role::PLAYER, 1}).value()};
    const UserId bob_{game_.join({"Bob", Role::PLAYER, 2}).value()};
};

TEST_F(GameTest, RejectsDuplicateUsers) {
    EXPECT_FALSE(game_.join({"Alice", Role::PLAYER, 5}));
    EXPECT_FALSE(game_.join({"Carol", Role::PLAYER, 1}));
    EXPECT_FALSE(game_.join({"Carol", Role::GAME_MASTER, 5}));
    EXPECT_FALSE(game_.join({"Morgan", Role::PLAYER, 5}));
    EXPECT_FALSE(game_.join({"  ", Role::PLAYER, 5}));
    EXPECT_FALSE(game_.join({"Carol", Role::PLAYER, Game::COLOR_COUNT}));
    EXPECT_TRUE(game_.join({" Carol ", Role::PLAYER, 5}));
    EXPECT_EQ(game_.users().back().name_, "Carol");
}

TEST_F(GameTest, RejoiningGivesCharactersAndColorBack) {
    const CharacterId id = addPlaced(alice_, "Aria", {1, 1, 1});
    game_.leave(alice_);
    EXPECT_TRUE(character(id).position_);
    EXPECT_FALSE(game_.join({"Carol", Role::PLAYER, 1})) << "Alice's color is still in use";
    EXPECT_EQ(game_.join({"Alice", Role::PLAYER, 7}), alice_);
    EXPECT_EQ(game_.findUser(alice_)->color_, 1U);
    EXPECT_TRUE(game_.removeCharacter(alice_, id));
}

TEST_F(GameTest, ForgetsUsersWithoutCharacters) {
    game_.leave(bob_);
    EXPECT_FALSE(game_.findUser(bob_));
    EXPECT_TRUE(game_.join({"Carol", Role::PLAYER, 2}));
}

TEST_F(GameTest, NewGameMasterTakesOverCharacters) {
    const CharacterId id = addPlaced(master_, "Goblin", {1, 1, 1});
    game_.leave(master_);
    const auto next = game_.join({"Robin", Role::GAME_MASTER, 9});
    ASSERT_TRUE(next);
    EXPECT_EQ(*next, master_);
    EXPECT_EQ(game_.findUser(master_)->name_, "Robin");
    EXPECT_TRUE(game_.removeCharacter(*next, id));
}

TEST_F(GameTest, OnlyOwnersAndTheGameMasterControlCharacters) {
    const CharacterId id = addPlaced(alice_, "Aria", {1, 1, 1});
    EXPECT_FALSE(game_.removeCharacter(bob_, id));
    EXPECT_FALSE(game_.updateCharacter(bob_, id, "Stolen", CharacterSize::LARGE));
    EXPECT_FALSE(game_.setImage(bob_, id, "\x89PNG\r\n\x1A\n"));
    EXPECT_TRUE(game_.updateCharacter(alice_, id, "Aria the Bold", CharacterSize::LARGE));
    EXPECT_TRUE(game_.removeCharacter(master_, id));
}

TEST_F(GameTest, RemovingKeepsTheSheet) {
    const CharacterId id = addPlaced(alice_, "Aria", {1, 1, 1});
    EXPECT_FALSE(game_.placeCharacter(alice_, id, {2, 2, 1})) << "Already on the map";
    ASSERT_TRUE(game_.removeCharacter(alice_, id));
    EXPECT_EQ(character(id).name_, "Aria");
    EXPECT_TRUE(game_.turnOrder().empty());
    EXPECT_FALSE(game_.currentTurn());
    EXPECT_FALSE(game_.removeCharacter(alice_, id));
    EXPECT_TRUE(game_.placeCharacter(alice_, id, {2, 2, 1}));
}

TEST_F(GameTest, CharactersMustStandOnOpenGroundInsideTheMap) {
    const CharacterId id = game_.createCharacter(alice_, "Aria", CharacterSize::HUGE_SIZE).value();
    EXPECT_FALSE(game_.placeCharacter(alice_, id, {1, 1, 0})) << "Inside rock";
    EXPECT_FALSE(game_.placeCharacter(alice_, id, {1, 1, 2})) << "In the air";
    EXPECT_FALSE(game_.placeCharacter(alice_, id, {8, 1, 1})) << "Base reaches past the edge";
    EXPECT_FALSE(game_.placeCharacter(alice_, id, {static_cast<std::size_t>(-1), 1, 1}));
    EXPECT_TRUE(game_.placeCharacter(alice_, id, {7, 1, 1}));
    EXPECT_FALSE(game_.updateCharacter(alice_, id, "Aria", CharacterSize::GARGANTUAN));
    EXPECT_EQ(character(id).size_, CharacterSize::HUGE_SIZE);
}

TEST_F(GameTest, TurnOrderAdvancesAndWraps) {
    const CharacterId first = addPlaced(alice_, "Aria", {1, 1, 1});
    const CharacterId second = addPlaced(bob_, "Brom", {2, 1, 1});
    const CharacterId third = addPlaced(master_, "Goblin", {3, 1, 1});
    EXPECT_EQ(game_.currentTurn(), first);
    EXPECT_FALSE(game_.advanceTurn(alice_, true));
    ASSERT_TRUE(game_.advanceTurn(master_, false));
    EXPECT_EQ(game_.currentTurn(), third);
    ASSERT_TRUE(game_.advanceTurn(master_, true));
    EXPECT_EQ(game_.currentTurn(), first);

    EXPECT_FALSE(game_.moveInTurnOrder(alice_, third, 0));
    ASSERT_TRUE(game_.moveInTurnOrder(master_, third, 0));
    EXPECT_EQ(game_.turnOrder(), (std::vector{third, first, second}));
    EXPECT_EQ(game_.currentTurn(), first) << "Reordering does not change whose turn it is";
    EXPECT_FALSE(game_.moveInTurnOrder(master_, third, 3));
}

TEST_F(GameTest, RemovingTheCurrentCharacterPassesTheTurn) {
    const CharacterId first = addPlaced(alice_, "Aria", {1, 1, 1});
    const CharacterId second = addPlaced(bob_, "Brom", {2, 1, 1});
    ASSERT_TRUE(game_.advanceTurn(master_, true));
    ASSERT_TRUE(game_.removeCharacter(bob_, second));
    EXPECT_EQ(game_.currentTurn(), first);
}

TEST_F(GameTest, GameMasterRevealsCharacters) {
    const CharacterId goblin = addPlaced(master_, "Goblin", {1, 1, 1});
    EXPECT_FALSE(character(goblin).is_visible_);
    EXPECT_FALSE(character(goblin).was_seen_);
    EXPECT_FALSE(game_.setVisible(alice_, goblin, true));
    ASSERT_TRUE(game_.setVisible(master_, goblin, true));
    ASSERT_TRUE(game_.setVisible(master_, goblin, false));
    EXPECT_TRUE(character(goblin).was_seen_);

    const CharacterId aria = addPlaced(alice_, "Aria", {2, 1, 1});
    EXPECT_FALSE(game_.setVisible(master_, aria, false));
}

TEST_F(GameTest, ExecutingMovesToTheLastQueuedMove) {
    const CharacterId id = addPlaced(alice_, "Aria", {1, 1, 1});
    EXPECT_FALSE(game_.execute(alice_, id)) << "Nothing is queued";
    ASSERT_TRUE(game_.queueAction(alice_, id, {ActionType::MOVE, {2, 2, 1}, {}}));
    ASSERT_TRUE(game_.queueAction(alice_, id, {ActionType::MOVE, {3, 3, 1}, {}}));
    ASSERT_TRUE(game_.queueAction(alice_, id, {ActionType::ATTACK, {4, 3, 1}, {}}));
    EXPECT_EQ(character(id).position_, (GridVector{1, 1, 1})) << "Nothing moves until executed";
    ASSERT_TRUE(game_.execute(alice_, id));
    EXPECT_EQ(character(id).position_, (GridVector{3, 3, 1}));
    EXPECT_TRUE(character(id).queue_.empty());
}

TEST_F(GameTest, PlayersUndoOnlyQueuedActions) {
    const CharacterId id = addPlaced(alice_, "Aria", {1, 1, 1});
    ASSERT_TRUE(game_.queueAction(alice_, id, {ActionType::MOVE, {2, 2, 1}, {}}));
    ASSERT_TRUE(game_.queueAction(alice_, id, {ActionType::CAST_SPHERE, {5, 5, 1}, {7, 5, 1}}));
    ASSERT_TRUE(game_.undo(alice_, id));
    ASSERT_EQ(character(id).queue_.size(), 1U);
    EXPECT_EQ(character(id).queue_[0].type_, ActionType::MOVE);
    ASSERT_TRUE(game_.execute(alice_, id));
    EXPECT_FALSE(game_.undo(alice_, id));
    EXPECT_EQ(character(id).position_, (GridVector{2, 2, 1}));
}

TEST_F(GameTest, GameMasterUndoesExecutionsThenTheirActions) {
    const CharacterId id = addPlaced(alice_, "Aria", {1, 1, 1});
    ASSERT_TRUE(game_.queueAction(alice_, id, {ActionType::MOVE, {2, 2, 1}, {}}));
    ASSERT_TRUE(game_.queueAction(alice_, id, {ActionType::ATTACK, {3, 2, 1}, {}}));
    ASSERT_TRUE(game_.execute(alice_, id));
    ASSERT_TRUE(game_.undo(master_, id));
    EXPECT_EQ(character(id).position_, (GridVector{1, 1, 1}));
    EXPECT_EQ(character(id).queue_.size(), 2U);
    ASSERT_TRUE(game_.undo(master_, id));
    ASSERT_TRUE(game_.undo(master_, id));
    EXPECT_TRUE(character(id).queue_.empty());
    EXPECT_FALSE(game_.undo(master_, id));
}

TEST_F(GameTest, RejectsActionsThatMakeNoSense) {
    const CharacterId id = addPlaced(alice_, "Aria", {1, 1, 1});
    EXPECT_FALSE(game_.queueAction(bob_, id, {ActionType::MOVE, {2, 2, 1}, {}}));
    EXPECT_FALSE(game_.queueAction(alice_, id, {ActionType::MOVE, {2, 2, 3}, {}})) << "In the air";
    EXPECT_FALSE(game_.queueAction(alice_, id, {ActionType::ATTACK, {10, 2, 1}, {}}));
    EXPECT_FALSE(game_.queueAction(alice_, id, {ActionType::CAST_SPHERE, {2, 2, 1}, {2, 2, 1}}));
    EXPECT_FALSE(game_.queueAction(alice_, id, {ActionType::CAST_SPHERE, {2, 2, 1}, {2, 20, 1}}));
    EXPECT_FALSE(game_.execute(bob_, id));
    EXPECT_FALSE(game_.undo(bob_, id));
    ASSERT_TRUE(game_.queueAction(master_, id, {ActionType::MOVE, {2, 2, 1}, {}}));
    ASSERT_TRUE(game_.removeCharacter(alice_, id));
    EXPECT_TRUE(character(id).queue_.empty());
    EXPECT_FALSE(game_.queueAction(alice_, id, {ActionType::MOVE, {2, 2, 1}, {}}));
}

TEST_F(GameTest, AcceptsOnlyRealImages) {
    const CharacterId id = game_.createCharacter(alice_, "Aria", CharacterSize::SMALL).value();
    EXPECT_FALSE(game_.setImage(alice_, id, "<svg onload=alert(1)>"));
    EXPECT_FALSE(game_.setImage(alice_, id, "\xFF\xD8\xFF" + std::string(Game::MAX_IMAGE_BYTES, 'x')));
    ASSERT_TRUE(game_.setImage(alice_, id, "\xFF\xD8\xFF rest"));
    const std::string image_id = character(id).image_->id_;
    ASSERT_TRUE(game_.findImage(image_id));
    EXPECT_EQ(game_.findImage(image_id)->mime_type_, "image/jpeg");
    ASSERT_TRUE(game_.setImage(alice_, id, "\xFF\xD8\xFF new"));
    EXPECT_FALSE(game_.findImage(image_id)) << "Replaced images are dropped";
}

}  // namespace
}  // namespace cube_magic
