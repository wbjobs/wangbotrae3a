#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <emscripten/emscripten.h>

#define POINT_STRIDE 6
#define POINT_SIZE (POINT_STRIDE * sizeof(float))

typedef struct {
    float x;
    float y;
    float z;
    float r;
    float g;
    float b;
} Point;

EMSCRIPTEN_KEEPALIVE
uint32_t voxel_downsample(
    const float* input_points,
    uint32_t input_count,
    float* output_points,
    uint32_t output_capacity,
    float voxel_size
) {
    if (input_count == 0 || output_capacity == 0 || voxel_size <= 0) {
        return 0;
    }

    float inv_voxel_size = 1.0f / voxel_size;

    typedef struct {
        int32_t x;
        int32_t y;
        int32_t z;
    } VoxelKey;

    typedef struct {
        VoxelKey key;
        float sum_x, sum_y, sum_z;
        float sum_r, sum_g, sum_b;
        uint32_t count;
    } Voxel;

    uint32_t hash_table_size = input_count * 2 + 1;
    Voxel* hash_table = (Voxel*)calloc(hash_table_size, sizeof(Voxel));
    int32_t* hash_occupied = (int32_t*)calloc(hash_table_size, sizeof(int32_t));
    
    if (!hash_table || !hash_occupied) {
        if (hash_table) free(hash_table);
        if (hash_occupied) free(hash_occupied);
        return 0;
    }

    uint32_t voxel_count = 0;

    for (uint32_t i = 0; i < input_count; i++) {
        uint32_t base = i * POINT_STRIDE;
        float x = input_points[base];
        float y = input_points[base + 1];
        float z = input_points[base + 2];
        float r = input_points[base + 3];
        float g = input_points[base + 4];
        float b = input_points[base + 5];

        int32_t vx = (int32_t)(x * inv_voxel_size);
        int32_t vy = (int32_t)(y * inv_voxel_size);
        int32_t vz = (int32_t)(z * inv_voxel_size);

        uint32_t hash = ((uint32_t)vx * 73856093) ^ ((uint32_t)vy * 19349663) ^ ((uint32_t)vz * 83492791);
        uint32_t index = hash % hash_table_size;

        uint32_t probe = 0;
        while (probe < hash_table_size) {
            uint32_t current_index = (index + probe) % hash_table_size;
            
            if (!hash_occupied[current_index]) {
                hash_table[current_index].key.x = vx;
                hash_table[current_index].key.y = vy;
                hash_table[current_index].key.z = vz;
                hash_table[current_index].sum_x = x;
                hash_table[current_index].sum_y = y;
                hash_table[current_index].sum_z = z;
                hash_table[current_index].sum_r = r;
                hash_table[current_index].sum_g = g;
                hash_table[current_index].sum_b = b;
                hash_table[current_index].count = 1;
                hash_occupied[current_index] = 1;
                voxel_count++;
                break;
            } else if (hash_table[current_index].key.x == vx &&
                       hash_table[current_index].key.y == vy &&
                       hash_table[current_index].key.z == vz) {
                hash_table[current_index].sum_x += x;
                hash_table[current_index].sum_y += y;
                hash_table[current_index].sum_z += z;
                hash_table[current_index].sum_r += r;
                hash_table[current_index].sum_g += g;
                hash_table[current_index].sum_b += b;
                hash_table[current_index].count++;
                break;
            }
            probe++;
        }
    }

    uint32_t output_count = 0;
    for (uint32_t i = 0; i < hash_table_size && output_count < output_capacity; i++) {
        if (hash_occupied[i]) {
            Voxel* v = &hash_table[i];
            float inv_count = 1.0f / v->count;
            uint32_t out_base = output_count * POINT_STRIDE;
            
            output_points[out_base]     = v->sum_x * inv_count;
            output_points[out_base + 1] = v->sum_y * inv_count;
            output_points[out_base + 2] = v->sum_z * inv_count;
            output_points[out_base + 3] = v->sum_r * inv_count;
            output_points[out_base + 4] = v->sum_g * inv_count;
            output_points[out_base + 5] = v->sum_b * inv_count;
            
            output_count++;
        }
    }

    free(hash_table);
    free(hash_occupied);

    return output_count;
}

