#include "types.h"
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_tracing.h>
#include <bpf/bpf_core_read.h>
#include <net/sock.h>

struct {
    __uint(type, BPF_MAP_TYPE_RINGBUF);
    __uint(max_entries, 1 << 18);
} events SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_STACK_TRACE);
    __uint(max_entries, 1 << 14);
    __uint(key_size, sizeof(__u32));
    __uint(value_size, sizeof(__u64) * MAX_STACK_DEPTH);
} stackmap SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_HASH);
    __uint(max_entries, 65536);
    __type(key, __u64);
    __type(value, __u64);
} active_tcp SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_HASH);
    __uint(max_entries, 65536);
    __type(key, __u64);
    __type(value, __u32);
} sample_counter SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_ARRAY);
    __uint(max_entries, 1);
    __type(key, __u32);
    __type(value, __u32);
} sample_rate SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_HASH);
    __uint(max_entries, 65536);
    __type(key, __u64);
    __type(value, __s32);
} active_stack SEC(".maps");

static __always_inline bool should_sample(__u64 pid_tgid) {
    __u32 key = 0;
    __u32 *rate = bpf_map_lookup_elem(&sample_rate, &key);
    if (!rate || *rate == 0)
        return true;
    if (*rate == 1)
        return false;

    __u32 *counter = bpf_map_lookup_elem(&sample_counter, &pid_tgid);
    __u32 cnt = 0;
    if (counter)
        cnt = *counter;

    __u32 next_cnt = (cnt + 1) % (*rate);
    bpf_map_update_elem(&sample_counter, &pid_tgid, &next_cnt, BPF_ANY);

    return next_cnt == 0;
}

static __always_inline __s32 get_user_stackid() {
    __u64 pid_tgid = bpf_get_current_pid_tgid();
    __s32 *cached = bpf_map_lookup_elem(&active_stack, &pid_tgid);
    if (cached && *cached >= 0) {
        __s32 id = *cached;
        bpf_map_delete_elem(&active_stack, &pid_tgid);
        return id;
    }
    return bpf_get_stackid(ctx, &stackmap, BPF_F_USER_STACK);
}

static __always_inline void save_user_stackid() {
    __u64 pid_tgid = bpf_get_current_pid_tgid();
    __s32 stack_id = bpf_get_stackid(ctx, &stackmap, BPF_F_USER_STACK);
    if (stack_id >= 0) {
        bpf_map_update_elem(&active_stack, &pid_tgid, &stack_id, BPF_ANY);
    }
}

SEC("kprobe/tcp_connect")
int BPF_KPROBE(trace_tcp_connect_entry, struct sock *sk)
{
    __u64 pid_tgid = bpf_get_current_pid_tgid();
    __u64 sk_ptr = (__u64)sk;
    bpf_map_update_elem(&active_tcp, &pid_tgid, &sk_ptr, BPF_ANY);
    save_user_stackid();
    return 0;
}

SEC("kretprobe/tcp_connect")
int BPF_KRETPROBE(trace_tcp_connect_ret, int ret)
{
    __u64 pid_tgid = bpf_get_current_pid_tgid();

    if (!should_sample(pid_tgid))
        goto cleanup;

    struct tcp_connect_event *evt;
    evt = bpf_ringbuf_reserve(&events, sizeof(*evt), 0);
    if (!evt)
        goto cleanup;

    __u32 pid = pid_tgid >> 32;
    __u32 tid = (__u32)pid_tgid;

    evt->type = EVENT_TCP_CONNECT;
    evt->pid = pid;
    evt->tid = tid;
    evt->ts_ns = bpf_ktime_get_ns();
    evt->ret = ret;
    bpf_get_current_comm(&evt->comm, sizeof(evt->comm));

    __u64 *sk_ptr = bpf_map_lookup_elem(&active_tcp, &pid_tgid);
    if (sk_ptr) {
        struct sock *sk = (struct sock *)(*sk_ptr);
        BPF_CORE_READ_INTO(&evt->saddr, sk, __sk_common.skc_rcv_saddr);
        BPF_CORE_READ_INTO(&evt->daddr, sk, __sk_common.skc_daddr);
        BPF_CORE_READ_INTO(&evt->dport, sk, __sk_common.skc_dport);
    }

    evt->uid = bpf_get_current_uid_gid() >> 32;
    evt->stack_id = get_user_stackid();

    bpf_ringbuf_submit(evt, 0);

cleanup:
    bpf_map_delete_elem(&active_tcp, &pid_tgid);
    bpf_map_delete_elem(&active_stack, &pid_tgid);
    return 0;
}

struct http_req_ctx {
    __u64 start_ts;
    char url[MAX_URL_LEN];
    char args[MAX_ARGS_LEN];
};

struct {
    __uint(type, BPF_MAP_TYPE_HASH);
    __uint(max_entries, 65536);
    __type(key, __u64);
    __type(value, struct http_req_ctx);
} active_http SEC(".maps");

SEC("uprobe/http_request")
int BPF_UPROBE(trace_http_request_entry)
{
    struct http_req_ctx ctx_data = {};
    __u64 pid_tgid = bpf_get_current_pid_tgid();

    ctx_data.start_ts = bpf_ktime_get_ns();
    bpf_probe_read_user_str(ctx_data.url, sizeof(ctx_data.url),
                            (void *)PT_REGS_PARM1(ctx));
    bpf_probe_read_user_str(ctx_data.args, sizeof(ctx_data.args),
                            (void *)PT_REGS_PARM2(ctx));

    bpf_map_update_elem(&active_http, &pid_tgid, &ctx_data, BPF_ANY);
    save_user_stackid();
    return 0;
}

SEC("uretprobe/http_request")
int BPF_URETPROBE(trace_http_request_ret, int ret)
{
    __u64 pid_tgid = bpf_get_current_pid_tgid();

    if (!should_sample(pid_tgid))
        goto cleanup;

    struct http_request_event *evt;
    evt = bpf_ringbuf_reserve(&events, sizeof(*evt), 0);
    if (!evt)
        goto cleanup;

    struct http_req_ctx *ctx_data = bpf_map_lookup_elem(&active_http, &pid_tgid);
    if (!ctx_data) {
        bpf_ringbuf_discard(evt, 0);
        goto cleanup;
    }

    __u32 pid = pid_tgid >> 32;
    __u32 tid = (__u32)pid_tgid;

    evt->type = EVENT_HTTP_REQUEST;
    evt->pid = pid;
    evt->tid = tid;
    evt->ts_ns = ctx_data->start_ts;
    evt->duration_ns = bpf_ktime_get_ns() - ctx_data->start_ts;
    evt->ret = ret;
    evt->status_code = (__u16)ret;
    bpf_get_current_comm(&evt->comm, sizeof(evt->comm));
    __builtin_memcpy(evt->url, ctx_data->url, sizeof(evt->url));
    __builtin_memcpy(evt->args, ctx_data->args, sizeof(evt->args));
    evt->stack_id = get_user_stackid();

    bpf_ringbuf_submit(evt, 0);

cleanup:
    bpf_map_delete_elem(&active_http, &pid_tgid);
    bpf_map_delete_elem(&active_stack, &pid_tgid);
    return 0;
}

char LICENSE[] SEC("license") = "GPL";
