#pragma once

#include <string>
#include <vector>
#include <cstdint>

namespace industrial {
namespace encoding {

bool is_valid_utf8(const char* data, size_t len);
bool is_valid_utf8(const std::string& s);

std::string sanitize_utf8(const std::string& input);

#ifdef _WIN32
std::string gbk_to_utf8(const std::string& gbk_str);
#endif

std::string ensure_utf8(const std::string& input);

std::string sanitize_topic(const std::string& topic);

} // namespace encoding
} // namespace industrial
