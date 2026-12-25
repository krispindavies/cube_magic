#include "cube_magic/options.hpp"

#include <gtest/gtest.h>

#include <vector>

namespace cube_magic {
namespace {

using Arguments = std::vector<std::string_view>;

TEST(OptionsTest, DefaultsToThisComputerOnly) {
    const auto options = parseOptions(Arguments{});
    ASSERT_TRUE(options);
    EXPECT_EQ(options->address_, "127.0.0.1");
    EXPECT_EQ(options->port_, 8080);
}

TEST(OptionsTest, ReadsEveryOption) {
    const auto options = parseOptions(
        Arguments{"--address", "0.0.0.0", "--port", "9000", "--web-root", "/srv", "--seed", "42", "--map",
                  "underground"});
    ASSERT_TRUE(options);
    EXPECT_EQ(options->address_, "0.0.0.0");
    EXPECT_EQ(options->port_, 9000);
    EXPECT_EQ(options->web_root_, "/srv");
    EXPECT_EQ(options->seed_, 42U);
    EXPECT_EQ(options->map_, MapType::UNDERGROUND);
}

TEST(OptionsTest, RejectsBadInput) {
    EXPECT_FALSE(parseOptions(Arguments{"--port"}));
    EXPECT_FALSE(parseOptions(Arguments{"--port", "65536"}));
    EXPECT_FALSE(parseOptions(Arguments{"--port", "80x"}));
    EXPECT_FALSE(parseOptions(Arguments{"--seed", "-1"}));
    EXPECT_FALSE(parseOptions(Arguments{"--map", "moon"}));
    EXPECT_FALSE(parseOptions(Arguments{"--unknown"}));
}

}  // namespace
}  // namespace cube_magic
