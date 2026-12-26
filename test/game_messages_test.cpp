#include "cube_magic/game_messages.hpp"

#include <boost/json.hpp>
#include <gtest/gtest.h>

#include <optional>
#include <string>

namespace cube_magic {
namespace {

namespace json = boost::json;

class GameMessagesTest : public testing::Test {
protected:
    GameMessagesTest() {
        region_.set({1, 1, 0}, VoxelType::STONE);
        EXPECT_TRUE(send(master_, R"({"type":"join","name":"Morgan","role":"gameMaster","color":0})"));
        EXPECT_TRUE(send(player_, R"({"type":"join","name":"Alice","role":"player","color":1})"));
    }

    Result send(std::optional<UserId>& user, const std::string& message) {
        return handleTextMessage(game_, user, message);
    }

    [[nodiscard]] json::array charactersSeenBy(const std::optional<UserId>& user) const {
        return json::parse(encodeState(game_, user)).at("characters").as_array();
    }

    Region region_{{4, 4, 4}};
    Game game_{region_};
    std::optional<UserId> master_;
    std::optional<UserId> player_;
};

TEST_F(GameMessagesTest, HidesCharactersUntilRevealed) {
    ASSERT_TRUE(send(master_, R"({"type":"createCharacter","name":"Dragon","size":"small"})"));
    EXPECT_EQ(charactersSeenBy(master_).size(), 1U);
    EXPECT_TRUE(charactersSeenBy(player_).empty()) << "Not on the map yet";

    ASSERT_TRUE(send(master_, R"({"type":"placeCharacter","character":1,"position":[1,1,1]})"));
    EXPECT_EQ(charactersSeenBy(player_), json::parse(R"([{"id":1,"known":false}])"));
    EXPECT_EQ(encodeState(game_, player_).find("Dragon"), std::string::npos);

    ASSERT_TRUE(send(master_, R"({"type":"setVisible","character":1,"visible":true})"));
    EXPECT_EQ(charactersSeenBy(player_)[0].at("name"), "Dragon");
    EXPECT_EQ(charactersSeenBy(player_)[0].at("position"), json::parse("[1,1,1]"));
    EXPECT_FALSE(charactersSeenBy(player_)[0].at("canControl").as_bool());

    ASSERT_TRUE(send(master_, R"({"type":"setVisible","character":1,"visible":false})"));
    EXPECT_EQ(charactersSeenBy(player_)[0].at("name"), "Dragon") << "Players remember it";
    EXPECT_TRUE(charactersSeenBy(player_)[0].at("position").is_null()) << "But not where it is";
}

TEST_F(GameMessagesTest, SharesPlansOfVisibleCharactersOnly) {
    ASSERT_TRUE(send(master_, R"({"type":"createCharacter","name":"Dragon","size":"small"})"));
    ASSERT_TRUE(send(master_, R"({"type":"placeCharacter","character":1,"position":[1,1,1]})"));
    ASSERT_TRUE(send(master_, R"({"type":"setVisible","character":1,"visible":true})"));
    ASSERT_TRUE(send(master_, R"({"type":"queueAction","character":1,"action":"attack","target":[2,1,1]})"));
    ASSERT_TRUE(send(
        master_, R"({"type":"queueAction","character":1,"action":"castSphere","target":[2,1,1],"edge":[3,1,1]})"));
    EXPECT_EQ(charactersSeenBy(player_)[0].at("queue"),
              json::parse(R"([{"action":"attack","target":[2,1,1]},
                              {"action":"castSphere","target":[2,1,1],"edge":[3,1,1]}])"));
    EXPECT_FALSE(charactersSeenBy(player_)[0].at("canUndo").as_bool());
    EXPECT_TRUE(charactersSeenBy(master_)[0].at("canUndo").as_bool());

    ASSERT_TRUE(send(master_, R"({"type":"setVisible","character":1,"visible":false})"));
    EXPECT_TRUE(charactersSeenBy(player_)[0].at("queue").as_array().empty());
    EXPECT_EQ(charactersSeenBy(master_)[0].at("queue").as_array().size(), 2U);

    EXPECT_FALSE(send(player_, R"({"type":"execute","character":1})"));
    EXPECT_FALSE(send(master_, R"({"type":"queueAction","character":1,"action":"dance","target":[2,1,1]})"));
    EXPECT_FALSE(send(master_, R"({"type":"queueAction","character":1,"action":"castSphere","target":[2,1,1]})"));
    ASSERT_TRUE(send(master_, R"({"type":"execute","character":1})"));
    ASSERT_TRUE(send(master_, R"({"type":"undo","character":1})"));
    EXPECT_EQ(charactersSeenBy(master_)[0].at("queue").as_array().size(), 2U);
}

TEST_F(GameMessagesTest, SendsOnlyUsersBeforeJoining) {
    const json::value lobby = json::parse(encodeState(game_, std::nullopt));
    EXPECT_EQ(lobby.at("type"), "lobby");
    EXPECT_EQ(lobby.at("users").as_array().size(), 2U);
    EXPECT_FALSE(lobby.as_object().contains("characters"));
}

TEST_F(GameMessagesTest, RejectsInvalidMessages) {
    for (const std::string message : {
             "",
             "{",
             "[]",
             R"({"type":5})",
             R"({"type":"unknown","character":1})",
             R"({"type":"createCharacter","name":"A","size":"enormous"})",
             R"({"type":"placeCharacter","character":-1,"position":[1,1,1]})",
             R"({"type":"placeCharacter","character":1,"position":[1,1]})",
             R"({"type":"placeCharacter","character":1,"position":[1,1,1.5]})",
             R"({"type":"join","name":"Again","role":"player","color":3})",
         }) {
        EXPECT_FALSE(send(player_, message)) << message;
    }
    std::optional<UserId> stranger;
    EXPECT_FALSE(send(stranger, R"({"type":"createCharacter","name":"A","size":"small"})"));
    EXPECT_FALSE(send(stranger, R"({"type":"join","name":"A","role":"king","color":3})"));
}

TEST_F(GameMessagesTest, UploadsImages) {
    ASSERT_TRUE(send(player_, R"({"type":"createCharacter","name":"Aria","size":"small"})"));
    const std::string header{"\x03\x00\x01\x00\x00\x00", 6};
    EXPECT_FALSE(handleBinaryMessage(game_, player_, header));
    EXPECT_FALSE(handleBinaryMessage(game_, std::nullopt, header + "\xFF\xD8\xFF"));
    EXPECT_FALSE(handleBinaryMessage(game_, player_, "\x02" + header.substr(1) + "\xFF\xD8\xFF"));
    ASSERT_TRUE(handleBinaryMessage(game_, player_, header + "\xFF\xD8\xFF"));
    EXPECT_EQ(charactersSeenBy(player_)[0].at("image").as_string().size(), 32U);
}

}  // namespace
}  // namespace cube_magic
