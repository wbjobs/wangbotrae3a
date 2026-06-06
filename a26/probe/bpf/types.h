#ifndef __TRACER_TYPES_H__
#define __TRACER_TYPES_H__

#define TASK_COMM_LEN 16
#define MAX_ADDR_LEN 16
#define MAX_URL_LEN 128
#define MAX_ARGS_LEN 64
#define MAX_STACK_DEPTH 64

enum event_type {
    EVENT_TCP_CONNECT = 1,
    EVENT_HTTP_REQUEST = 2,
    EVENT_ALERT = 3,
};

enum alert_type {
    ALERT_HIGH_DROP_RATE = 1,
    ALERT_HIGH_SAMPLE_RATE = 2,
    ALERT_QUEUE_BACKUP = 3,
};

struct tcp_connect_event {
    enum event_type type;
    __u32 pid;
    __u32 tid;
    __u64 ts_ns;
    char comm[TASK_COMM_LEN];
    __u32 saddr;
    __u32 daddr;
    __u16 dport;
    __u32 uid;
    __s32 ret;
    __s32 stack_id;
};

struct http_request_event {
    enum event_type type;
    __u32 pid;
    __u32 tid;
    __u64 ts_ns;
    __u64 duration_ns;
    char comm[TASK_COMM_LEN];
    char url[MAX_URL_LEN];
    __u16 status_code;
    __s32 ret;
    char args[MAX_ARGS_LEN];
    __s32 stack_id;
};

struct alert_event {
    enum event_type type;
    enum alert_type alert_type;
    __u64 ts_ns;
    __u32 drop_rate_pct;
    __u32 sample_rate;
    __u32 queue_len;
    char message[128];
};

union event_data {
    enum event_type type;
    struct tcp_connect_event tcp;
    struct http_request_event http;
    struct alert_event alert;
};

#endif