EMSCRIPTEN_KEEPALIVE
uint32_t uniform_downsample(
    const float* input_points,
    uint32_t input_count,
    float* output_points,
    uint32_t output_capacity,
    uint32_t stride
) {
    if (input_count == 0 || output_capacity == 0 || stride == 0) {
        return 0;
    }

    uint32_t output_count = 0;
    for (uint32_t i = 0; i < input_count && output_count < output_capacity; i += stride) {
        uint32_t in_base = i * POINT_STRIDE;
        uint32_t out_base = output_count * POINT_STRIDE;
        
        output_points[out_base]     = input_points[in_base];
        output_points[out_base + 1] = input_points[in_base + 1];
        output_points[out_base + 2] = input_points[in_base + 2];
        output_points[out_base + 3] = input_points[in_base + 3];
        output_points[out_base + 4] = input_points[in_base + 4];
        output_points[out_base + 5] = input_points[in_base + 5];
        
        output_count++;
    }

    return output_count;
}

EMSCRIPTEN_KEEPALIVE
uint32_t random_downsample(
    const float* input_points,
    uint32_t input_count,
    float* output_points,
    uint32_t output_capacity,
    float keep_ratio
) {
    if (input_count == 0 || output_capacity == 0 || keep_ratio <= 0 || keep_ratio > 1) {
        return 0;
    }

    uint32_t target_count = (uint32_t)(input_count * keep_ratio);
    if (target_count > output_capacity) {
        target_count = output_capacity;
    }
    if (target_count == 0) target_count = 1;

    float step = (float)input_count / target_count;
    uint32_t output_count = 0;

    for (uint32_t i = 0; i < target_count; i++) {
        uint32_t idx = (uint32_t)(i * step);
        if (idx >= input_count) idx = input_count - 1;

        uint32_t in_base = idx * POINT_STRIDE;
        uint32_t out_base = output_count * POINT_STRIDE;
        
        output_points[out_base]     = input_points[in_base];
        output_points[out_base + 1] = input_points[in_base + 1];
        output_points[out_base + 2] = input_points[in_base + 2];
        output_points[out_base + 3] = input_points[in_base + 3];
        output_points[out_base + 4] = input_points[in_base + 4];
        output_points[out_base + 5] = input_points[in_base + 5];
        
        output_count++;
    }

    return output_count;
}

EMSCRIPTEN_KEEPALIVE
void calculate_bounding_box(
    const float* points,
    uint32_t count,
    float* min_out,
    float* max_out
) {
    if (count == 0) {
        min_out[0] = min_out[1] = min_out[2] = 0;
        max_out[0] = max_out[1] = max_out[2] = 0;
        return;
    }

    float min_x = points[0];
    float min_y = points[1];
    float min_z = points[2];
    float max_x = min_x;
    float max_y = min_y;
    float max_z = min_z;

    for (uint32_t i = 1; i < count; i++) {
        uint32_t base = i * POINT_STRIDE;
        float x = points[base];
        float y = points[base + 1];
        float z = points[base + 2];

        if (x < min_x) min_x = x;
        if (y < min_y) min_y = y;
        if (z < min_z) min_z = z;
        if (x > max_x) max_x = x;
        if (y > max_y) max_y = y;
        if (z > max_z) max_z = z;
    }

    min_out[0] = min_x;
    min_out[1] = min_y;
    min_out[2] = min_z;
    max_out[0] = max_x;
    max_out[1] = max_y;
    max_out[2] = max_z;
}

EMSCRIPTEN_KEEPALIVE
uint32_t adaptive_downsample(
    const float* input_points,
    uint32_t input_count,
    float* output_points,
    uint32_t output_capacity,
    uint32_t target_point_count
) {
    if (input_count == 0 || output_capacity == 0 || target_point_count == 0) {
        return 0;
    }

    if (input_count <= target_point_count) {
        uint32_t copy_count = input_count < output_capacity ? input_count : output_capacity;
        memcpy(output_points, input_points, copy_count * POINT_SIZE);
        return copy_count;
    }

    float ratio = (float)target_point_count / input_count;
    return random_downsample(input_points, input_count, output_points, output_capacity, ratio);
}
