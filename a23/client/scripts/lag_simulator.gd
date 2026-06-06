extends Node
class_name LagSimulator

signal message_sent(message: Dictionary)
signal message_received(message: Dictionary)
signal packet_dropped(is_outgoing: bool)

var enabled: bool = false

var latency_min_ms: int = 0
var latency_max_ms: int = 0

var outgoing_packet_loss: float = 0.0
var incoming_packet_loss: float = 0.0

var jitter: float = 0.0

var _outgoing_queue: Array = []
var _incoming_queue: Array = []

var _process_timer: float = 0.0
var _tick_interval: float = 0.01

var _random: RandomNumberGenerator = RandomNumberGenerator.new()

func _ready() -> void:
	_random.randomize()
	set_process(true)

func set_enabled(enable: bool) -> void:
	enabled = enable
	print("[LagSim] Simulator ", "enabled" if enable else "disabled")

func set_latency(min_ms: int, max_ms: int = -1) -> void:
	latency_min_ms = min_ms
	latency_max_ms = max_ms if max_ms >= min_ms else min_ms
	print("[LagSim] Latency set: ", latency_min_ms, "ms - ", latency_max_ms, "ms")

func set_packet_loss(outgoing: float, incoming: float = -1.0) -> void:
	outgoing_packet_loss = clamp(outgoing, 0.0, 1.0)
	incoming_packet_loss = incoming if incoming >= 0 else outgoing_packet_loss
	incoming_packet_loss = clamp(incoming_packet_loss, 0.0, 1.0)
	print("[LagSim] Packet loss: outgoing=", outgoing_packet_loss * 100, "%, incoming=", incoming_packet_loss * 100, "%")

func set_jitter(jitter_amount: float) -> void:
	jitter = clamp(jitter_amount, 0.0, 1.0)
	print("[LagSim] Jitter: ", jitter * 100, "%")

func simulate_outgoing(message: Dictionary) -> void:
	if not enabled:
		emit_signal("message_sent", message)
		return
	
	if _should_drop(outgoing_packet_loss):
		emit_signal("packet_dropped", true)
		return
	
	var delay = _get_random_delay()
	
	_outgoing_queue.append({
		"message": message,
		"send_time": Time.get_ticks_msec() + delay
	})

func simulate_incoming(message: Dictionary) -> void:
	if not enabled:
		emit_signal("message_received", message)
		return
	
	if _should_drop(incoming_packet_loss):
		emit_signal("packet_dropped", false)
		return
	
	var delay = _get_random_delay()
	
	_incoming_queue.append({
		"message": message,
		"receive_time": Time.get_ticks_msec() + delay
	})

func _process(delta: float) -> void:
	_process_timer += delta
	
	if _process_timer < _tick_interval:
		return
	
	_process_timer = 0.0
	var now = Time.get_ticks_msec()
	
	var i = 0
	while i < _outgoing_queue.size():
		var item = _outgoing_queue[i]
		if now >= item["send_time"]:
			emit_signal("message_sent", item["message"])
			_outgoing_queue.remove_at(i)
		else:
			i += 1
	
	i = 0
	while i < _incoming_queue.size():
		var item = _incoming_queue[i]
		if now >= item["receive_time"]:
			emit_signal("message_received", item["message"])
			_incoming_queue.remove_at(i)
		else:
			i += 1

func _should_drop(loss_rate: float) -> bool:
	if loss_rate <= 0:
		return false
	if loss_rate >= 1:
		return true
	return _random.randf() < loss_rate

func _get_random_delay() -> int:
	if latency_max_ms <= latency_min_ms:
		return latency_min_ms
	
	var base = latency_min_ms
	var range = latency_max_ms - latency_min_ms
	
	if jitter > 0:
		range = int(range * (1.0 + jitter * _random.randf_range(-0.5, 1.5)))
	
	return base + _random.randi_range(0, max(0, range))

func get_stats() -> Dictionary:
	return {
		"enabled": enabled,
		"latency_min_ms": latency_min_ms,
		"latency_max_ms": latency_max_ms,
		"outgoing_loss": outgoing_packet_loss,
		"incoming_loss": incoming_packet_loss,
		"jitter": jitter,
		"outgoing_queue_size": _outgoing_queue.size(),
		"incoming_queue_size": _incoming_queue.size()
	}
}

func reset() -> void:
	_outgoing_queue.clear()
	_incoming_queue.clear()
	_process_timer = 0.0

func get_presets() -> Dictionary:
	return {
		"off": {
			"name": "关闭",
			"latency_min": 0,
			"latency_max": 0,
			"loss": 0.0,
			"jitter": 0.0
		},
		"good": {
			"name": "优秀网络 (30ms)",
			"latency_min": 20,
			"latency_max": 40,
			"loss": 0.0,
			"jitter": 0.1
		},
		"normal": {
			"name": "普通网络 (100ms)",
			"latency_min": 80,
			"latency_max": 120,
			"loss": 0.01,
			"jitter": 0.2
		},
		"bad": {
			"name": "较差网络 (200ms)",
			"latency_min": 150,
			"latency_max": 250,
			"loss": 0.03,
			"jitter": 0.4
		},
		"terrible": {
			"name": "糟糕网络 (400ms)",
			"latency_min": 300,
			"latency_max": 500,
			"loss": 0.05,
			"jitter": 0.6
		},
		"test": {
			"name": "测试模式 (200ms + 5%丢包)",
			"latency_min": 180,
			"latency_max": 220,
			"loss": 0.05,
			"jitter": 0.3
		}
	}
}

func apply_preset(preset_key: String) -> void:
	var presets = get_presets()
	if not presets.has(preset_key):
		return
	
	var preset = presets[preset_key]
	if preset_key == "off":
		set_enabled(false)
	else:
		set_enabled(true)
		set_latency(preset["latency_min"], preset["latency_max"])
		set_packet_loss(preset["loss"])
		set_jitter(preset["jitter"])
