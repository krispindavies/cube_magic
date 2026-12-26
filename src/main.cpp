#include "cube_magic/game.hpp"
#include "cube_magic/options.hpp"
#include "cube_magic/protocol.hpp"
#include "cube_magic/server.hpp"
#include "cube_magic/static_files.hpp"
#include "cube_magic/terrain_generator.hpp"
#include "cube_magic/underground_generator.hpp"

#include <cstdlib>
#include <exception>
#include <iostream>
#include <string_view>
#include <utility>
#include <vector>

namespace {

struct Map {
    cube_magic::Region region_;
    std::size_t starting_level_{0};
};

Map generateMap(const cube_magic::Options& options) {
    if (options.map_ == cube_magic::MapType::UNDERGROUND) {
        cube_magic::UndergroundMap map = cube_magic::generateUnderground(options.seed_);
        return {std::move(map.region_), map.starting_level_};
    }
    return {cube_magic::generateTerrain(cube_magic::FULL_REGION_SIZE, options.seed_),
            cube_magic::FULL_REGION_SIZE.z_ - 1};
}

}  // namespace

int main(const int argument_count, const char* const* const argument_values) {
    try {
        const std::vector<std::string_view> arguments(argument_values + 1,
                                                      argument_values + argument_count);
        const auto options = cube_magic::parseOptions(arguments);
        if (!options) {
            std::cerr << options.error() << "\n\n" << cube_magic::USAGE;
            return EXIT_FAILURE;
        }
        if (options->show_help_) {
            std::cout << cube_magic::USAGE;
            return EXIT_SUCCESS;
        }
        if (!cube_magic::resolveStaticPath(options->web_root_, "/")) {
            std::cerr << "No index.html in " << options->web_root_
                      << ". Build the web client or set --web-root.\n";
            return EXIT_FAILURE;
        }

        const Map map = generateMap(*options);
        const std::vector<cube_magic::Message> messages =
            cube_magic::encodeRegion(map.region_, map.starting_level_);
        std::size_t total_bytes = 0;
        for (const auto& message : messages) {
            total_bytes += message.size();
        }
        std::cout << "Generated region: " << messages.size() - 1 << " chunks, "
                  << total_bytes / 1024 << " KiB encoded\n";

        cube_magic::Game game{map.region_};
        cube_magic::runServer({options->address_, options->port_, options->web_root_}, messages, game);
        return EXIT_SUCCESS;
    } catch (const std::exception& error) {
        std::cerr << "Error: " << error.what() << '\n';
        return EXIT_FAILURE;
    }
}
