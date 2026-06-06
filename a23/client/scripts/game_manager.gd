extends Node2D
class_name GameManager

signal world_state_received(state: Dictionary)
signal player_spawned(player: PlayerBlock)
signal player_removed(player_id: String)
signal block_spawned(block: BlockEntity)
signal block_removed(block_id: int)

const PLAYER_BLOCK_SCENE: PackedScene = preload("res://scenes/PlayerBlock.tscn")
const BLOCK_ENTITY_SCENE: PackedScene = preload("res://scenes/BlockEntity.tscn")
const LAG_SIMULATOR_UI_SCENE: PackedScene = preload("res://scenes/LagSimulatorUI.tscn")

const BUFFER_SIZE: int = 3
const SNAPSHOT_RATE: float = 30.0

@export var server_url: String = "ws://localhost:8080/ws"
@export var auto_connect: bool = true
@export var show_debug_ui: bool = true

var network_manager: NetworkManager = null
var local_player: PlayerBlock = null
var players: Dictionary = {}
var blocks: Dictionary = {}

var _snapshot_buffer: Array = []
var _last_server_tick: uint64 = 0
var _debug_label: Label = null
var _camera: Camera2D = null
var _world_root: Node2D = null
var _background: ColorRect = null
var _current_gravity: float = 980.0
var _world_width: float = 1200.0
var _world_height: float = 800.0
var _tick_interpolation_alpha: float = 0.0
var _last_frame_time: float = 0.0
var _frame_delta_history: Array = []

func _ready() -> void:
	network_manager = NetworkManager.new()
	network_manager.name = "NetworkManager"
	add_child(network_manager)
	
	network_manager.connected.connect(_on_connected)
	network_manager.disconnected.connect(_on_disconnected)
	network_manager.connection_failed.connect(_on_connection_failed)
	network_manager.message_received.connect(_on_message_received)
	network_manager.latency_updated.connect(_on_latency_updated)
	
	_setup_world()
	_setup_camera()
	
	if show_debug_ui:
		_setup_debug_ui()
		_setup_lag_simulator_ui()
	
	if auto_connect:
		connect_to_server()
	
	set_process(true)

func _setup_world() -> void:
	_world_root = Node2D.new()
	_world_root.name = "WorldRoot"
	add_child(_world_root)
	
	_background = ColorRect.new()
	_background.color = Color(0.1, 0.1, 0.15)
	_background.size = Vector2(2000, 2000)
	_background.position = Vector2(-1000, -1000)
	add_child(_background)

func _setup_camera() -> void:
	_camera = Camera2D.new()
	_camera.name = "MainCamera"
	_camera.zoom = Vector2(1.0, 1.0)
	add_child(_camera)

func _setup_debug_ui() -> void:
	var canvas = CanvasLayer.new()
	canvas.name = "DebugCanvas"
	add_child(canvas)
	
	_debug_label = Label.new()
	_debug_label.name = "DebugLabel"
	_debug_label.position = Vector2(10, 10)
	_debug_label.add_theme_font_size_override("font_size", 14)
	_debug_label.add_theme_color_override("font_color", Color(1, 1, 1))
	canvas.add_child(_debug_label)

func _setup_lag_simulator_ui() -> void:
	var canvas = get_node_or_null("DebugCanvas")
	if not canvas:
		var new_canvas = CanvasLayer.new()
		new_canvas.name = "DebugCanvas"
		add_child(new_canvas)
		canvas = new_canvas
	
	var lag_ui = LAG_SIMULATOR_UI_SCENE.instantiate()
	lag_ui.set_network_manager(network_manager)
	canvas.add_child(lag_ui)

func connect_to_server() -> void:
	print("[Game] Connecting to server: ", server_url)
	network_manager.connect_to_server(server_url)

func disconnect_from_server() -> void:
	network_manager.disconnect_from_server()

func _process(delta: float) -> void:
	_process_snapshots(delta)
	_update_camera(delta)
	
	if show_debug_ui and _debug_label:
		_update_debug_label()

func _process_snapshots(delta: float) -> void:
	if _snapshot_buffer.size() < 2:
		return
	
	var target_time = network_manager.get_server_time() - network_manager.get_interpolation_delay()
	
	while _snapshot_buffer.size() >= 2:
		var snap1 = _snapshot_buffer[0]
		var snap2 = _snapshot_buffer[1]
		
		if snap2["time"] <= target_time:
			_snapshot_buffer.pop_front()
		else:
			break
	
	if _snapshot_buffer.size() >= 2:
		_interpolate_snapshots(target_time)
	elif _snapshot_buffer.size() == 1:
		_apply_snapshot(_snapshot_buffer[0])

func _interpolate_snapshots(target_time: float) -> void:
	if _snapshot_buffer.size() < 2:
		return
	
	var snap_a = _snapshot_buffer[0]
	var snap_b = _snapshot_buffer[1]
	
	var time_range = snap_b["time"] - snap_a["time"]
	if time_range <= 0:
		_apply_snapshot(snap_b)
		return
	
	var alpha = clamp((target_time - snap_a["time"]) / time_range, 0.0, 1.0)
	
	_interpolate_entities(snap_a, snap_b, alpha)

