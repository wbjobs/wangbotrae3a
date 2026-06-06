extends StaticBody2D
class_name PlayerBlock

const MOVE_SPEED: float = 300.0
const JUMP_FORCE: float = 400.0
const MAX_SPEED: float = 300.0
const CORRECTION_THRESHOLD: float = 10.0

@export var block_color: Color = Color(0.2, 0.6, 1.0)
@export var is_local_player: bool = false

var player_id: String = ""
var body_id: int = 0
var network_manager: NetworkManager = null

var last_input_tick: uint64 = 0
var velocity: Vector2 = Vector2.ZERO
var is_grounded: bool = false

var _input_queue: Array = []
var _last_processed_tick: uint64 = 0
var _visual_position: Vector2 = Vector2.ZERO
var _target_position: Vector2 = Vector2.ZERO
var _previous_position: Vector2 = Vector2.ZERO
var _target_rotation: float = 0.0
var _previous_rotation: float = 0.0
var _interpolation_alpha: float = 0.0
var _interpolation_time: float = 1.0 / 30.0

var _move_input: float = 0.0
var _jump_pressed: bool = false
var _mesh: ColorRect = null

func _ready() -> void:
	_setup_visual()
	_visual_position = position
	_target_position = position
	_previous_position = position
	_target_rotation = rotation
	_previous_rotation = rotation
	
	if is_local_player:
		set_process_input(true)
		set_physics_process(true)
	else:
		set_physics_process(false)
	
	set_process(true)

func _setup_visual() -> void:
	_mesh = ColorRect.new()
	_mesh.size = Vector2(50, 50)
	_mesh.color = block_color
	_mesh.anchor_mode = Control.ANCHOR_MODE_FIXED
	_mesh.offset_left = -25
	_mesh.offset_top = -25
	_mesh.offset_right = 25
	_mesh.offset_bottom = 25
	add_child(_mesh)

func set_network_manager(manager: NetworkManager) -> void:
	network_manager = manager

func _input(event: InputEvent) -> void:
	if not is_local_player:
		return
	
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_SPACE:
			_jump_pressed = true

func _physics_process(delta: float) -> void:
	if not is_local_player:
		return
	
	_process_input()
	_predict_movement(delta)
	_send_input_to_server()

func _process(delta: float) -> void:
	if not is_local_player:
		_interpolation_alpha += delta / _interpolation_time
		_interpolation_alpha = min(_interpolation_alpha, 1.0)
		
		_visual_position = _previous_position.lerp(_target_position, _interpolation_alpha)
		rotation = lerp_angle(_previous_rotation, _target_rotation, _interpolation_alpha)
		
		position = _visual_position
	else:
		_visual_position = position

func _process_input() -> void:
	_move_input = 0.0
	
	if Input.is_action_pressed("move_left"):
		_move_input -= 1.0
	if Input.is_action_pressed("move_right"):
		_move_input += 1.0

func _predict_movement(delta: float) -> void:
	if _move_input != 0.0:
		velocity.x = _move_input * MOVE_SPEED
	else:
		velocity.x = lerp(velocity.x, 0.0, 0.2)
	
	if abs(velocity.x) > MAX_SPEED:
		velocity.x = sign(velocity.x) * MAX_SPEED
	
	if _jump_pressed and is_grounded:
		velocity.y = -JUMP_FORCE
		is_grounded = false
		_jump_pressed = false
	
	velocity.y += 980.0 * delta
	
	position.x += velocity.x * delta
	position.y += velocity.y * delta

func _send_input_to_server() -> void:
	if network_manager == null or not network_manager.is_connected:
		return
	
	last_input_tick += 1
	
	var input_data: Dictionary = {
		"playerId": player_id,
		"tick": last_input_tick,
		"moveX": _move_input,
		"moveY": 0.0,
		"jump": _jump_pressed,
		"timestamp": Time.get_ticks_msec() / 1000.0
	}
	
	_input_queue.append({
		"tick": last_input_tick,
		"moveX": _move_input,
		"jump": _jump_pressed,
		"position": Vector2(position.x, position.y),
		"velocity": Vector2(velocity.x, velocity.y)
	})
	
	network_manager.send_input(input_data)
	_jump_pressed = false

func apply_server_state(state: Dictionary) -> void:
	if is_local_player:
		_apply_server_correction(state)
	else:
		_apply_interpolation_state(state)

func _apply_server_correction(state: Dictionary) -> void:
	var server_tick: uint64 = state.get("tick", 0)
	var server_pos = Vector2(
		state.get("x", position.x),
		state.get("y", position.y)
	)
	var server_vel = Vector2(
		state.get("vx", velocity.x),
		state.get("vy", velocity.y)
	)
	
	_last_processed_tick = server_tick
	
	while _input_queue.size() > 0 and _input_queue[0]["tick"] <= server_tick:
		_input_queue.pop_front()
	
	var pos_error = position.distance_to(server_pos)
	if pos_error > CORRECTION_THRESHOLD:
		position = server_pos
		velocity = server_vel
		
		for stored_input in _input_queue:
			_replay_input(stored_input)

func _replay_input(input_data: Dictionary) -> void:
	var move_x: float = input_data.get("moveX", 0.0)
	var jump: bool = input_data.get("jump", false)
	var delta: float = 1.0 / 60.0
	
	if move_x != 0.0:
		velocity.x = move_x * MOVE_SPEED
	
	if jump:
		velocity.y = -JUMP_FORCE
	
	velocity.y += 980.0 * delta
	position.x += velocity.x * delta
	position.y += velocity.y * delta

func _apply_interpolation_state(state: Dictionary) -> void:
	_previous_position = _target_position
	_previous_rotation = _target_rotation
	_interpolation_alpha = 0.0
	
	_target_position = Vector2(
		state.get("x", position.x),
		state.get("y", position.y)
	)
	_target_rotation = state.get("rotation", rotation)

func set_block_color(color: Color) -> void:
	block_color = color
	if _mesh:
		_mesh.color = color
