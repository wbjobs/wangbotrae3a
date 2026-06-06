#include "encoding_utils.h"

#include <cstring>
#include <sstream>
#include <iomanip>

#ifdef _WIN32
#include <windows.h>
#endif

namespace industrial {
namespace encoding {

bool is_valid_utf8(const char* data, size_t len) {
    if (!data || len == 0) return true;

    size_t i = 0;
    while (i < len) {
        unsigned char c = static_cast<unsigned char>(data[i]);

        if (c < 0x80) {
            i++;
            continue;
        }

        size_t bytes_needed = 0;
        if ((c & 0xE0) == 0xC0) {
            bytes_needed = 1;
            if (c < 0xC2) return false;
        } else if ((c & 0xF0) == 0xE0) {
            bytes_needed = 2;
        } else if ((c & 0xF8) == 0xF0) {
            bytes_needed = 3;
            if (c > 0xF4) return false;
        } else {
            return false;
        }

        if (i + bytes_needed >= len) return false;

        for (size_t j = 1; j <= bytes_needed; j++) {
            unsigned char cont = static_cast<unsigned char>(data[i + j]);
            if ((cont & 0xC0) != 0x80) return false;
        }

        i += bytes_needed + 1;
    }

    return true;
}

bool is_valid_utf8(const std::string& s) {
    return is_valid_utf8(s.data(), s.size());
}

std::string sanitize_utf8(const std::string& input) {
    if (is_valid_utf8(input)) {
        return input;
    }

    std::string result;
    result.reserve(input.size());

    size_t i = 0;
    while (i < input.size()) {
        unsigned char c = static_cast<unsigned char>(input[i]);

        if (c < 0x80) {
            result.push_back(static_cast<char>(c));
            i++;
            continue;
        }

        size_t bytes_needed = 0;
        bool valid_start = false;

        if ((c & 0xE0) == 0xC0 && c >= 0xC2) {
            bytes_needed = 1;
            valid_start = true;
        } else if ((c & 0xF0) == 0xE0) {
            bytes_needed = 2;
            valid_start = true;
        } else if ((c & 0xF8) == 0xF0 && c <= 0xF4) {
            bytes_needed = 3;
            valid_start = true;
        }

        if (!valid_start || i + bytes_needed >= input.size()) {
            result.append("\xEF\xBF\xBD");
            i++;
            continue;
        }

        bool valid_sequence = true;
        for (size_t j = 1; j <= bytes_needed; j++) {
            unsigned char cont = static_cast<unsigned char>(input[i + j]);
            if ((cont & 0xC0) != 0x80) {
                valid_sequence = false;
                break;
            }
        }

        if (valid_sequence) {
            result.append(input.substr(i, bytes_needed + 1));
            i += bytes_needed + 1;
        } else {
            result.append("\xEF\xBF\xBD");
            i++;
        }
    }

    return result;
}

#ifdef _WIN32
std::string gbk_to_utf8(const std::string& gbk_str) {
    if (gbk_str.empty()) return "";

    int len = MultiByteToWideChar(CP_ACP, 0, gbk_str.c_str(),
        static_cast<int>(gbk_str.size()), nullptr, 0);
    if (len <= 0) return sanitize_utf8(gbk_str);

    std::wstring wide_str(static_cast<size_t>(len), L'\0');
    MultiByteToWideChar(CP_ACP, 0, gbk_str.c_str(),
        static_cast<int>(gbk_str.size()), &wide_str[0], len);

    int utf8_len = WideCharToMultiByte(CP_UTF8, 0, wide_str.c_str(), len,
        nullptr, 0, nullptr, nullptr);
    if (utf8_len <= 0) return sanitize_utf8(gbk_str);

    std::string utf8_str(static_cast<size_t>(utf8_len), '\0');
    WideCharToMultiByte(CP_UTF8, 0, wide_str.c_str(), len,
        &utf8_str[0], utf8_len, nullptr, nullptr);

    if (!is_valid_utf8(utf8_str)) {
        return sanitize_utf8(utf8_str);
    }

    return utf8_str;
}
#endif

std::string ensure_utf8(const std::string& input) {
    if (input.empty()) return input;

    if (is_valid_utf8(input)) {
        return input;
    }

#ifdef _WIN32
    std::string converted = gbk_to_utf8(input);
    if (is_valid_utf8(converted)) {
        return converted;
    }
#endif

    return sanitize_utf8(input);
}

std::string sanitize_topic(const std::string& topic) {
    std::string result = ensure_utf8(topic);

    for (char& c : result) {
        if (c == '\0' || c == ' ' || c == '\t' || c == '\n' || c == '\r') {
            c = '_';
        }
    }

    return result;
}

} // namespace encoding
} // namespace industrial