func _interpolate_entities(snap_a: Dictionary, snap_b: Dictionary, alpha: float) -> void:
	var entities_b: Array = snap_b.get("entities", [])
	
	for entity_state in entities_b:
		var entity_id: int = entity_state.get("id", 0)
		var is_player: bool = entity_state.get("isPlayer", false)
		
		if is_player:
			var player_id: String = entity_state.get("playerId", "")
			if players.has(player_id):
				var player = players[player_id]
				if player and not player.is_local_player:
					var state_a = _find_entity_state(snap_a, entity_id)
					var interp_state = _interpolate_entity_state(state_a, entity_state, alpha)
					player.apply_server_state(interp_state)
		else:
			if blocks.has(entity_id):
				var block = blocks[entity_id]
				if block:
					var state_a = _find_entity_state(snap_a, entity_id)
					var interp_state = _interpolate_entity_state(state_a, entity_state, alpha)
					block.apply_server_state(interp_state)

func _find_entity_state(snap: Dictionary, entity_id: int) -> Dictionary:
	var entities: Array = snap.get("entities", [])
	for state in entities:
		if state.get("id", 0) == entity_id:
			return state
	return {}

func _interpolate_entity_state(state_a: Dictionary, state_b: Dictionary, alpha: float) -> Dictionary:
	var result = state_b.duplicate()
	
	if state_a.has("x") and state_a.has("y") and state_b.has("x") and state_b.has("y"):
		var x_a: float = state_a.get("x", state_b.get("x", 0.0))
		var y_a: float = state_a.get("y", state_b.get("y", 0.0))
		var x_b: float = state_b.get("x", 0.0)
		var y_b: float = state_b.get("y", 0.0)
		
		result["x"] = lerp(x_a, x_b, alpha)
		result["y"] = lerp(y_a, y_b, alpha)
	
	if state_a.has("rotation") and state_b.has("rotation"):
		var rot_a: float = state_a.get("rotation", state_b.get("rotation", 0.0))
		var rot_b: float = state_b.get("rotation", 0.0)
		result["rotation"] = lerp_angle(rot_a, rot_b, alpha)
	
	return result

func _apply_snapshot(snap: Dictionary) -> void:
	var entities: Array = snap.get("entities", [])
	var removed: Array = snap.get("removed", [])
	
	for entity_id in removed:
		_remove_entity(entity_id)
	
	for entity_state in entities:
		_spawn_or_update_entity(entity_state)

func _spawn_or_update_entity(state: Dictionary) -> void:
	var entity_id: int = state.get("id", 0)
	var is_player: bool = state.get("isPlayer", false)
	var player_id: String = state.get("playerId", "")
	
	if is_player:
		if players.has(player_id):
			var player = players[player_id]
			if player:
				if not player.is_local_player:
					player.apply_server_state(state)
		else:
			_spawn_player(player_id, state, player_id == network_manager.player_id)
	else:
		if blocks.has(entity_id):
			var block = blocks[entity_id]
			if block:
				block.apply_server_state(state)
				block.update_from_entity_state(state)
		else:
			_spawn_block(entity_id, state)

func _spawn_player(player_id: String, state: Dictionary, is_local: bool) -> void:
	if players.has(player_id):
		return
	
	var player = PLAYER_BLOCK_SCENE.instantiate()
	player.player_id = player_id
	player.body_id = state.get("id", 0)
	player.is_local_player = is_local
	player.set_network_manager(network_manager)
	
	player.position = Vector2(
		state.get("x", 0.0),
		state.get("y", 0.0)
	)
	player.rotation = state.get("rotation", 0.0)
	
	if is_local:
		player.block_color = Color(1.0, 0.4, 0.4)
		player.set_block_color(Color(1.0, 0.4, 0.4))
		local_player = player
	else:
		player.block_color = Color(0.3, 0.8, 0.3)
		player.set_block_color(Color(0.3, 0.8, 0.3))
	
	_world_root.add_child(player)
	players[player_id] = player
	
	emit_signal("player_spawned", player)
	print("[Game] Player spawned: ", player_id, " (local: ", is_local, ")")

func _spawn_block(entity_id: int, state: Dictionary) -> void:
	if blocks.has(entity_id):
		return
	
	var block = BLOCK_ENTITY_SCENE.instantiate()
	block.entity_id = entity_id
	block.update_from_entity_state(state)
	
	block.position = Vector2(
		state.get("x", 0.0),
		state.get("y", 0.0)
	)
	block.rotation = state.get("rotation", 0.0)
	
	var w = state.get("width", 50.0)
	var h = state.get("height", 50.0)
	block.set_block_size(w, h)
	
	var type_val = state.get("type", 2)
	if type_val == 0:
		block.set_block_color(Color(0.6, 0.6, 0.6))
	elif type_val == 1:
		block.set_block_color(Color(0.8, 0.6, 0.3))
	else:
		block.set_block_color(Color(0.4, 0.6, 0.9))
	
	_world_root.add_child(block)
	blocks[entity_id] = block
	
	emit_signal("block_spawned", block)

