cmake_minimum_required(VERSION 3.16)
project(industrial_plc_collector LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(Protobuf REQUIRED)
find_package(cppzmq REQUIRED)

set(PROTO_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../proto)
set(GENERATED_DIR ${CMAKE_CURRENT_BINARY_DIR}/generated)
file(MAKE_DIRECTORY ${GENERATED_DIR})

protobuf_generate_cpp(
    PROTO_SRCS PROTO_HDRS
    ${PROTO_DIR}/plc_data.proto
)

add_executable(plc_collector_agent
    src/main.cpp
    src/s7_protocol.cpp
    src/zmq_proxy.cpp
    src/plc_collector.cpp
    src/encoding_utils.cpp
    src/heartbeat_publisher.cpp
    ${PROTO_SRCS}
)

if(WIN32)
    target_link_libraries(plc_collector_agent PRIVATE psapi)
endif()

target_include_directories(plc_collector_agent PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/include
    ${GENERATED_DIR}
    ${Protobuf_INCLUDE_DIRS}
)

target_link_libraries(plc_collector_agent PRIVATE
    protobuf::libprotobuf
    cppzmq
    ws2_32
)

if(MSVC)
    target_compile_options(plc_collector_agent PRIVATE /W4)
else()
    target_compile_options(plc_collector_agent PRIVATE -Wall -Wextra -Werror)
endif()
