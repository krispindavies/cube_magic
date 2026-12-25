#include "cube_magic/static_files.hpp"

#include <gtest/gtest.h>
#include <unistd.h>

#include <filesystem>
#include <fstream>
#include <string>

namespace cube_magic {
namespace {

class StaticFilesTest : public testing::Test {
protected:
    void SetUp() override {
        std::filesystem::remove_all(directory_);
        std::filesystem::create_directories(directory_ / "root/assets");
        std::filesystem::create_directories(directory_ / "root-sibling");
        writeFile(directory_ / "root/index.html", "home");
        writeFile(directory_ / "root/assets/app.js", "code");
        writeFile(directory_ / "secret.txt", "secret");
        writeFile(directory_ / "root-sibling/secret.txt", "secret");
        std::filesystem::create_symlink(directory_ / "secret.txt", directory_ / "root/link.txt");
    }

    void TearDown() override {
        std::filesystem::remove_all(directory_);
    }

    static void writeFile(const std::filesystem::path& path, const std::string& content) {
        std::ofstream{path} << content;
    }

    // CTest runs each test in its own process, possibly at the same time.
    const std::filesystem::path directory_{std::filesystem::temp_directory_path() /
                                           ("cube_magic_static_" + std::to_string(getpid()))};
    const std::filesystem::path root_{directory_ / "root"};
};

TEST_F(StaticFilesTest, ServesFilesInsideTheRoot) {
    const auto home = loadStaticFile(root_, "/");
    ASSERT_TRUE(home);
    EXPECT_EQ(home->content_, "home");
    EXPECT_EQ(home->mime_type_, "text/html; charset=utf-8");

    const auto script = loadStaticFile(root_, "/assets/app.js?v=1");
    ASSERT_TRUE(script);
    EXPECT_EQ(script->content_, "code");
    EXPECT_EQ(script->mime_type_, "text/javascript; charset=utf-8");
}

TEST_F(StaticFilesTest, RefusesPathsOutsideTheRoot) {
    EXPECT_FALSE(loadStaticFile(root_, "/../secret.txt"));
    EXPECT_FALSE(loadStaticFile(root_, "/assets/../../secret.txt"));
    EXPECT_FALSE(loadStaticFile(root_, "/../root-sibling/secret.txt"));
    EXPECT_FALSE(loadStaticFile(root_, "/%2e%2e/secret.txt"));
    EXPECT_FALSE(loadStaticFile(root_, "/link.txt"));
    EXPECT_FALSE(loadStaticFile(root_, "/" + (directory_ / "secret.txt").string()));
    EXPECT_FALSE(loadStaticFile(root_, "secret.txt"));
}

TEST_F(StaticFilesTest, RefusesMissingFilesAndDirectories) {
    EXPECT_FALSE(loadStaticFile(root_, "/missing.html"));
    EXPECT_FALSE(loadStaticFile(root_, "/assets"));
    EXPECT_FALSE(loadStaticFile(root_, ""));
}

}  // namespace
}  // namespace cube_magic
