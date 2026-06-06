extends Node
class_name NetworkManager

signal connected()
signal disconnected()
signal connection_failed(reason: String)
signal message_received(message_type: String, data: Dictionary)
signal latency_updated(latency: float)

const DEFAULT_SERVER_URL: String = "ws://localhost:8080/ws"
const TICK_RATE: int = 60
const INPUT_SEND_RATE: int = 60
const PING_INTERVAL: float = 1.0
const CONNECTION_TIMEOUT: float = 10.0

var websocket: WebSocketPeer = WebSocketPeer.new()
var server_url: String = DEFAULT_SERVER_URL
var is_connected: bool = false
var player_id: String = ""
var body_id: int = 0
var level_width: float = 1200.0
var level_height: float = 800.0

var last_ping_time: float = 0.0
var current_latency: float = 0.0
var smoothed_latency: float = 0.0
var latency_smoothing: float = 0.1

var server_time_offset: float = 0.0
var last_server_tick: uint64 = 0

var _send_queue: Array = []
var _connection_timer: float = 0.0
var _ping_timer: float = 0.0
var _input_send_timer: float = 0.0

var lag_simulator: LagSimulator = null
var _use_lag_simulator: bool = true

func _ready() -> void:
	set_process(false)
	
	if _use_lag_simulator:
		lag_simulator = LagSimulator.new()
		lag_simulator.name = "LagSimulator"
		add_child(lag_simulator)
		lag_simulator.message_sent.connect(_on_simulator_send)
		lag_simulator.message_received.connect(_on_simulator_receive)

func connect_to_server(url: String = DEFAULT_SERVER_URL) -> void:
	server_url = url
	disconnect_from_server()
	
	var error = websocket.connect_to_url(server_url)
	if error != OK:
		emit_signal("connection_failed", "Failed to initiate connection: %s" % error_string(error))
		return
	
	is_connected = false
	_connection_timer = CONNECTION_TIMEOUT
	set_process(true)
	print("[Network] Connecting to %s..." % server_url)

func disconnect_from_server() -> void:
	if websocket.get_ready_state() != WebSocketPeer.STATE_DISCONNECTED:
		websocket.close()
	is_connected = false
	_send_queue.clear()
	player_id = ""
	body_id = 0
	set_process(false)
	emit_signal("disconnected")

func send_message(message_type: String, data: Dictionary = {}) -> void:
	if not is_connected:
		return
	
	var message: Dictionary = {
		"type": message_type,
		"data": data
	}
	
	if lag_simulator and lag_simulator.enabled:
		lag_simulator.simulate_outgoing(message)
	else:
		var json_string: String = JSON.stringify(message)
		_send_queue.append(json_string)

func _on_simulator_send(message: Dictionary) -> void:
	var json_string: String = JSON.stringify(message)
	_send_queue.append(json_string)

func send_hello() -> void:
	send_message("hello", {
		"playerId": player_id
	})

func send_input(input_data: Dictionary) -> void:
	send_message("input", input_data)

func send_ack(tick: uint64) -> void:
	send_message("ack", {
		"playerId": player_id,
		"tick": tick
	})

func _process(delta: float) -> void:
	var state = websocket.get_ready_state()
	
	match state:
		WebSocketPeer.STATE_CONNECTING:
			_connection_timer -= delta
			if _connection_timer <= 0:
				emit_signal("connection_failed", "Connection timed out")
				disconnect_from_server()
				return
		
		WebSocketPeer.STATE_OPEN:
			if not is_connected:
				is_connected = true
				_connection_timer = 0.0
				emit_signal("connected")
				print("[Network] Connected to server")
				send_hello()
		
		WebSocketPeer.STATE_CLOSING, WebSocketPeer.STATE_DISCONNECTED:
			if is_connected:
				is_connected = false
				emit_signal("disconnected")
				print("[Network] Disconnected from server")
			set_process(false)
			return
	
	websocket.poll()
	
	while websocket.get_available_packet_count() > 0:
		var packet = websocket.get_packet()
		var packet_string = packet.get_string_from_utf8()
		
		if lag_simulator and lag_simulator.enabled:
			var result = JSON.parse(packet_string)
			if result.error == OK:
				lag_simulator.simulate_incoming(result.value)
		else:
			_parse_message(packet_string)

func _on_simulator_receive(message: Dictionary) -> void:
	if not message.has("type"):
		return
	
	var message_type: String = message["type"]
	var data: Dictionary = message.get("data", {})
	
	_process_parsed_message(message_type, data)
	
	_flush_send_queue()
	
	if is_connected:
		_ping_timer += delta
		if _ping_timer >= PING_INTERVAL:
			_ping_timer = 0.0
			_send_ping()

func _parse_message(message_string: String) -> void:
	var result = JSON.parse(message_string)
	if result.error != OK:
		print("[Network] Failed to parse message: ", result.error_string)
		return
	
	var message: Dictionary = result.value
	if not message.has("type"):
		print("[Network] Message missing 'type' field")
		return
	
	var message_type: String = message["type"]
	var data: Dictionary = message.get("data", {})
	
	_process_parsed_message(message_type, data)

func _process_parsed_message(message_type: String, data: Dictionary) -> void:
	match message_type:
		"welcome":
			_handle_welcome(data)
		"pong":
			_handle_pong(data)
		"snapshot":
			_handle_snapshot(data)
		"configUpdate":
			emit_signal("message_received", "configUpdate", data)
		"levelUpdate":
			emit_signal("message_received", "levelUpdate", data)
		"collision":
			emit_signal("message_received", "collision", data)
		"playerJoin":
			emit_signal("message_received", "playerJoin", data)
		"playerLeave":
			emit_signal("message_received", "playerLeave", data)
		_:
			emit_signal("message_received", message_type, data)

func _handle_welcome(data: Dictionary) -> void:
	player_id = data.get("playerId", "")
	body_id = data.get("bodyId", 0)
	var level = data.get("level", {})
	level_width = level.get("width", 1200.0)
	level_height = level.get("height", 800.0)
	print("[Network] Welcome - playerId: %s, bodyId: %d" % [player_id, body_id])

func _send_ping() -> void:
	last_ping_time = Time.get_ticks_msec() / 1000.0
	send_message("ping", {"clientTime": last_ping_time})

func _handle_pong(data: Dictionary) -> void:
	var server_time: float = data.get("serverTime", 0.0)
	var client_time: float = data.get("clientTime", 0.0)
	var now: float = Time.get_ticks_msec() / 1000.0
	
	current_latency = now - client_time
	smoothed_latency = lerp(smoothed_latency, current_latency, latency_smoothing)
	
	server_time_offset = server_time - now + current_latency * 0.5
	
	emit_signal("latency_updated", smoothed_latency)

func _handle_snapshot(data: Dictionary) -> void:
	last_server_tick = data.get("tick", 0)
	var time: float = data.get("time", 0.0)
	
	if time > 0:
		var now: float = Time.get_ticks_msec() / 1000.0
		server_time_offset = time - now
	
	emit_signal("message_received", "snapshot", data)
	send_ack(last_server_tick)

func _flush_send_queue() -> void:
	while _send_queue.size() > 0:
		var message = _send_queue.pop_front()
		var error = websocket.put_packet(message.to_utf8())
		if error != OK:
			print("[Network] Failed to send message: ", error_string(error))
			_send_queue.insert(0, message)
			break

func get_interpolation_delay() -> float:
	return max(smoothed_latency * 2.0, 0.05)

func get_server_time() -> float:
	return (Time.get_ticks_msec() / 1000.0) + server_time_offset
