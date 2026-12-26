cmake_minimum_required(VERSION 3.28)

project(cube_magic VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 23)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

find_package(Boost 1.83 REQUIRED)
find_package(Threads REQUIRED)

add_library(cube_magic_core STATIC
    src/game.cpp
    src/game_messages.cpp
    src/json.cpp
    src/noise.cpp
    src/options.cpp
    src/protocol.cpp
    src/region.cpp
    src/server.cpp
    src/static_files.cpp
    src/terrain_generator.cpp
    src/underground_generator.cpp
)
target_include_directories(cube_magic_core PUBLIC include)
target_link_libraries(cube_magic_core PUBLIC Boost::headers Threads::Threads)
target_compile_options(cube_magic_core PRIVATE -Wall -Wextra -Wpedantic -Wshadow -Wconversion)

add_executable(cube_magic_server src/main.cpp)
target_link_libraries(cube_magic_server PRIVATE cube_magic_core)
target_compile_options(cube_magic_server PRIVATE -Wall -Wextra -Wpedantic -Wshadow -Wconversion)

include(CTest)
if(BUILD_TESTING)
    find_package(GTest REQUIRED)
    include(GoogleTest)
    add_executable(cube_magic_tests
        test/game_messages_test.cpp
        test/game_test.cpp
        test/options_test.cpp
        test/protocol_test.cpp
        test/region_test.cpp
        test/static_files_test.cpp
        test/terrain_generator_test.cpp
        test/underground_generator_test.cpp
    )
    target_link_libraries(cube_magic_tests PRIVATE cube_magic_core GTest::gtest_main)
    gtest_discover_tests(cube_magic_tests)
endif()
