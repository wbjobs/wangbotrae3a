extends Node
class_name GameConfig

const SERVER_URL: String = "ws://localhost:8080/ws"
const TICK_RATE: int = 60
const SNAPSHOT_RATE: int = 30
const INPUT_SEND_RATE: int = 60

const PIXELS_PER_UNIT: float = 50.0
const GRAVITY: float = 980.0
const MOVE_SPEED: float = 300.0
const JUMP_FORCE: float = 400.0
const MAX_SPEED: float = 300.0

const INTERPOLATION_DELAY: float = 0.1
const BUFFER_SIZE: int = 3
const CORRECTION_THRESHOLD: float = 10.0

const PLAYER_WIDTH: float = 50.0
const PLAYER_HEIGHT: float = 50.0
