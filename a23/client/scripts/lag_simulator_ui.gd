extends Control
class_name LagSimulatorUI

@onready var enabled_check: CheckBox = $Panel/Content/EnabledCheck
@onready var preset_option: OptionButton = $Panel/Content/PresetOption
@onready var latency_slider: HSlider = $Panel/Content/LatencyGroup/LatencySlider
@onready var latency_label: Label = $Panel/Content/LatencyGroup/LatencyLabel
@onready var jitter_slider: HSlider = $Panel/Content/JitterGroup/JitterSlider
@onready var jitter_label: Label = $Panel/Content/JitterGroup/JitterLabel
@onready var loss_slider: HSlider = $Panel/Content/LossGroup/LossSlider
@onready var loss_label: Label = $Panel/Content/LossGroup/LossLabel
@onready var stats_label: Label = $Panel/Content/StatsLabel
@onready var collapse_btn: Button = $Panel/CollapseBtn
@onready var content_vbox: VBoxContainer = $Panel/Content

var network_manager: NetworkManager = null
var is_collapsed: bool = false

func _ready() -> void:
	_setup_presets()
	_update_ui()
	_on_enabled_check_toggled(enabled_check.button_pressed)

func set_network_manager(nm: NetworkManager) -> void:
	network_manager = nm

func _process(delta: float) -> void:
	_update_stats()

func _setup_presets() -> void:
	preset_option.clear()
	var presets = LagSimulator.new().get_presets()
	var keys = ["off", "good", "normal", "bad", "terrible", "test"]
	for key in keys:
		if presets.has(key):
			preset_option.add_item(presets[key]["name"])

func _update_ui() -> void:
	if not network_manager or not network_manager.lag_simulator:
		return
	
	var sim = network_manager.lag_simulator
	enabled_check.button_pressed = sim.enabled
	latency_slider.value = (sim.latency_min_ms + sim.latency_max_ms) / 2.0
	jitter_slider.value = sim.jitter * 100
	loss_slider.value = sim.outgoing_packet_loss * 100
	_update_labels()

func _update_labels() -> void:
	var avg_latency = (latency_slider.value + latency_slider.value) / 2.0
	latency_label.text = "%.0f ms" % latency_slider.value
	jitter_label.text = "%.0f %%" % jitter_slider.value
	loss_label.text = "%.0f %%" % loss_slider.value

func _update_stats() -> void:
	if not network_manager or not network_manager.lag_simulator:
		stats_label.text = "模拟器不可用"
		return
	
	var sim = network_manager.lag_simulator
	var stats = sim.get_stats()
	
	stats_label.text = "状态: %s\n队列: 发送%d / 接收%d" % [
		"启用" if stats["enabled"] else "关闭",
		stats["outgoing_queue_size"],
		stats["incoming_queue_size"]
	]

func _on_enabled_check_toggled(button_pressed: bool) -> void:
	if not network_manager or not network_manager.lag_simulator:
		return
	
	network_manager.lag_simulator.set_enabled(button_pressed)
	if button_pressed:
		_apply_current_settings()

func _on_preset_option_item_selected(index: int) -> void:
	var keys = ["off", "good", "normal", "bad", "terrible", "test"]
	if index < 0 or index >= keys.size():
		return
	
	var preset_key = keys[index]
	
	if network_manager and network_manager.lag_simulator:
		network_manager.lag_simulator.apply_preset(preset_key)
		_update_ui()

func _on_latency_slider_value_changed(value: float) -> void:
	_update_labels()
	_apply_current_settings()

func _on_jitter_slider_value_changed(value: float) -> void:
	_update_labels()
	_apply_current_settings()

func _on_loss_slider_value_changed(value: float) -> void:
	_update_labels()
	_apply_current_settings()

func _apply_current_settings() -> void:
	if not network_manager or not network_manager.lag_simulator:
		return
	
	var sim = network_manager.lag_simulator
	var latency = latency_slider.value
	var jitter_val = jitter_slider.value / 100.0
	var loss_val = loss_slider.value / 100.0
	
	var variance = latency * jitter_val
	var min_lat = max(0, int(latency - variance))
	var max_lat = int(latency + variance)
	
	sim.set_latency(min_lat, max_lat)
	sim.set_jitter(jitter_val)
	sim.set_packet_loss(loss_val)

func _on_collapse_btn_pressed() -> void:
	is_collapsed = not is_collapsed
	content_vbox.visible = not is_collapsed
	collapse_btn.text = "展开" if is_collapsed else "收起"
