cmake_minimum_required(VERSION 3.20)
project(gguf_inference CXX CUDA)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CUDA_STANDARD 17)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

# 输出目录
set(CMAKE_LIBRARY_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)

# 源文件
set(SOURCES
    src/inference.cpp
    src/gguf_parser.cpp
    src/cuda_kernel.cu
)

# 头文件
set(HEADERS
    include/inference.h
    include/gguf_parser.h
    include/cuda_kernel.h
)

# 创建动态链接库
add_library(gguf_inference SHARED ${SOURCES} ${HEADERS})

target_include_directories(gguf_inference PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/include
    ${CUDA_INCLUDE_DIRS}
)

target_link_libraries(gguf_inference PUBLIC
    ${CUDA_LIBRARIES}
    cublas
    cudart
)

set_target_properties(gguf_inference PROPERTIES
    CUDA_SEPARABLE_COMPILATION ON
    CUDA_ARCHITECTURES "70;75;80;86;89"
)

# Windows 特定设置
if(WIN32)
    target_compile_definitions(gguf_inference PRIVATE GGUF_INFERENCE_EXPORTS)
    set_target_properties(gguf_inference PROPERTIES
        PREFIX ""
        SUFFIX ".dll"
    )
endif()
