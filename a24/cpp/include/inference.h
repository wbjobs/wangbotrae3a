/**
 * GGUF CUDA 推理引擎接口
 * 供 Node.js 通过 ffi-napi 调用
 */

#ifndef INFERENCE_H
#define INFERENCE_H

#ifdef __cplusplus
extern "C" {
#endif

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

/**
 * 模型句柄类型（不透明指针）
 */
typedef void* ModelHandle;

/**
 * 推理任务句柄类型（不透明指针）
 */
typedef void* InferenceTaskHandle;

/**
 * Token 回调函数类型
 * @param token 当前生成的 token 字符串
 * @param user_data 用户自定义数据指针
 */
typedef void (*TokenCallback)(const char* token, void* user_data);

/**
 * 进度回调函数类型
 * @param progress 进度值 (0.0 - 1.0)
 * @param message 进度消息
 * @param user_data 用户自定义数据指针
 */
typedef void (*ProgressCallback)(float progress, const char* message, void* user_data);

/**
 * 推理参数
 */
typedef struct {
    int max_tokens;
    float temperature;
    float top_p;
    float top_k;
    float repeat_penalty;
    int context_window;
} InferenceParams;

/**
 * GPU 信息
 */
typedef struct {
    int device_id;
    const char* name;
    size_t total_memory;
    size_t free_memory;
    size_t used_memory;
    float temperature;
    int compute_capability_major;
    int compute_capability_minor;
} GPUInfo;

/**
 * 模型信息
 */
typedef struct {
    const char* name;
    const char* path;
    const char* architecture;
    size_t total_params;
    size_t context_size;
    int quant_level;
    const char* quant_type;
} ModelInfo;

/**
 * 初始化推理引擎
 * @return 0 表示成功，非 0 表示失败
 */
int inference_init();

/**
 * 清理推理引擎
 */
void inference_cleanup();

/**
 * 获取 GPU 数量
 * @return GPU 数量
 */
int inference_get_gpu_count();

/**
 * 获取 GPU 信息
 * @param device_id GPU 设备 ID
 * @param info GPU 信息输出指针
 * @return 0 表示成功，非 0 表示失败
 */
int inference_get_gpu_info(int device_id, GPUInfo* info);

/**
 * 加载 GGUF 模型
 * @param model_path 模型文件路径
 * @param gpu_device GPU 设备 ID（-1 表示 CPU）
 * @param progress_cb 进度回调函数（可选）
 * @param user_data 回调用户数据
 * @return 模型句柄，NULL 表示失败
 */
ModelHandle inference_load_model(
    const char* model_path,
    int gpu_device,
    ProgressCallback progress_cb,
    void* user_data
);

/**
 * 卸载模型
 * @param handle 模型句柄
 */
void inference_free_model(ModelHandle handle);

/**
 * 获取模型信息
 * @param handle 模型句柄
 * @param info 模型信息输出指针
 * @return 0 表示成功，非 0 表示失败
 */
int inference_get_model_info(ModelHandle handle, ModelInfo* info);

/**
 * 创建推理任务
 * @param handle 模型句柄
 * @return 推理任务句柄，NULL 表示失败
 */
InferenceTaskHandle inference_create_task(ModelHandle handle);

/**
 * 流式推理（支持任务级取消）
 * @param task_handle 推理任务句柄
 * @param prompt 提示词
 * @param params 推理参数
 * @param callback Token 回调函数
 * @param user_data 回调用户数据
 * @return 0 表示成功，非 0 表示失败
 */
int inference_stream_task(
    InferenceTaskHandle task_handle,
    const char* prompt,
    InferenceParams params,
    TokenCallback callback,
    void* user_data
);

/**
 * 取消指定推理任务
 * 会立即停止 cudaStream 上的所有 kernel 执行并释放显存
 * @param task_handle 推理任务句柄
 * @return true 表示成功取消，false 表示任务不存在或已完成
 */
bool inference_cancel_task(InferenceTaskHandle task_handle);

/**
 * 取消模型的所有活跃推理任务
 * @param handle 模型句柄
 * @return 取消的任务数量
 */
int inference_cancel_all_tasks(ModelHandle handle);

/**
 * 检查任务是否被取消
 * @param task_handle 推理任务句柄
 * @return true 表示已取消
 */
bool inference_is_task_cancelled(InferenceTaskHandle task_handle);

/**
 * 释放推理任务资源
 * @param task_handle 推理任务句柄
 */
void inference_free_task(InferenceTaskHandle task_handle);

/**
 * 流式推理（兼容旧版本，不建议使用）
 * @param handle 模型句柄
 * @param prompt 提示词
 * @param params 推理参数
 * @param callback Token 回调函数
 * @param user_data 回调用户数据
 * @return 0 表示成功，非 0 表示失败
 */
int inference_stream(
    ModelHandle handle,
    const char* prompt,
    InferenceParams params,
    TokenCallback callback,
    void* user_data
);

/**
 * 同步推理
 * @param handle 模型句柄
 * @param prompt 提示词
 * @param params 推理参数
 * @return 生成的文本，需要调用 inference_free_result 释放
 */
const char* inference_generate(
    ModelHandle handle,
    const char* prompt,
    InferenceParams params
);

/**
 * 释放推理结果内存
 * @param result 推理结果指针
 */
void inference_free_result(const char* result);

/**
 * 中断当前推理（兼容旧版本）
 * @param handle 模型句柄
 */
void inference_interrupt(ModelHandle handle);

/**
 * 强制清理所有 GPU 资源
 * 包括 cudaStream、显存缓冲区等
 * @param handle 模型句柄
 */
void inference_force_cleanup_gpu_resources(ModelHandle handle);

/**
 * 获取当前显存状态
 * @param handle 模型句柄（可为 NULL，获取全局 GPU 状态）
 * @param memory_used 输出：已使用显存（MB）
 * @param memory_total 输出：总显存（MB）
 * @param temperature 输出：GPU 温度（摄氏度）
 * @return 0 表示成功，非 0 表示失败
 */
int inference_get_memory_status(
    ModelHandle handle,
    size_t* memory_used,
    size_t* memory_total,
    float* temperature
);

/**
 * 获取详细 GPU 状态
 * @param device_id GPU 设备 ID
 * @param info GPU 信息输出指针
 * @return 0 表示成功，非 0 表示失败
 */
int inference_get_gpu_info(int device_id, GPUInfo* info);

/**
 * 注册显存状态变化回调
 * @param handle 模型句柄
 * @param callback 状态变化回调函数
 * @param interval_ms 轮询间隔（毫秒）
 * @param user_data 回调用户数据
 * @return 0 表示成功，非 0 表示失败
 */
int inference_register_memory_callback(
    ModelHandle handle,
    void (*callback)(size_t memory_used, size_t memory_total, float temperature, void* user_data),
    int interval_ms,
    void* user_data
);

/**
 * 取消注册显存状态回调
 * @param handle 模型句柄
 */
void inference_unregister_memory_callback(ModelHandle handle);

/**
 * 获取错误信息
 * @return 最后一次错误的描述
 */
const char* inference_get_last_error();

#ifdef __cplusplus
}
#endif

#endif // INFERENCE_H
