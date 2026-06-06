#include "s7_protocol.h"

#include <cstring>
#include <algorithm>
#include <stdexcept>

namespace industrial {

uint16_t S7ProtocolParser::read_u16_be(const uint8_t* p) {
    return (static_cast<uint16_t>(p[0]) << 8) | static_cast<uint16_t>(p[1]);
}

uint32_t S7ProtocolParser::read_u32_be(const uint8_t* p) {
    return (static_cast<uint32_t>(p[0]) << 24) |
           (static_cast<uint32_t>(p[1]) << 16) |
           (static_cast<uint32_t>(p[2]) << 8) |
           static_cast<uint32_t>(p[3]);
}

int16_t S7ProtocolParser::to_int16_be(const uint8_t* p) {
    return static_cast<int16_t>(read_u16_be(p));
}

uint16_t S7ProtocolParser::to_uint16_be(const uint8_t* p) {
    return read_u16_be(p);
}

int32_t S7ProtocolParser::to_int32_be(const uint8_t* p) {
    return static_cast<int32_t>(read_u32_be(p));
}

uint32_t S7ProtocolParser::to_uint32_be(const uint8_t* p) {
    return read_u32_be(p);
}

float S7ProtocolParser::to_float32_be(const uint8_t* p) {
    uint32_t raw = read_u32_be(p);
    float result;
    std::memcpy(&result, &raw, sizeof(float));
    return result;
}

double S7ProtocolParser::to_float64_be(const uint8_t* p) {
    uint64_t raw = 0;
    for (int i = 0; i < 8; ++i) {
        raw = (raw << 8) | static_cast<uint64_t>(p[i]);
    }
    double result;
    std::memcpy(&result, &raw, sizeof(double));
    return result;
}

bool S7ProtocolParser::parse_tpkt(const uint8_t* data, size_t len, S7TpktHeader& out) {
    if (len < 4) return false;
    out.version = data[0];
    out.reserved = data[1];
    out.length = read_u16_be(data + 2);
    if (out.version != 0x03) return false;
    if (out.length > len) return false;
    return true;
}

bool S7ProtocolParser::parse_cotp(const uint8_t* data, size_t len, S7CotpHeader& out) {
    if (len < 3) return false;
    out.length = data[0];
    out.pdu_type = data[1];
    out.tpdu_number = data[2];
    return true;
}

bool S7ProtocolParser::parse_s7_header(const uint8_t* data, size_t len, S7ProtocolHeader& out) {
    if (len < 10) return false;
    out.protocol_id = data[0];
    out.msg_type = data[1];
    out.redundancy_id = read_u16_be(data + 2);
    out.pdu_length = read_u16_be(data + 4);
    if (out.protocol_id != 0x32) return false;
    return true;
}

bool S7ProtocolParser::parse_read_var_response(const uint8_t* data, size_t len, S7ReadVarResponse& out) {
    if (len < 2) return false;
    out.item_count = data[0];
    size_t pos = 1;
    for (uint8_t i = 0; i < out.item_count && pos < len; ++i) {
        if (pos + 1 >= len) return false;
        uint8_t return_code = data[pos++];
        uint8_t transport_size = data[pos++];
        if (pos + 2 > len) return false;
        uint16_t item_len = read_u16_be(data + pos);
        pos += 2;
        if (pos + item_len > len) return false;
        out.values.insert(out.values.end(), data + pos, data + pos + item_len);
        pos += item_len;
    }
    return true;
}

std::vector<UnpackedTag> S7ProtocolParser::unpack_data_block(
    const std::string& plc_id,
    uint32_t db_number,
    uint32_t offset,
    uint32_t size,
    const uint8_t* payload,
    size_t payload_len
) {
    std::vector<UnpackedTag> result;
    if (!payload || payload_len == 0) return result;

    UnpackedTag tag;
    tag.tag_name = "DB" + std::to_string(db_number) + ".DBX" + std::to_string(offset);
    tag.db_number = db_number;
    tag.offset = offset;
    tag.area = 0x84;
    tag.data_type = 0;

    size_t copy_len = std::min(static_cast<size_t>(size), payload_len);
    tag.raw_value.assign(payload, payload + copy_len);

    if (copy_len >= 4) {
        float fval = to_float32_be(payload);
        tag.data_type = 8;
    } else if (copy_len >= 2) {
        tag.data_type = 5;
    } else {
        tag.data_type = 3;
    }

    result.push_back(std::move(tag));
    return result;
}

} // namespace industrial
