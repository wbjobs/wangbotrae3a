#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace industrial {

struct S7TpktHeader {
    uint8_t version;
    uint8_t reserved;
    uint16_t length;
};

struct S7CotpHeader {
    uint8_t length;
    uint8_t pdu_type;
    uint16_t tpdu_number;
};

struct S7ProtocolHeader {
    uint8_t protocol_id;
    uint8_t msg_type;
    uint16_t redundancy_id;
    uint16_t pdu_length;
};

struct S7ReadVarResponse {
    uint8_t item_count;
    std::vector<uint8_t> values;
};

struct UnpackedTag {
    std::string tag_name;
    uint8_t data_type;
    uint32_t db_number;
    uint32_t offset;
    uint32_t area;
    std::vector<uint8_t> raw_value;
};

class S7ProtocolParser {
public:
    S7ProtocolParser() = default;

    bool parse_tpkt(const uint8_t* data, size_t len, S7TpktHeader& out);
    bool parse_cotp(const uint8_t* data, size_t len, S7CotpHeader& out);
    bool parse_s7_header(const uint8_t* data, size_t len, S7ProtocolHeader& out);
    bool parse_read_var_response(const uint8_t* data, size_t len, S7ReadVarResponse& out);

    std::vector<UnpackedTag> unpack_data_block(
        const std::string& plc_id,
        uint32_t db_number,
        uint32_t offset,
        uint32_t size,
        const uint8_t* payload,
        size_t payload_len
    );

    static int16_t to_int16_be(const uint8_t* p);
    static uint16_t to_uint16_be(const uint8_t* p);
    static int32_t to_int32_be(const uint8_t* p);
    static uint32_t to_uint32_be(const uint8_t* p);
    static float to_float32_be(const uint8_t* p);
    static double to_float64_be(const uint8_t* p);

private:
    static uint16_t read_u16_be(const uint8_t* p);
    static uint32_t read_u32_be(const uint8_t* p);
};

} // namespace industrial
