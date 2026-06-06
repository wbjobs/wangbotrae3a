extends StaticBody2D
class_name BlockEntity

var entity_id: int = 0
var entity_type: String = "box"
var is_player: bool = false
var player_id: String = ""
var is_sleeping: bool = false
var just_collided: bool = false
var last_collision_tick: int = 0

var _width: float = 50.0
var _height: float = 50.0
var _color: Color = Color(0.3, 0.6, 0.9)

var _target_position: Vector2 = Vector2.ZERO
var _previous_position: Vector2 = Vector2.ZERO
var _target_rotation: float = 0.0
var _previous_rotation: float = 0.0
var _interpolation_alpha: float = 0.0
var _interpolation_time: float = 1.0 / 30.0

var _last_update_time: float = 0.0
var _snapshot_timeout: float = 0.5
var _force_update: bool = false

var _mesh: ColorRect = null
var _collision: CollisionShape2D = null

func _ready() -> void:
	_setup_visual()
	_target_position = position
	_previous_position = position
	_target_rotation = rotation
	_previous_rotation = rotation

func _setup_visual() -> void:
	_mesh = ColorRect.new()
	_mesh.size = Vector2(_width, _height)
	_mesh.color = _color
	_mesh.anchor_mode = Control.ANCHOR_MODE_FIXED
	_mesh.offset_left = -_width / 2
	_mesh.offset_top = -_height / 2
	_mesh.offset_right = _width / 2
	_mesh.offset_bottom = _height / 2
	add_child(_mesh)
	
	_collision = CollisionShape2D.new()
	var shape = RectangleShape2D.new()
	shape.size = Vector2(_width, _height)
	_collision.shape = shape
	add_child(_collision)

func set_block_size(width: float, height: float) -> void:
	_width = width
	_height = height
	if _mesh:
		_mesh.size = Vector2(width, height)
		_mesh.offset_left = -width / 2
		_mesh.offset_top = -height / 2
		_mesh.offset_right = width / 2
		_mesh.offset_bottom = height / 2
	if _collision:
		var shape = RectangleShape2D.new()
		shape.size = Vector2(width, height)
		_collision.shape = shape

func set_block_color(color: Color) -> void:
	_color = color
	if _mesh:
		_mesh.color = color

func set_entity_type(type: String) -> void:
	entity_type = type

func apply_server_state(state: Dictionary) -> void:
	_last_update_time = Time.get_ticks_msec() / 1000.0
	
	var new_sleeping = state.get("isSleeping", false)
	var new_just_collided = state.get("justCollided", false)
	var new_last_collision_tick = state.get("lastCollisionTick", 0)
	
	_force_update = new_just_collided || (new_last_collision_tick != last_collision_tick)
	
	if _force_update {
		_previous_position = Vector2(
			state.get("x", position.x),
			state.get("y", position.y)
		)
		_previous_rotation = state.get("rotation", rotation)
	} else {
		_previous_position = _target_position
		_previous_rotation = _target_rotation
	}
	
	_interpolation_alpha = 0.0
	
	_target_position = Vector2(
		state.get("x", position.x),
		state.get("y", position.y)
	)
	_target_rotation = state.get("rotation", rotation)
	
	is_sleeping = new_sleeping
	just_collided = new_just_collided
	last_collision_tick = new_last_collision_tick
	
	if just_collided:
		_on_collision()

func _process(delta: float) -> void:
	if is_sleeping and not _force_update:
		var now = Time.get_ticks_msec() / 1000.0
		if now - _last_update_time > _snapshot_timeout:
			_force_update = true
			_interpolation_alpha = 1.0
			position = _target_position
			rotation = _target_rotation
			return
	
	_interpolation_alpha += delta / _interpolation_time
	_interpolation_alpha = min(_interpolation_alpha, 1.0)
	
	position = _previous_position.lerp(_target_position, _interpolation_alpha)
	rotation = lerp_angle(_previous_rotation, _target_rotation, _interpolation_alpha)
	
	if _force_update and _interpolation_alpha >= 1.0:
		_force_update = false

func _on_collision() -> void:
	if _mesh:
		var original_color = _mesh.color
		_mesh.color = Color(1, 1, 0)
		await get_tree().create_timer(0.1).timeout
		if _mesh:
			_mesh.color = original_color

func update_from_entity_state(state: Dictionary) -> void:
	var w = state.get("width", _width)
	var h = state.get("height", _height)
	if abs(w - _width) > 0.1 or abs(h - _height) > 0.1:
		set_block_size(w, h)
	
	is_player = state.get("isPlayer", false)
	player_id = state.get("playerId", "")
