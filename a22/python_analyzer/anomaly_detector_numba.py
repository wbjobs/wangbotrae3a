import numpy as np

try:
    from numba import njit, float64, int64, boolean, uint64
    from numba.experimental import jitclass
    _HAS_NUMBA = True
except ImportError:
    _HAS_NUMBA = False

    def njit(func=None, *args, **kwargs):
        def decorator(f):
            return f
        if func is not None:
            return func
        return decorator

    def jitclass(spec):
        def decorator(cls):
            return cls
        return decorator

    float64 = float
    int64 = int
    boolean = bool
    uint64 = int


@njit(fastmath=True, cache=True)
def _compute_mean_stddev(data, start, end):
    n = end - start
    if n < 2:
        return 0.0, 0.0

    s = 0.0
    for i in range(start, end):
        s += data[i]
    mean = s / n

    sq_diff = 0.0
    for i in range(start, end):
        diff = data[i] - mean
        sq_diff += diff * diff

    if n > 1:
        variance = sq_diff / (n - 1)
        stddev = np.sqrt(variance)
    else:
        stddev = 0.0

    return mean, stddev


@njit(fastmath=True, cache=True)
def _detect_anomalies(
    values,
    timestamps,
    output_indices,
    output_values,
    output_means,
    output_stddevs,
    output_sigmas,
    window_size,
    sigma_threshold,
    min_samples
):
    n = len(values)
    count = 0

    for i in range(n):
        if i < min_samples - 1:
            continue

        start = max(0, i - window_size + 1)
        end = i + 1
        window_len = end - start

        if window_len < min_samples:
            continue

        mean, stddev = _compute_mean_stddev(values, start, end)

        if stddev < 1e-12:
            continue

        val = values[i]
        sigma = (val - mean) / stddev

        if abs(sigma) > sigma_threshold:
            if count < len(output_indices):
                output_indices[count] = i
                output_values[count] = val
                output_means[count] = mean
                output_stddevs[count] = stddev
                output_sigmas[count] = sigma
                count += 1

    return count


@njit(fastmath=True, cache=True)
def _detect_anomalies_multiple_keys(
    all_values,
    all_timestamps,
    key_offsets,
    output_indices,
    output_key_ids,
    output_values,
    output_means,
    output_stddevs,
    output_sigmas,
    window_size,
    sigma_threshold,
    min_samples
):
    total_count = 0
    num_keys = len(key_offsets) - 1

    for k in range(num_keys):
        start_k = key_offsets[k]
        end_k = key_offsets[k + 1]
        n = end_k - start_k

        for i in range(n):
            idx = start_k + i

            if i < min_samples - 1:
                continue

            start_w = start_k + max(0, i - window_size + 1)
            end_w = start_k + i + 1
            window_len = end_w - start_w

            if window_len < min_samples:
                continue

            mean, stddev = _compute_mean_stddev(all_values, start_w, end_w)

            if stddev < 1e-12:
                continue

            val = all_values[idx]
            sigma = (val - mean) / stddev

            if abs(sigma) > sigma_threshold:
                if total_count < len(output_indices):
                    output_indices[total_count] = idx
                    output_key_ids[total_count] = k
                    output_values[total_count] = val
                    output_means[total_count] = mean
                    output_stddevs[total_count] = stddev
                    output_sigmas[total_count] = sigma
                    total_count += 1

    return total_count


@njit(fastmath=True, cache=True)
def _classify_severity(sigma_level):
    abs_sigma = abs(sigma_level)
    if abs_sigma >= 5.0:
        return 3
    elif abs_sigma >= 4.0:
        return 2
    elif abs_sigma >= 3.0:
        return 1
    return 0


def has_numba() -> bool:
    return _HAS_NUMBA