func _remove_entity(entity_id: int) -> void:
	for player_id in players.keys():
		var player = players[player_id]
		if player and player.body_id == entity_id:
			player.queue_free()
			players.erase(player_id)
			if player == local_player:
				local_player = null
			emit_signal("player_removed", player_id)
			return
	
	if blocks.has(entity_id):
		var block = blocks[entity_id]
		if block:
			block.queue_free()
		blocks.erase(entity_id)
		emit_signal("block_removed", entity_id)

func _update_camera(delta: float) -> void:
	if local_player and _camera:
		var target_pos = local_player.global_position
		_camera.position = _camera.position.lerp(target_pos, delta * 3.0)

func _update_debug_label() -> void:
	if not _debug_label:
		return
	
	var status = "Disconnected"
	if network_manager.is_connected:
		status = "Connected"
	
	var text = "Status: %s\n" % status
	text += "Latency: %.0f ms\n" % (network_manager.smoothed_latency * 1000)
	text += "Players: %d\n" % players.size()
	text += "Blocks: %d\n" % blocks.size()
	text += "Buffer: %d\n" % _snapshot_buffer.size()
	text += "Tick: %d\n" % network_manager.last_server_tick
	if local_player:
		text += "Pos: (%.1f, %.1f)\n" % [local_player.global_position.x, local_player.global_position.y]
		text += "Vel: (%.1f, %.1f)\n" % [local_player.velocity.x, local_player.velocity.y]
	
	_debug_label.text = text

func _on_connected() -> void:
	print("[Game] Connected to server")

func _on_disconnected() -> void:
	print("[Game] Disconnected from server")
	_clear_world()

func _on_connection_failed(reason: String) -> void:
	print("[Game] Connection failed: ", reason)

func _on_message_received(message_type: String, data: Dictionary) -> void:
	match message_type:
		"snapshot":
			_handle_snapshot(data)
		"playerJoin":
			_handle_player_join(data)
		"playerLeave":
			_handle_player_leave(data)
		"configUpdate":
			_handle_config_update(data)
		"levelUpdate":
			_handle_level_update(data)
		"collision":
			_handle_collision(data)

func _on_latency_updated(latency: float) -> void:
	pass

func _handle_snapshot(data: Dictionary) -> void:
	var tick: uint64 = data.get("tick", 0)
	var is_full: bool = data.get("isFull", false)
	
	var snapshot: Dictionary = {
		"tick": tick,
		"time": data.get("time", 0.0),
		"entities": data.get("entities", []),
		"removed": data.get("removed", []),
		"isFull": is_full
	}
	
	if is_full or _snapshot_buffer.size() == 0:
		_apply_snapshot(snapshot)
	
	_snapshot_buffer.append(snapshot)
	while _snapshot_buffer.size() > BUFFER_SIZE:
		_snapshot_buffer.pop_front()
	
	_last_server_tick = tick
	emit_signal("world_state_received", snapshot)

func _handle_player_join(data: Dictionary) -> void:
	var player_id: String = data.get("playerId", "")
	print("[Game] Player joined: ", player_id)

func _handle_player_leave(data: Dictionary) -> void:
	var player_id: String = data.get("playerId", "")
	if players.has(player_id):
		var player = players[player_id]
		if player:
			player.queue_free()
		players.erase(player_id)
		if player == local_player:
			local_player = null
		emit_signal("player_removed", player_id)
		print("[Game] Player left: ", player_id)

func _handle_config_update(data: Dictionary) -> void:
	_current_gravity = data.get("gravity", _current_gravity)
	_world_width = data.get("width", _world_width)
	_world_height = data.get("height", _world_height)
	
	for block_id in blocks.keys():
		var block = blocks[block_id]
		if block:
			block._force_update = true
	
	for player_id in players.keys():
		var player = players[player_id]
		if player and not player.is_local_player:
			pass
	
	print("[Game] Config updated: gravity=", _current_gravity)

func _handle_level_update(data: Dictionary) -> void:
	_handle_config_update(data)
	_clear_non_player_entities()
	print("[Game] Level updated: ", data.get("levelId", ""))

func _handle_collision(data: Dictionary) -> void:
	var body_a_id = data.get("bodyAId", 0)
	var body_b_id = data.get("bodyBId", 0)
	
	for block_id in blocks.keys():
		var block = blocks[block_id]
		if block and (block.entity_id == body_a_id or block.entity_id == body_b_id):
			block._force_update = true
			block._on_collision()

func _clear_non_player_entities() -> void:
	for block_id in blocks.keys():
		var block = blocks[block_id]
		if block:
			block.queue_free()
	blocks.clear()
	_snapshot_buffer.clear()

func _clear_world() -> void:
	for player_id in players.keys():
		var player = players[player_id]
		if player:
			player.queue_free()
	players.clear()
	local_player = null
	
	for block_id in blocks.keys():
		var block = blocks[block_id]
		if block:
			block.queue_free()
	blocks.clear()
	
	_snapshot_buffer.clear()
